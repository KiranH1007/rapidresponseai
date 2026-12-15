/**
 * Grounded nearby emergency facility link returned by geospatial lookup.
 */
export interface NearbyResource {
  title: string;
  uri: string;
}

/** Four-tier emergency triage severity classification. */
export type SeverityLevel = 'Minor' | 'Moderate' | 'Severe' | 'Critical';

/** Primary emergency dispatch category recommended for the incident. */
export type ResourceType = 'Hospital' | 'Fire_Rescue' | 'Police' | 'Ambulance';

/** Model triage certainty tier used to gate responder escalation. */
export type ConfidenceLevel = 'high' | 'medium' | 'low';

/** Standardized worksite/incident hazard classification. */
export type HazardCategory =
  | 'Thermal_Fire'
  | 'Chemical_Hazmat'
  | 'Electrical'
  | 'Machinery_Crush'
  | 'Fall_Trauma'
  | 'Medical_Cardiac'
  | 'Security_Threat'
  | 'General';

/** Intake mode differentiating immediate emergencies from daily near-miss hazard logs. */
export type ReportMode = 'emergency' | 'near_miss';

/** Supported multilingual voice input language hints. */
export type VoiceLanguage = 'en-IN' | 'hi-IN' | 'hinglish' | 'auto';

/** Compressed browser audio recording payload sent to `/api/analyze`. */
export interface AudioPayload {
  inlineData: {
    data: string;
    mimeType: 'audio/webm' | 'audio/mp4' | 'audio/ogg' | 'audio/wav';
  };
}

/** Grounded site-specific Standard Operating Procedure matched to a hazard category. */
export interface SopReference {
  code: string;
  title: string;
  directive: string;
}

/**
 * Structured emergency triage assessment returned by `POST /api/analyze`.
 */
export interface AnalysisResult {
  severity: SeverityLevel;
  summary: string;
  actionList: string[];
  doNotDo: string[];
  resourceType: ResourceType;
  confidence?: ConfidenceLevel;
  clarifyingQuestions?: string[];
  hazardCategory?: HazardCategory;
  reportMode?: ReportMode;
  sopReference?: SopReference;
  detectedLanguage?: string;
  transcript?: string;
  latencyMs?: number;
  emergencyNumber?: string;
  nearbyResources: NearbyResource[];
  isFallback?: boolean;
  fallbackReason?: string;
}

/** Operational incident log item tracked in the EHS Control Room console. */
export interface IncidentRecord {
  id: string;
  createdAt: string;
  description: string;
  location: Location;
  result: AnalysisResult;
  status: 'Open' | 'Dispatched' | 'Resolved';
  chatHistory: ChatMessage[];
}

export interface Location {
  latitude: number;
  longitude: number;
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}
