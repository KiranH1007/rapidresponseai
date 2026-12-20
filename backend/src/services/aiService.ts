/**
 * AI Service Abstraction Layer (FR-201)
 *
 * Model-agnostic interface for emergency triage AI with bounded timeouts and
 * strict Zod response validation.
 *
 * Currently implements: Google Gemini (gemini-2.5-flash)
 */

import { GoogleGenAI, Type } from '@google/genai';
import {
    DEFAULT_ANALYZE_TIMEOUT_MS,
    DEFAULT_CHAT_TIMEOUT_MS,
    DEFAULT_GROUNDING_TIMEOUT_MS,
    estimateTokenCostUsd,
    parseAndValidateAiAnalysis,
    withTimeout,
} from './triageRules.js';
import type {
    AIProvider,
    AiAnalysisPayload,
    AudioInput,
    ChatHistoryEntry,
    ChatSession,
    Coordinates,
    ImageInput,
    NearbyResource,
    ReportMode,
    ResourceType,
    VoiceLanguage,
} from '../types/triage.js';

// ─── Response Schema (shared across all providers) ────────────────────────────

export const SEVERITY_LEVELS = ['Critical', 'Severe', 'Moderate', 'Minor'] as const;
export const RESOURCE_TYPES = ['Hospital', 'Fire_Rescue', 'Police', 'Ambulance'] as const;
export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export const HAZARD_CATEGORIES = [
    'Thermal_Fire',
    'Chemical_Hazmat',
    'Electrical',
    'Machinery_Crush',
    'Fall_Trauma',
    'Medical_Cardiac',
    'Security_Threat',
    'General',
] as const;

interface GroundingChunk {
    maps?: {
        uri?: string;
        title?: string;
    };
}

interface GeminiClientLike {
    models: {
        generateContent(params: unknown): Promise<{
            text?: string;
            usageMetadata?: {
                promptTokenCount?: number;
                candidatesTokenCount?: number;
            };
            candidates?: Array<{
                groundingMetadata?: {
                    groundingChunks?: GroundingChunk[];
                };
            }>;
        }>;
    };
    chats: {
        create(params: unknown): ChatSession;
    };
}

export interface GeminiProviderOptions {
    aiClient?: GeminiClientLike;
    analyzeTimeoutMs?: number;
    groundingTimeoutMs?: number;
}

export interface OpenAICompatibleProviderOptions {
    apiKey: string;
    model?: string;
    baseUrl?: string;
    analyzeTimeoutMs?: number;
    chatTimeoutMs?: number;
    fetchImpl?: typeof fetch;
    name?: string;
}

export type CircuitBreakerState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerSnapshot {
    state: CircuitBreakerState;
    consecutiveFailures: number;
    openedAt: number | null;
    failureThreshold: number;
    cooldownMs: number;
}

export interface FailoverProviderOptions {
    failureThreshold?: number;
    cooldownMs?: number;
    analyzeTimeoutMs?: number;
    groundingTimeoutMs?: number;
    chatTimeoutMs?: number;
    now?: () => number;
}

export interface AIServiceConfig extends GeminiProviderOptions {
    provider?: string;
    apiKey?: string;
    model?: string;
    baseUrl?: string;
    chatTimeoutMs?: number;
    fetchImpl?: typeof fetch;
    secondaryProvider?: AIProvider | null;
    secondaryApiKey?: string;
    secondaryModel?: string;
    secondaryBaseUrl?: string;
    disableFailover?: boolean;
    failoverOptions?: FailoverProviderOptions;
}

// ─── Gemini Provider Implementation ──────────────────────────────────────────

export class GeminiProvider implements AIProvider {
    private readonly ai: GeminiClientLike;
    private readonly model: string;
    public readonly name: string;
    private readonly analyzeTimeoutMs: number;
    private readonly groundingTimeoutMs: number;

