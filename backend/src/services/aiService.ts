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

export interface AIServiceConfig extends GeminiProviderOptions {
    provider?: string;
    apiKey?: string;
    model?: string;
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

// ─── AI Service Factory ─────────────────────────────────────────────────────

/**
 * Creates the configured AI service provider.
 *
 * Args:
 *     config (AIServiceConfig): Optional provider, apiKey, model, and client overrides.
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

    switch (provider) {
        case 'gemini':
            if (!apiKey && !config.aiClient) {
                throw new Error('GEMINI_API_KEY is required for Gemini provider');
            }
            return new GeminiProvider(apiKey, config.model || 'gemini-2.5-flash', config);

        default:
            throw new Error(`Unknown AI provider: ${provider}. Supported: gemini`);
    }
}
