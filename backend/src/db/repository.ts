/**
 * Enterprise Persistence Repository Contract
 *
 * Abstracts PostgreSQL (Drizzle ORM) and in-memory test doubles behind a
 * single tenant-scoped interface so auth, RBAC, and API routes execute cleanly
 * both in production and in zero-dependency Vitest suites.
 */

import type {
    AuditLogRecord,
    IncidentRecordDto,
    IncidentStatus,
    KioskDeviceRecord,
    MemberRole,
    MembershipRecord,
    OrganizationRecord,
    PlanTier,
    ReporterType,
    SessionActorKind,
    SiteRecord,
    UserRecord,
    UserStatus,
    WorkerAllowlistRecord,
} from '../types/enterprise.js';
import type { ConfidenceLevel, HazardCategory, ReportMode, SeverityLevel } from '../types/triage.js';

// ─── Internal Persistence Records (Include Hashes — Never Return Directly) ──

export interface StoredSite extends SiteRecord {
    shiftPinHash: string;
}

export interface StoredUser extends UserRecord {
    passwordHash: string | null;
}

export interface StoredKioskDevice extends KioskDeviceRecord {
    deviceTokenHash: string;
}

export interface StoredAllowlistEntry extends WorkerAllowlistRecord {
    phoneHash: string;
}

export interface StoredSession {
    id: string;
    tokenHash: string;
    actorKind: SessionActorKind;
    actorId: string;
    orgId: string;
    siteId: string | null;
    role: MemberRole | null;
    email: string | null;
    displayName: string | null;
    contractorOrg: string | null;
    expiresAt: string;
    revokedAt: string | null;
    createdAt: string;
}

export type OtpPurpose = 'worker_login' | 'admin_mfa' | 'magic_link';

export interface StoredOtpChallenge {
    id: string;
    orgId: string;
    siteId: string | null;
    purpose: OtpPurpose;
    targetHash: string;
    codeHash: string;
    attempts: number;
    expiresAt: string;
    consumedAt: string | null;
    createdAt: string;
}

export interface OrgMemberView {
    membership: MembershipRecord;
    user: UserRecord;
}

// ─── Repository Method Inputs ────────────────────────────────────────────────

export interface CreateOrgInput {
    name: string;
    industry?: string;
    planTier?: PlanTier;
    retentionDays?: number;
}

export interface UpdateOrgInput {
    name?: string;
    industry?: string;
    planTier?: PlanTier;
    retentionDays?: number;
}

export interface CreateSiteInput {
    orgId: string;
    name: string;
    lat: number;
    lng: number;
    geofenceRadiusM?: number;
    emergencyNumber?: string;
    shiftPinHash: string;
}

export interface UpdateSiteInput {
    name?: string;
    lat?: number;
    lng?: number;
    geofenceRadiusM?: number;
    emergencyNumber?: string;
    shiftPinHash?: string;
}

export interface CreateUserInput {
    email: string;
    phone?: string | null;
    passwordHash?: string | null;
    mfaEnabled?: boolean;
    status?: UserStatus;
    displayName?: string | null;
}

export interface CreateMembershipInput {
    userId: string;
    orgId: string;
    siteId?: string | null;
    role: MemberRole;
}

export interface CreateKioskInput {
    orgId: string;
    siteId: string;
    label: string;
    deviceTokenHash: string;
}

export interface CreateAllowlistInput {
    orgId: string;
    siteId: string;
    phoneHash: string;
    phoneMasked: string;
    displayName: string;
    contractorOrg?: string | null;
}

export interface CreateIncidentRecordInput {
    orgId: string;
    siteId: string;
    reporterType: ReporterType;
    reporterLabel?: string | null;
    reportMode: ReportMode;
    severity: SeverityLevel;
    hazardCategory: HazardCategory;
    confidence: ConfidenceLevel;
    sopId?: string | null;
    sopCode?: string | null;
    summary: string;
    actions: string[];
    doNotDo: string[];
    latencyMs?: number | null;
    costUsd?: number | null;
    lat?: number | null;
    lng?: number | null;
    isFallback?: boolean;
}

export interface ListIncidentsFilter {
    orgId: string;
    siteId?: string | null;
    status?: IncidentStatus;
    severity?: SeverityLevel;
    limit?: number;
}

export interface CreateSessionInput {
    tokenHash: string;
    actorKind: SessionActorKind;
    actorId: string;
    orgId: string;
    siteId?: string | null;
    role?: MemberRole | null;
    email?: string | null;
    displayName?: string | null;
    contractorOrg?: string | null;
    expiresAt: Date;
}

export interface CreateOtpChallengeInput {
    orgId: string;
    siteId?: string | null;
    purpose: OtpPurpose;
    targetHash: string;
    codeHash: string;
    expiresAt: Date;
}

export interface AppendAuditLogInput {
    orgId: string;
    actorId: string;
    actorKind: SessionActorKind | 'system';
    action: string;
    resourceType: string;
    resourceId?: string | null;
    ipHash?: string | null;
}

// ─── Public Projection Helpers (Strip Secret Hashes) ─────────────────────────

export function toPublicSite(site: StoredSite): SiteRecord {
    const { shiftPinHash: _pinHash, ...pub } = site;
    return pub;
}

export function toPublicUser(user: StoredUser): UserRecord {
    const { passwordHash: _passwordHash, ...pub } = user;
    return pub;
}