    /**
     * Initializes the Gemini AI provider.
     *
     * Args:
     *     apiKey (string | undefined): Gemini API key.
     *     modelName (string): Gemini model identifier.
     *     options (GeminiProviderOptions): Optional client override and timeout settings.
     */
    constructor(
        apiKey?: string,
        modelName = 'gemini-2.5-flash',
        options: GeminiProviderOptions = {}
    ) {
        this.ai = options.aiClient || (new GoogleGenAI({ apiKey }) as unknown as GeminiClientLike);
        this.model = modelName;
        this.name = `Gemini (${modelName})`;
        this.analyzeTimeoutMs =
            options.analyzeTimeoutMs ??
            Number(process.env.AI_ANALYZE_TIMEOUT_MS || DEFAULT_ANALYZE_TIMEOUT_MS);
        this.groundingTimeoutMs =
            options.groundingTimeoutMs ??
            Number(process.env.AI_GROUNDING_TIMEOUT_MS || DEFAULT_GROUNDING_TIMEOUT_MS);
    }

    /**
     * Runs multimodal emergency triage analysis (text, photo, and/or multilingual voice audio)
     * under a strict timeout and Zod schema.
     *
     * Args:
     *     params ({ description, location, imagePart?, audioPart?, language?, reportMode? }): Triage inputs.
     *
     * Returns:
     *     Promise<AiAnalysisPayload>: Validated severity, summary, actionList, doNotDo, resourceType, and optional transcript.
     */
    async analyzeEmergency({
        description,
        location,
        imagePart,
        audioPart,
        language = 'auto',
        reportMode = 'emergency',
    }: {
        description: string;
        location: Coordinates;
        imagePart?: ImageInput | null;
        audioPart?: AudioInput | null;
        language?: VoiceLanguage;
        reportMode?: ReportMode;
    }): Promise<AiAnalysisPayload> {
        const systemInstruction = `You are a highly efficient and concise Emergency Triage and Industrial EHS Incident Analyst.
        Your job is to rapidly assess an emergency or worksite near-miss hazard based on the user's text, spoken audio (including English, Hindi, and code-mixed Hinglish), provided images, and location.
        Report Mode: ${reportMode === 'near_miss' ? 'Near-Miss / Hazard Log (preventive plant hazard report unless immediate danger exists)' : 'Active Emergency Triage'}.
        Preferred Voice Language Hint: ${language}.
        You must classify severity, assign hazardCategory, assign confidence ('high', 'medium', or 'low'), optionally list up to 2 short binary yes/no clarifyingQuestions if key scene details are missing,
        provide a brief summary in clear English suitable for first responders/EHS officers, list 3-5 immediate actionable steps in actionList,
        list 2-4 critical "What NOT to do" safety warnings in doNotDo, and recommend the most relevant resourceType to dispatch.
        If audio is provided, populate detectedLanguage (e.g. "Hindi", "Hinglish", "English") and transcript (concise English translation + key original phrases).
        Tailor actionList directly to every reported casualty count and symptom (for example, respiratory distress, bleeding, burns, or entrapment) using practical bystander-safe actions only (never assume clinical gear like oxygen tanks).
        Every entry in clarifyingQuestions MUST be a short binary yes/no question starting with Is, Are, Do, Does, Has, Have, or Can (never open-ended "What" or "How" questions).
        Your response MUST STRICTLY adhere to the JSON Schema.
        Location Context: Latitude ${location.latitude}, Longitude ${location.longitude}.
        Always consider the local context (country, region) when providing emergency guidance.
        Frame all advice strictly as informational first-response guidance, never medical diagnosis, clinical commands, or medication dosage prescriptions.`;

        const userMessageParts: Array<{ text: string } | ImageInput | AudioInput> = [
            {
                text: `Analyze the following worksite incident and return a JSON object matching the schema. Description: ${description || '(See attached voice audio recording)'}. Location: Latitude ${location.latitude}, Longitude ${location.longitude}.`,
            },
        ];

        if (imagePart?.inlineData) {
            userMessageParts.push(imagePart);
        }
        if (audioPart?.inlineData) {
            userMessageParts.push(audioPart);
        }

        const responseSchema = {
            type: Type.OBJECT,
            properties: {
                severity: { type: Type.STRING, enum: [...SEVERITY_LEVELS] },
                summary: { type: Type.STRING },
                actionList: { type: Type.ARRAY, items: { type: Type.STRING } },
                doNotDo: { type: Type.ARRAY, items: { type: Type.STRING } },
                resourceType: { type: Type.STRING, enum: [...RESOURCE_TYPES] },
                confidence: { type: Type.STRING, enum: [...CONFIDENCE_LEVELS] },
                clarifyingQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
                hazardCategory: { type: Type.STRING, enum: [...HAZARD_CATEGORIES] },
                detectedLanguage: { type: Type.STRING },
                transcript: { type: Type.STRING },
            },
            required: ['severity', 'summary', 'actionList', 'doNotDo', 'resourceType', 'confidence', 'hazardCategory'],
        };

        const response = await withTimeout(
            this.ai.models.generateContent({
                model: this.model,
                contents: { parts: userMessageParts },
                config: {
                    responseMimeType: 'application/json',
                    responseSchema,
                    systemInstruction,
                    // Disable hidden chain-of-thought tokens to meet <5s P95 triage latency and <$0.01/triage cost.
                    thinkingConfig: { thinkingBudget: 0 },
                },
            }),
            this.analyzeTimeoutMs,
            'AI emergency analysis'
        );

        const validated = parseAndValidateAiAnalysis(response.text);
        if (!response.usageMetadata) {
            return validated;
        }

        const inputTokens = response.usageMetadata.promptTokenCount ?? 0;
        const outputTokens = response.usageMetadata.candidatesTokenCount ?? 0;
        return {
            ...validated,
            usage: {
                inputTokens,
                outputTokens,
                costUsd: estimateTokenCostUsd(inputTokens, outputTokens),
            },
        };
    }

