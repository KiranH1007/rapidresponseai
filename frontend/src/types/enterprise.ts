/**
 * Frontend Enterprise Multi-Tenant Domain Types
 *
 * Browser-safe mirror of `backend/src/types/enterprise.ts` with zero Node or
 * Express imports so React pages and components stay strictly typed.
 */
import type {
  AnalysisResult,
  ConfidenceLevel,
  HazardCategory,
  ReportMode,
  SeverityLevel,
} from '../types';

export type PlanTier = 'trial' | 'site' | 'enterprise';

export type MemberRole = 'org_admin' | 'ehs_officer' | 'shift_supervisor' | 'viewer';

export type UserStatus = 'active' | 'invited' | 'disabled';

export type ReporterType = 'user' | 'kiosk' | 'shift_qr' | 'otp_worker';

export type IncidentStatus = 'open' | 'dispatched' | 'resolved';

export type WebhookChannel = 'slack' | 'teams' | 'webhook';

export type SessionActorKind = ReporterType;

export interface OrganizationRecord {
  id: string;
  name: string;
  industry: string;
  planTier: PlanTier;
  retentionDays: number;
  createdAt: string;
}

export interface SiteRecord {
  id: string;
  orgId: string;
  name: string;
  lat: number;
  lng: number;
  geofenceRadiusM: number;
  emergencyNumber: string;
  qrSecretVersion: number;
  createdAt: string;
}

/** Public user projection omitting credential hashes. */
export interface UserRecord {
  id: string;
  email: string;
  phone: string | null;
  mfaEnabled: boolean;
  status: UserStatus;
  displayName: string | null;
  createdAt: string;
}

export interface MembershipRecord {
  id: string;
  userId: string;
  orgId: string;
  /** Null grants org-wide access across all sites. */
  siteId: string | null;
  role: MemberRole;
  createdAt: string;
}

export interface KioskDeviceRecord {
  id: string;
  orgId: string;
  siteId: string;
  label: string;
  revokedAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
}

/** Pre-approved BYOD phone allowlist entry displaying only a masked phone value. */
export interface WorkerAllowlistRecord {
  id: string;
  orgId: string;
  siteId: string;
  phoneMasked: string;
  displayName: string;
  contractorOrg: string | null;
  active: boolean;
  revokedAt: string | null;
  createdAt: string;
}

export interface SopRecord {
  id: string;
  orgId: string;
  siteId: string | null;
  hazardCategory: HazardCategory;
  code: string;
  title: string;
  directive: string;
  version: number;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface IncidentRecordDto {
  id: string;
  orgId: string;
  siteId: string;
  reporterType: ReporterType;
  reporterLabel: string | null;
  reportMode: ReportMode;
  severity: SeverityLevel;
  hazardCategory: HazardCategory;
  confidence: ConfidenceLevel;
  sopId: string | null;
  sopCode: string | null;
  summary: string;
  actions: string[];
  doNotDo: string[];
  status: IncidentStatus;
  latencyMs: number | null;
  costUsd: number | null;
  lat: number | null;
  lng: number | null;
  isFallback: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookEndpointRecord {
  id: string;
  orgId: string;
  siteId: string | null;
  channel: WebhookChannel;
  /** Host-only display value; full encrypted target URL and secrets stay server-side. */
  targetHost: string;
  active: boolean;
  createdAt: string;
}

export interface AuthenticatedActor {
  sessionId: string;
  kind: SessionActorKind;
  actorId: string;
  orgId: string;
  siteId: string | null;
  role: MemberRole | null;
  email?: string;
  displayName?: string;
  contractorOrg?: string | null;
  expiresAt: string;
}

export interface ShiftQrTokenPayload {
  orgId: string;
  siteId: string;
  secretVersion: number;
  shiftLabel: string;
  issuedAt: number;
  expiresAt: number;
  nonce: string;
}

export interface ShiftQrMintResult {
  token: string;
  payload: ShiftQrTokenPayload;
  intakeUrl: string;
  expiresAt: string;
}

export interface ShiftQrVerifyInput {
  token: string;
  pin: string;
  lat?: number;
  lng?: number;
}

export interface AuthSessionResponse {
  actor: AuthenticatedActor;
  user?: UserRecord;
  organizations?: OrganizationRecord[];
  memberships?: MembershipRecord[];
  activeSite?: SiteRecord | null;
}

export interface WebhookTestResult {
  endpointId: string;
  channel: WebhookChannel;
  delivered: boolean;
  statusCode: number | null;
  attempts: number;
  latencyMs: number;
  error?: string;
}

export interface CreateOrgInput {
  name: string;
  industry: string;
  planTier: PlanTier;
  retentionDays?: number;
}

export interface CreateSiteInput {
  orgId: string;
  name: string;
  lat: number;
  lng: number;
  geofenceRadiusM: number;
  emergencyNumber: string;
  shiftPin: string;
}

export interface InviteUserInput {
  email: string;
  displayName?: string;
  role: MemberRole;
  siteId?: string | null;
}

export interface AddAllowlistWorkerInput {
  siteId: string;
  phone: string;
  displayName: string;
  contractorOrg?: string;
}

export interface CreateSopInput {
  siteId?: string | null;
  hazardCategory: HazardCategory;
  code: string;
  title: string;
  directive: string;
}

export interface CreateWebhookInput {
  siteId?: string | null;
  channel: WebhookChannel;
  targetUrl: string;
  signingSecret?: string;
}

export interface CreateIncidentRequest {
  orgId: string;
  siteId: string;
  reporterType: ReporterType;
  reporterLabel?: string | null;
  reportMode: ReportMode;
  analysis: AnalysisResult;
  lat?: number | null;
  lng?: number | null;
  costUsd?: number | null;
  sopId?: string | null;
}

export type EnterpriseView = 'login' | 'setup' | 'admin' | 'intake' | 'console';

export type AuthMode = 'login' | 'signup' | 'magic_link' | 'phone_otp';