export function toPublicKiosk(kiosk: StoredKioskDevice): KioskDeviceRecord {
    const { deviceTokenHash: _tokenHash, ...pub } = kiosk;
    return pub;
}

export function toPublicAllowlist(entry: StoredAllowlistEntry): WorkerAllowlistRecord {
    const { phoneHash: _phoneHash, ...pub } = entry;
    return pub;
}

// ─── Repository Interface ────────────────────────────────────────────────────

export interface EnterpriseRepository {
    // Organizations
    createOrg(input: CreateOrgInput): Promise<OrganizationRecord>;
    getOrgById(orgId: string): Promise<OrganizationRecord | null>;
    updateOrg(orgId: string, patch: UpdateOrgInput): Promise<OrganizationRecord | null>;

    // Sites (strictly scoped by orgId)
    createSite(input: CreateSiteInput): Promise<StoredSite>;
    getSiteById(orgId: string, siteId: string): Promise<StoredSite | null>;
    getSiteByIdUnsafe(siteId: string): Promise<StoredSite | null>;
    listSitesByOrg(orgId: string, siteIdFilter?: string | null): Promise<StoredSite[]>;
    updateSite(orgId: string, siteId: string, patch: UpdateSiteInput): Promise<StoredSite | null>;
    rotateSiteQrSecret(orgId: string, siteId: string, newShiftPinHash?: string): Promise<StoredSite | null>;

    // Users & Memberships
    createUser(input: CreateUserInput): Promise<StoredUser>;
    getUserById(userId: string): Promise<StoredUser | null>;
    getUserByEmail(email: string): Promise<StoredUser | null>;
    updateUserStatus(userId: string, status: UserStatus): Promise<StoredUser | null>;
    createMembership(input: CreateMembershipInput): Promise<MembershipRecord>;
    getMembership(userId: string, orgId: string): Promise<MembershipRecord | null>;
    listMembershipsByUser(userId: string): Promise<MembershipRecord[]>;
    listOrgMembers(orgId: string): Promise<OrgMemberView[]>;
    updateMembership(
        orgId: string,
        userId: string,
        patch: { role?: MemberRole; siteId?: string | null }
    ): Promise<MembershipRecord | null>;

    // Shared Bay Kiosk Devices
    createKiosk(input: CreateKioskInput): Promise<StoredKioskDevice>;
    getKioskById(orgId: string, kioskId: string): Promise<StoredKioskDevice | null>;
    getKioskByTokenHash(tokenHash: string): Promise<StoredKioskDevice | null>;
    listKiosks(orgId: string, siteIdFilter?: string | null): Promise<StoredKioskDevice[]>;
    revokeKiosk(orgId: string, kioskId: string): Promise<StoredKioskDevice | null>;
    touchKioskLastSeen(kioskId: string): Promise<void>;

    // Pre-Approved BYOD Worker Allowlist
    createAllowlistEntry(input: CreateAllowlistInput): Promise<StoredAllowlistEntry>;
    getAllowlistEntryById(orgId: string, entryId: string): Promise<StoredAllowlistEntry | null>;
    getAllowlistByPhoneHash(
        orgId: string,
        siteId: string,
        phoneHash: string
    ): Promise<StoredAllowlistEntry | null>;
    listAllowlist(orgId: string, siteIdFilter?: string | null): Promise<StoredAllowlistEntry[]>;
    revokeAllowlistEntry(orgId: string, entryId: string): Promise<StoredAllowlistEntry | null>;
    reactivateAllowlistEntry(orgId: string, entryId: string): Promise<StoredAllowlistEntry | null>;

    // Incidents (strictly scoped by orgId)
    createIncident(input: CreateIncidentRecordInput): Promise<IncidentRecordDto>;
    getIncidentById(orgId: string, incidentId: string): Promise<IncidentRecordDto | null>;
    listIncidents(filter: ListIncidentsFilter): Promise<IncidentRecordDto[]>;
    updateIncidentStatus(
        orgId: string,
        incidentId: string,
        status: IncidentStatus
    ): Promise<IncidentRecordDto | null>;

    // Sessions (stored hashed)
    createSession(input: CreateSessionInput): Promise<StoredSession>;
    getSessionByTokenHash(tokenHash: string): Promise<StoredSession | null>;
    revokeSessionById(sessionId: string): Promise<void>;
    revokeSessionsForActor(
        orgId: string,
        actorKind: SessionActorKind,
        actorId: string
    ): Promise<number>;
    revokeShiftQrSessionsForSite(orgId: string, siteId: string): Promise<number>;

    // OTP & Magic-Link Challenges (stored hashed)
    createOtpChallenge(input: CreateOtpChallengeInput): Promise<StoredOtpChallenge>;
    getLatestActiveOtpChallenge(
        orgId: string,
        purpose: OtpPurpose,
        targetHash: string
    ): Promise<StoredOtpChallenge | null>;
    incrementOtpAttempts(challengeId: string): Promise<number>;
    consumeOtpChallenge(challengeId: string): Promise<void>;

    // Append-Only Audit Logs (no PII)
    appendAuditLog(input: AppendAuditLogInput): Promise<AuditLogRecord>;
    listAuditLogs(orgId: string, limit?: number): Promise<AuditLogRecord[]>;
}