    /**
     * Queries Google Maps grounding for nearby emergency facilities under a strict timeout.
     *
     * Args:
     *     params ({ resourceType: ResourceType, location: Coordinates }): Target facility type and coordinates.
     *
     * Returns:
     *     Promise<NearbyResource[]>: Nearby facility links.
     */
    async discoverNearbyResources({
        resourceType,
        location,
    }: {
        resourceType: ResourceType;
        location: Coordinates;
    }): Promise<NearbyResource[]> {
        let resourceQuery: string = resourceType;
        if (resourceQuery === 'Fire_Rescue') resourceQuery = 'Fire Stations';
        if (resourceQuery === 'Ambulance') resourceQuery = 'Hospitals';

        const response = await withTimeout(
            this.ai.models.generateContent({
                model: this.model,
                contents: `Find nearby ${resourceQuery} to Latitude ${location.latitude}, Longitude ${location.longitude}.`,
                config: {
                    tools: [{ googleMaps: {} }],
                    toolConfig: {
                        retrievalConfig: {
                            latLng: {
                                latitude: location.latitude,
                                longitude: location.longitude,
                            },
                        },
                    },
                },
            }),
            this.groundingTimeoutMs,
            'Maps resource discovery'
        );

        const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        return groundingChunks
            .filter((chunk): chunk is { maps: { uri: string; title: string } } =>
                Boolean(chunk.maps?.uri && chunk.maps?.title)
            )
            .map((chunk) => ({
                title: chunk.maps.title,
                uri: chunk.maps.uri,
            }));
    }

    /**
     * Creates a stateful follow-up chat session anchored to the user's coordinates.
     *
     * Args:
     *     params ({ history: ChatHistoryEntry[], location: Coordinates }): Prior turns and coordinates.
     *
     * Returns:
     *     ChatSession: Chat session handle supporting `sendMessage` and `getHistory`.
     */
    createChatSession({
        history,
        location,
    }: {
        history: ChatHistoryEntry[];
        location: Coordinates;
    }): ChatSession {
        const chatSystemInstruction = `You are a concise Emergency Response Assistant.
        The user's location is: Latitude ${location.latitude}, Longitude ${location.longitude}.
        Reply in 3 to 5 short plain-text lines or numbered steps directly addressing the user's question and reported symptoms.
        Do NOT use Markdown formatting (no **bold** asterisks, no * bullet stars, no headings).
        Include the correct local emergency number based on coordinates when escalation is relevant.
        Frame all advice as informational guidance, not medical diagnosis or commands.`;

        return this.ai.chats.create({
            model: this.model,
            history,
            config: {
                systemInstruction: chatSystemInstruction,
                // Keep follow-up chat under the <2s initial response budget without thinking overhead.
                thinkingConfig: { thinkingBudget: 0 },
            },
        });
    }
}

