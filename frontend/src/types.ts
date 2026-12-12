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

/**
 * Structured emergency triage assessment returned by `POST /api/analyze`.
 */
export interface AnalysisResult {
  severity: SeverityLevel;
  summary: string;
  actionList: string[];
  doNotDo: string[];
  resourceType: ResourceType;
  emergencyNumber?: string;
  nearbyResources: NearbyResource[];
  isFallback?: boolean;
  fallbackReason?: string;
}

export interface Location {
  latitude: number;
  longitude: number;
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}
