/**
 * Shared Backend Domain Types & Port Interfaces
 *
 * Defines strict TypeScript contracts for triage analysis, validation,
 * AI provider adapters, and Express application dependencies.
 */

export type SeverityLevel = 'Critical' | 'Severe' | 'Moderate' | 'Minor';

export type ResourceType = 'Hospital' | 'Fire_Rescue' | 'Police' | 'Ambulance';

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
}

export interface TriageAnalysisPart extends AiAnalysisPayload {
    emergencyNumber: string;
    isFallback: boolean;
    fallbackReason?: string;
}

export interface AnalysisResult extends TriageAnalysisPart {
    nearbyResources: NearbyResource[];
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
