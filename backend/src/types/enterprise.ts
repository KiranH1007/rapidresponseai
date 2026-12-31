/**
 * Enterprise Multi-Tenant Domain Types, Security Contracts & Integration Ports
 *
 * Shared Step 0 contract consumed by parallel backend, integrations, frontend,
 * and verification workstreams. Zero runtime dependencies live here so every
 * module can import strict contracts without introducing circular imports.
 */

import type { Request, Router } from 'express';
import type {
    AnalysisResult,
    ConfidenceLevel,
    HazardCategory,
    ReportMode,
    SeverityLevel,
} from './triage.js';

// ─── Core Enumerations ───────────────────────────────────────────────────────

export type PlanTier = 'trial' | 'site' | 'enterprise';

export type MemberRole = 'org_admin' | 'ehs_officer' | 'shift_supervisor' | 'viewer';

export type UserStatus = 'active' | 'invited' | 'disabled';

export type ReporterType = 'user' | 'kiosk' | 'shift_qr' | 'otp_worker';

export type IncidentStatus = 'open' | 'dispatched' | 'resolved';

export type WebhookChannel = 'slack' | 'teams' | 'webhook';

export type SessionActorKind = ReporterType;

export type WebhookEventType =
    | 'incident.created'
    | 'incident.critical'
    | 'incident.dispatched'
    | 'incident.resolved'
    | 'webhook.test';

// ─── Tenant & Identity Entities ──────────────────────────────────────────────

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

/** Public user projection omitting `passwordHash` and secret credentials. */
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

/** Pre-approved BYOD phone roster entry (stores salted hash, never raw phone in audit logs). */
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
    /** Redacted or host-only display target; full secret URL stays encrypted at rest. */
    targetHost: string;
    active: boolean;
    createdAt: string;
}

export interface AuditLogRecord {
    id: string;
    orgId: string;
    actorId: string;
    actorKind: SessionActorKind | 'system';
    action: string;
    resourceType: string;
    resourceId: string | null;
    ipHash: string | null;
    createdAt: string;
}

// ─── Auth, Session & Frontline Access Contracts ──────────────────────────────

/**
 * Authenticated request actor attached to Express requests after verifying an
 * HTTP-only session cookie, kiosk device token, rotating shift QR session, or
 * allowlisted worker OTP session.
 */
export interface AuthenticatedActor {
    sessionId: string;
    kind: SessionActorKind;
    actorId: string;
    orgId: string;
    /** Null only for org-wide enterprise users (`siteId = null` membership). */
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

export interface GeofenceCheckResult {
    inside: boolean;
    distanceM: number | null;
    radiusM: number;
}

export interface AuthSessionResponse {
    actor: AuthenticatedActor;
    user?: UserRecord;
    organizations?: OrganizationRecord[];
    memberships?: MembershipRecord[];
    activeSite?: SiteRecord | null;
}

// ─── Pluggable Delivery & SSO Ports (Zero Paid Keys in CI) ──────────────────

export interface OtpDeliveryMessage {
    phone: string;
    code: string;
    purpose: 'worker_login' | 'admin_mfa';
    expiresInSeconds: number;
    orgId: string;
    siteId?: string;
}

export interface OtpProviderPort {
    readonly name: string;
    sendOtp(message: OtpDeliveryMessage): Promise<{ messageId: string; delivered: boolean }>;
}

export interface EmailDeliveryMessage {
    to: string;
    subject: string;
    text: string;
    purpose: 'magic_link' | 'invite' | 'incident_alert';
    actionUrl?: string;
}

export interface EmailProviderPort {
    readonly name: string;
    sendEmail(message: EmailDeliveryMessage): Promise<{ messageId: string; delivered: boolean }>;
}

export interface SsoIdentityProfile {
    subject: string;
    email: string;
    displayName?: string;
    orgSlug?: string;
    groups?: string[];
}

export interface SsoProviderPort {
    readonly name: string;
    readonly protocol: 'oidc' | 'saml';
    buildAuthorizationUrl(params: { state: string; redirectUri: string; orgId: string }): string;
    handleCallback(params: { code?: string; samlResponse?: string; state: string }): Promise<SsoIdentityProfile>;
}

// ─── SOP Grounding & Outbound Webhook Ports ──────────────────────────────────

export interface SopLookupPort {
    resolveForHazard(params: {
        orgId: string;
        siteId?: string | null;
        hazardCategory: HazardCategory;
    }): Promise<SopRecord | null>;
}

export interface WebhookDispatchPayload {
    event: WebhookEventType;
    eventId: string;
    occurredAt: string;
    orgId: string;
    siteId: string;
    incident: Pick<
        IncidentRecordDto,
        | 'id'
        | 'severity'
        | 'hazardCategory'
        | 'reportMode'
        | 'status'
        | 'summary'
        | 'sopCode'
        | 'reporterType'
        | 'createdAt'
    >;
}

export interface WebhookDeliveryResult {
    endpointId: string;
    channel: WebhookChannel;
    delivered: boolean;
    statusCode: number | null;
    attempts: number;
    latencyMs: number;
    error?: string;
}

export interface WebhookDispatcherPort {
    dispatchEvent(params: {
        orgId: string;
        siteId: string;
        payload: WebhookDispatchPayload;
    }): Promise<WebhookDeliveryResult[]>;
}

// ─── Incident Creation & Triage Persistence Contract ─────────────────────────

export interface CreateIncidentInput {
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

// ─── Express Route Mount Hooks (Wired in `backend/src/app.ts`) ──────────────

export interface EnterpriseRouteMounts {
    auth?: Router;
    orgs?: Router;
    sites?: Router;
    users?: Router;
    kiosks?: Router;
    allowlist?: Router;
    incidents?: Router;
    sops?: Router;
    webhooks?: Router;
}

/**
 * Empty extension contract passed to `createApp()`. Parallel workers export
 * their domain routers independently; the coordinator wires them here after
 * merging so `backend/src/app.ts` never suffers merge conflicts.
 */
export interface EnterpriseAppHooks {
    routes?: EnterpriseRouteMounts;
    sopLookup?: SopLookupPort;
    webhookDispatcher?: WebhookDispatcherPort;
    /** Optional actor resolver shared with `/api/analyze` and `/api/chat`. */
    resolveActor?: (req: Request) => AuthenticatedActor | null | Promise<AuthenticatedActor | null>;
    /** When true, `/api/analyze` and `/api/chat` require a valid session (401 before calling LLM). */
    requireTriageAuth?: boolean;
}
