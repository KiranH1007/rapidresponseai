/**
 * Shared Backend Domain Types & Port Interfaces
 *
 * Defines strict TypeScript contracts for triage analysis, validation,
 * AI provider adapters, and Express application dependencies.
 */

export type SeverityLevel = 'Critical' | 'Severe' | 'Moderate' | 'Minor';

export type ResourceType = 'Hospital' | 'Fire_Rescue' | 'Police' | 'Ambulance';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type HazardCategory =
    | 'Thermal_Fire'
    | 'Chemical_Hazmat'
    | 'Electrical'
    | 'Machinery_Crush'
    | 'Fall_Trauma'
    | 'Medical_Cardiac'
    | 'Security_Threat'
    | 'General';

export type ReportMode = 'emergency' | 'near_miss';

export type VoiceLanguage = 'en-IN' | 'hi-IN' | 'hinglish' | 'auto';

export interface SopReference {
    code: string;
    title: string;
    directive: string;
}

export interface AiUsageMetrics {
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
}

export interface Coordinates {
    latitude: number;
    longitude: number;
}

export interface ImageInput {
    inlineData: {
        data: string;
        mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    };
}

export interface AudioInput {
    inlineData: {
        data: string;
        mimeType: 'audio/webm' | 'audio/mp4' | 'audio/ogg' | 'audio/wav';
    };
}

export interface NearbyResource {
    title: string;
    uri: string;
}

export interface AiAnalysisPayload {
    severity: SeverityLevel;
    summary: string;
    actionList: string[];
    doNotDo: string[];
    resourceType: ResourceType;
    confidence?: ConfidenceLevel;
    clarifyingQuestions?: string[];
    hazardCategory?: HazardCategory;
    detectedLanguage?: string;
    transcript?: string;
    usage?: AiUsageMetrics;
}

export interface TriageAnalysisPart extends AiAnalysisPayload {
    confidence: ConfidenceLevel;
    clarifyingQuestions: string[];
    hazardCategory: HazardCategory;
    reportMode?: ReportMode;
    sopReference?: SopReference;
    emergencyNumber: string;
    isFallback: boolean;
    fallbackReason?: string;
}

export interface AnalysisResult extends TriageAnalysisPart {
    nearbyResources: NearbyResource[];
    latencyMs?: number;
}

export interface ChatHistoryPart {
    text: string;
}

export interface ChatHistoryEntry {
    role: 'user' | 'model';
    parts: ChatHistoryPart[];
}

export interface ChatSession {
    sendMessage(params: { message: string }): Promise<{ text?: string }>;
    getHistory(): Promise<ChatHistoryEntry[]>;
}

export interface AIProvider {
    readonly name: string;
    analyzeEmergency(params: {
        description: string;
        location: Coordinates;
        imagePart?: ImageInput | null;
        audioPart?: AudioInput | null;
        language?: VoiceLanguage;
        reportMode?: ReportMode;
    }): Promise<AiAnalysisPayload>;
    discoverNearbyResources?(params: {
        resourceType: ResourceType;
        location: Coordinates;
    }): Promise<NearbyResource[]>;
    createChatSession(params: {
        history: ChatHistoryEntry[];
        location: Coordinates;
    }): ChatSession;
}

export interface AppLogger {
    info(obj: Record<string, unknown>, msg?: string): void;
    warn(obj: Record<string, unknown>, msg?: string): void;
    error(obj: Record<string, unknown>, msg?: string): void;
    fatal(obj: Record<string, unknown>, msg?: string): void;
}

export interface CreateAppOptions {
    aiService?: AIProvider | null;
    logger?: AppLogger;
    enableRateLimit?: boolean;
    chatTimeoutMs?: number;
    staticDir?: string | false;
}

export interface TimeoutError extends Error {
    code: 'ETIMEDOUT';
}