// ─── OpenAI-Compatible Provider Implementation ──────────────────────────────

interface OpenAIChatCompletionResponse {
    choices?: Array<{
        message?: {
            content?: string | null;
        };
    }>;
    usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
    };
}

/**
 * Lightweight OpenAI-compatible chat completions adapter using native `fetch`,
 * `AbortController` timeouts, and strict Zod validation (zero extra SDK deps).
 */
export class OpenAICompatibleProvider implements AIProvider {
    private readonly apiKey: string;
    private readonly model: string;
    private readonly baseUrl: string;
    public readonly name: string;
    private readonly analyzeTimeoutMs: number;
    private readonly chatTimeoutMs: number;
    private readonly fetchImpl: typeof fetch;

    constructor(options: OpenAICompatibleProviderOptions) {
        if (!options.apiKey || !options.apiKey.trim()) {
            throw new Error('API key is required for OpenAICompatibleProvider');
        }
        this.apiKey = options.apiKey.trim();
        this.model = options.model || process.env.OPENAI_MODEL || 'gpt-4o-mini';
        this.baseUrl = (options.baseUrl || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
        this.name = options.name || `OpenAI-Compatible (${this.model})`;
        this.analyzeTimeoutMs =
            options.analyzeTimeoutMs ??
            Number(process.env.AI_ANALYZE_TIMEOUT_MS || DEFAULT_ANALYZE_TIMEOUT_MS);
        this.chatTimeoutMs =
            options.chatTimeoutMs ??
            Number(process.env.AI_CHAT_TIMEOUT_MS || DEFAULT_CHAT_TIMEOUT_MS);
        this.fetchImpl = options.fetchImpl ?? fetch;
    }

    private async postChatCompletion(body: Record<string, unknown>, timeoutMs: number): Promise<OpenAIChatCompletionResponse> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${this.apiKey}`,
                },
                body: JSON.stringify(body),
                signal: controller.signal,
            });

            if (!response.ok) {
                throw new Error(`OpenAI-compatible provider returned HTTP ${response.status}`);
            }

            return (await response.json()) as OpenAIChatCompletionResponse;
        } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') {
                const timeoutErr = new Error(`OpenAI-compatible request timed out after ${timeoutMs}ms`) as Error & {
                    code: 'ETIMEDOUT';
                };
                timeoutErr.code = 'ETIMEDOUT';
                throw timeoutErr;
            }
            throw err;
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Runs structured emergency triage analysis via an OpenAI-compatible endpoint.
     */
    async analyzeEmergency({
        description,
        location,
        imagePart,
        audioPart,
        language = 'auto',
        reportMode = 'emergency',
    }: {
        description: string;
        location: Coordinates;
        imagePart?: ImageInput | null;
        audioPart?: AudioInput | null;
        language?: VoiceLanguage;
        reportMode?: ReportMode;
    }): Promise<AiAnalysisPayload> {
        const systemInstruction = `You are a concise Emergency Triage and Industrial EHS Incident Analyst.
Return ONLY a valid JSON object matching this exact schema:
{
  "severity": "Critical" | "Severe" | "Moderate" | "Minor",
  "summary": string,
  "actionList": string[],
  "doNotDo": string[],
  "resourceType": "Hospital" | "Fire_Rescue" | "Police" | "Ambulance",
  "confidence": "high" | "medium" | "low",
  "clarifyingQuestions": string[], // max 2 binary yes/no questions
  "hazardCategory": "Thermal_Fire" | "Chemical_Hazmat" | "Electrical" | "Machinery_Crush" | "Fall_Trauma" | "Medical_Cardiac" | "Security_Threat" | "General"
}
Report Mode: ${reportMode}. Voice Language Hint: ${language}. Location: (${location.latitude}, ${location.longitude}).
Frame all guidance as informational bystander first-response advice, never medical diagnosis or dosage prescriptions.`;

        const userText = [
            `Analyze this worksite incident: ${description || '(No text description provided)'}`,
            `Location: Latitude ${location.latitude}, Longitude ${location.longitude}.`,
            audioPart?.inlineData ? 'Note: Audio attachment present; rely on provided text description.' : '',
        ]
            .filter(Boolean)
            .join('\n');

        const userContent: string | Array<Record<string, unknown>> = imagePart?.inlineData
            ? [
                  { type: 'text', text: userText },
                  {
                      type: 'image_url',
                      image_url: {
                          url: `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`,
                      },
                  },
              ]
            : userText;

        const completion = await this.postChatCompletion(
            {
                model: this.model,
                response_format: { type: 'json_object' },
                messages: [
                    { role: 'system', content: systemInstruction },
                    { role: 'user', content: userContent },
                ],
                temperature: 0.1,
            },
            this.analyzeTimeoutMs
        );

        const rawText = completion.choices?.[0]?.message?.content ?? undefined;
        const validated = parseAndValidateAiAnalysis(rawText);

        if (!completion.usage) {
            return validated;
        }

        const inputTokens = completion.usage.prompt_tokens ?? 0;
        const outputTokens = completion.usage.completion_tokens ?? 0;
        return {
            ...validated,
            usage: {
                inputTokens,
                outputTokens,
                costUsd: estimateTokenCostUsd(inputTokens, outputTokens),
            },
        };
    }

    /**
     * Creates a follow-up chat session backed by OpenAI-compatible chat completions.
     */
    createChatSession({
        history,
        location,
    }: {
        history: ChatHistoryEntry[];
        location: Coordinates;
    }): ChatSession {
        const localHistory: ChatHistoryEntry[] = history.map((entry) => ({
            role: entry.role,
            parts: entry.parts.map((part) => ({ text: part.text })),
        }));
        const systemInstruction = `You are a concise Emergency Response Assistant. Location: (${location.latitude}, ${location.longitude}). Reply in 3 to 5 short plain-text lines without Markdown. Frame advice as informational guidance, not medical diagnosis.`;

        return {
            sendMessage: async ({ message }: { message: string }) => {
                const messages = [
                    { role: 'system', content: systemInstruction },
                    ...localHistory.map((entry) => ({
                        role: entry.role === 'model' ? 'assistant' : 'user',
                        content: entry.parts.map((part) => part.text).join('\n'),
                    })),
                    { role: 'user', content: message },
                ];

                const completion = await this.postChatCompletion(
                    {
                        model: this.model,
                        messages,
                        temperature: 0.2,
                    },
                    this.chatTimeoutMs
                );
                const text = completion.choices?.[0]?.message?.content ?? '';
                localHistory.push({ role: 'user', parts: [{ text: message }] });
                localHistory.push({ role: 'model', parts: [{ text }] });
                return { text };
            },
            getHistory: async () => localHistory.map((entry) => ({ ...entry, parts: [...entry.parts] })),
        };
    }
}

// ─── Failover AI Provider with Circuit Breaker ──────────────────────────────

/**
 * Wraps a primary `AIProvider` and optional secondary `AIProvider` with a
 * lightweight circuit breaker (closed -> open -> half-open) and bounded timeouts.
 */
export class FailoverAIProvider implements AIProvider {
    public readonly name: string;
    private readonly primary: AIProvider;
    private readonly secondary: AIProvider | null;
    private readonly failureThreshold: number;
    private readonly cooldownMs: number;
    private readonly analyzeTimeoutMs: number;
    private readonly groundingTimeoutMs: number;
    private readonly chatTimeoutMs: number;
    private readonly now: () => number;

    private circuitState: CircuitBreakerState = 'closed';
    private consecutiveFailures = 0;
    private openedAt: number | null = null;

    constructor(
        primary: AIProvider,
        secondary?: AIProvider | null,
        options: FailoverProviderOptions = {}
    ) {
        this.primary = primary;
        this.secondary = secondary ?? null;
        this.name = this.secondary ? `Failover (${primary.name} -> ${this.secondary.name})` : primary.name;
        this.failureThreshold = Math.max(1, options.failureThreshold ?? 3);
        this.cooldownMs = Math.max(0, options.cooldownMs ?? 30_000);
        this.analyzeTimeoutMs =
            options.analyzeTimeoutMs ??
            Number(process.env.AI_ANALYZE_TIMEOUT_MS || DEFAULT_ANALYZE_TIMEOUT_MS);
        this.groundingTimeoutMs =
            options.groundingTimeoutMs ??
            Number(process.env.AI_GROUNDING_TIMEOUT_MS || DEFAULT_GROUNDING_TIMEOUT_MS);
        this.chatTimeoutMs =
            options.chatTimeoutMs ??
            Number(process.env.AI_CHAT_TIMEOUT_MS || DEFAULT_CHAT_TIMEOUT_MS);
        this.now = options.now ?? (() => Date.now());
    }

    /**
     * Returns a point-in-time snapshot of the primary provider's circuit breaker state.
     */
    getCircuitState(): CircuitBreakerSnapshot {
        return {
            state: this.circuitState,
            consecutiveFailures: this.consecutiveFailures,
            openedAt: this.openedAt,
            failureThreshold: this.failureThreshold,
            cooldownMs: this.cooldownMs,
        };
    }

    private shouldAttemptPrimary(): boolean {
        if (this.circuitState === 'closed') {
            return true;
        }
        if (this.circuitState === 'open' && this.openedAt !== null) {
            // Transition to half-open after cooldown to probe whether the primary recovered.
            if (this.now() - this.openedAt >= this.cooldownMs) {
                this.circuitState = 'half-open';
                return true;
            }
            return false;
        }
        return true;
    }

    private recordPrimarySuccess(): void {
        this.circuitState = 'closed';
        this.consecutiveFailures = 0;
        this.openedAt = null;
    }

    private recordPrimaryFailure(): void {
        this.consecutiveFailures += 1;
        if (this.circuitState === 'half-open' || this.consecutiveFailures >= this.failureThreshold) {
            this.circuitState = 'open';
            this.openedAt = this.now();
        }
    }

    /**
     * Executes emergency triage against the primary provider, failing over to the
     * secondary provider on timeout, error, or while the primary circuit is open.
     */
    async analyzeEmergency(params: {
        description: string;
        location: Coordinates;
        imagePart?: ImageInput | null;
        audioPart?: AudioInput | null;
        language?: VoiceLanguage;
        reportMode?: ReportMode;
    }): Promise<AiAnalysisPayload> {
        let primaryError: unknown;

        if (this.shouldAttemptPrimary()) {
            try {
                const result = await withTimeout(
                    this.primary.analyzeEmergency(params),
                    this.analyzeTimeoutMs,
                    `Primary AI provider (${this.primary.name})`
                );
                this.recordPrimarySuccess();
                return result;
            } catch (err) {
                primaryError = err;
                this.recordPrimaryFailure();
            }
        } else {
            primaryError = new Error(`Primary AI circuit open (${this.primary.name})`);
        }

        if (!this.secondary) {
            throw primaryError;
        }

        return withTimeout(
            this.secondary.analyzeEmergency(params),
            this.analyzeTimeoutMs,
            `Secondary AI provider (${this.secondary.name})`
        );
    }

    /**
     * Discovers nearby resources via primary provider, falling back to secondary if available.
     */
    async discoverNearbyResources(params: {
        resourceType: ResourceType;
        location: Coordinates;
    }): Promise<NearbyResource[]> {
        if (this.primary.discoverNearbyResources && this.shouldAttemptPrimary()) {
            try {
                const results = await withTimeout(
                    this.primary.discoverNearbyResources(params),
                    this.groundingTimeoutMs,
                    'Primary resource discovery'
                );
                this.recordPrimarySuccess();
                return results;
            } catch {
                this.recordPrimaryFailure();
            }
        }

        if (this.secondary?.discoverNearbyResources) {
            return withTimeout(
                this.secondary.discoverNearbyResources(params),
                this.groundingTimeoutMs,
                'Secondary resource discovery'
            );
        }

        return [];
    }

    /**
     * Creates a follow-up chat session that transparently fails over from primary to secondary.
     */
    createChatSession(params: {
        history: ChatHistoryEntry[];
        location: Coordinates;
    }): ChatSession {
        const primarySession = this.primary.createChatSession(params);
        const secondarySession = this.secondary ? this.secondary.createChatSession(params) : null;

        return {
            sendMessage: async (messageParams: { message: string }) => {
                let primaryError: unknown;

                if (this.shouldAttemptPrimary()) {
                    try {
                        const result = await withTimeout(
                            primarySession.sendMessage(messageParams),
                            this.chatTimeoutMs,
                            `Primary AI chat (${this.primary.name})`
                        );
                        this.recordPrimarySuccess();
                        return result;
                    } catch (err) {
                        primaryError = err;
                        this.recordPrimaryFailure();
                    }
                } else {
                    primaryError = new Error(`Primary AI circuit open (${this.primary.name})`);
                }

                if (!secondarySession) {
                    throw primaryError;
                }

                return withTimeout(
                    secondarySession.sendMessage(messageParams),
                    this.chatTimeoutMs,
                    `Secondary AI chat (${this.secondary?.name ?? 'secondary'})`
                );
            },
            getHistory: () => primarySession.getHistory(),
        };
    }
}

// ─── AI Service Factory ─────────────────────────────────────────────────────

/**
 * Creates the configured AI service provider.
 *
 * Keeps single-provider `GeminiProvider` behavior intact when no secondary
 * provider is configured, and wraps primary + secondary providers in
 * `FailoverAIProvider` when `secondaryProvider`, `secondaryApiKey`, or
 * `OPENAI_API_KEY` (non-mock Gemini path) is supplied.
 *
 * Args:
 *     config (AIServiceConfig): Optional provider, apiKey, model, failover, and client overrides.
 *
 * Returns:
 *     AIProvider: Configured AI provider instance.
 *
 * Raises:
 *     Error: When provider credentials are missing or provider name is unsupported.
 */
export function createAIService(config: AIServiceConfig = {}): AIProvider {
    const provider = config.provider || process.env.AI_PROVIDER || 'gemini';
    const apiKey = config.apiKey || process.env.GEMINI_API_KEY;

    let primary: AIProvider;
    switch (provider) {
        case 'gemini':
            if (!apiKey && !config.aiClient) {
                throw new Error('GEMINI_API_KEY is required for Gemini provider');
            }
            primary = new GeminiProvider(apiKey, config.model || 'gemini-2.5-flash', config);
            break;

        case 'openai':
        case 'openai-compatible': {
            const openaiKey = config.apiKey || process.env.OPENAI_API_KEY;
            if (!openaiKey) {
                throw new Error('OPENAI_API_KEY is required for OpenAI-compatible provider');
            }
            primary = new OpenAICompatibleProvider({
                apiKey: openaiKey,
                model: config.model,
                baseUrl: config.baseUrl,
                analyzeTimeoutMs: config.analyzeTimeoutMs,
                chatTimeoutMs: config.chatTimeoutMs,
                fetchImpl: config.fetchImpl,
            });
            break;
        }

        default:
            throw new Error(`Unknown AI provider: ${provider}. Supported: gemini, openai, openai-compatible`);
    }

    if (config.disableFailover) {
        return primary;
    }

    if (config.secondaryProvider) {
        return new FailoverAIProvider(primary, config.secondaryProvider, {
            analyzeTimeoutMs: config.analyzeTimeoutMs,
            groundingTimeoutMs: config.groundingTimeoutMs,
            chatTimeoutMs: config.chatTimeoutMs,
            ...config.failoverOptions,
        });
    }

    const explicitSecondaryKey = config.secondaryApiKey;
    const envSecondaryKey =
        provider === 'gemini' && !config.aiClient ? process.env.OPENAI_API_KEY : undefined;
    const secondaryKey = explicitSecondaryKey || envSecondaryKey;

    if (secondaryKey) {
        const secondary = new OpenAICompatibleProvider({
            apiKey: secondaryKey,
            model: config.secondaryModel,
            baseUrl: config.secondaryBaseUrl,
            analyzeTimeoutMs: config.analyzeTimeoutMs,
            chatTimeoutMs: config.chatTimeoutMs,
            fetchImpl: config.fetchImpl,
        });
        return new FailoverAIProvider(primary, secondary, {
            analyzeTimeoutMs: config.analyzeTimeoutMs,
            groundingTimeoutMs: config.groundingTimeoutMs,
            chatTimeoutMs: config.chatTimeoutMs,
            ...config.failoverOptions,
        });
    }

    return primary;
}
