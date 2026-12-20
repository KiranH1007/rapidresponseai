/**
 * In-Memory Implementation of `EnterpriseRepository`
 *
 * Mirrors PostgreSQL `org_id` tenant isolation, unique constraints, and
 * append-only audit log semantics so unit and Supertest integration suites run
 * deterministically without requiring a live database server.
 */

import { randomUUID } from 'node:crypto';
import type {
    AuditLogRecord,
    IncidentRecordDto,
    IncidentStatus,
    MemberRole,
    MembershipRecord,
    OrganizationRecord,
    SessionActorKind,
    UserStatus,
} from '../types/enterprise.js';
import type {
    AppendAuditLogInput,
    CreateAllowlistInput,
    CreateIncidentRecordInput,
    CreateKioskInput,
    CreateMembershipInput,
    CreateOrgInput,
    CreateOtpChallengeInput,
    CreateSessionInput,
    CreateSiteInput,
    CreateUserInput,
    EnterpriseRepository,
    ListIncidentsFilter,
    OrgMemberView,
    OtpPurpose,
    StoredAllowlistEntry,
    StoredKioskDevice,
    StoredOtpChallenge,
    StoredSession,
    StoredSite,
    StoredUser,
    UpdateOrgInput,
    UpdateSiteInput,
} from './repository.js';
import { toPublicUser } from './repository.js';

function clone<T>(value: T): T {
    return structuredClone(value);
}

/**
 * Creates a fresh isolated in-memory `EnterpriseRepository`.
 *
 * Returns:
 *     EnterpriseRepository: Zero-dependency repository for tests and local sandboxes.
 */
export function createInMemoryRepository(): EnterpriseRepository {
    const orgs = new Map<string, OrganizationRecord>();
    const sites = new Map<string, StoredSite>();
    const users = new Map<string, StoredUser>();
    const memberships = new Map<string, MembershipRecord>();
    const kiosks = new Map<string, StoredKioskDevice>();
    const allowlist = new Map<string, StoredAllowlistEntry>();
    const incidents = new Map<string, IncidentRecordDto>();
    const sessions = new Map<string, StoredSession>();
    const otpChallenges = new Map<string, StoredOtpChallenge>();
    const auditLogs: AuditLogRecord[] = [];
    let seq = 0;
    const nextTimestamp = (): string => {
        // Monotonic millisecond offset prevents non-deterministic sort order in fast unit tests.
        seq += 1;
        return new Date(Date.now() + seq).toISOString();
    };

    const byNewest = <T extends { createdAt: string }>(a: T, b: T): number =>
        b.createdAt.localeCompare(a.createdAt);

    return {
        async createOrg(input: CreateOrgInput): Promise<OrganizationRecord> {
            const record: OrganizationRecord = {
                id: randomUUID(),
                name: input.name,
                industry: input.industry ?? 'general',
                planTier: input.planTier ?? 'trial',
                retentionDays: input.retentionDays ?? 90,
                createdAt: nextTimestamp(),
            };
            orgs.set(record.id, record);
            return clone(record);
        },

        async getOrgById(orgId: string): Promise<OrganizationRecord | null> {
            const record = orgs.get(orgId);
            return record ? clone(record) : null;
        },

        async updateOrg(orgId: string, patch: UpdateOrgInput): Promise<OrganizationRecord | null> {
            const existing = orgs.get(orgId);
            if (!existing) return null;
            const updated: OrganizationRecord = {
                ...existing,
                ...(patch.name !== undefined ? { name: patch.name } : {}),
                ...(patch.industry !== undefined ? { industry: patch.industry } : {}),
                ...(patch.planTier !== undefined ? { planTier: patch.planTier } : {}),
                ...(patch.retentionDays !== undefined ? { retentionDays: patch.retentionDays } : {}),
            };
            orgs.set(orgId, updated);
            return clone(updated);
        },

        async createSite(input: CreateSiteInput): Promise<StoredSite> {
            const record: StoredSite = {
                id: randomUUID(),
                orgId: input.orgId,
                name: input.name,
                lat: input.lat,
                lng: input.lng,
                geofenceRadiusM: input.geofenceRadiusM ?? 500,
                emergencyNumber: input.emergencyNumber ?? '112',
                shiftPinHash: input.shiftPinHash,
                qrSecretVersion: 1,
                createdAt: nextTimestamp(),
            };
            sites.set(record.id, record);
            return clone(record);
        },

        async getSiteById(orgId: string, siteId: string): Promise<StoredSite | null> {
            const record = sites.get(siteId);
            if (!record || record.orgId !== orgId) return null;
            return clone(record);
        },

        async getSiteByIdUnsafe(siteId: string): Promise<StoredSite | null> {
            const record = sites.get(siteId);
            return record ? clone(record) : null;
        },

        async listSitesByOrg(orgId: string, siteIdFilter?: string | null): Promise<StoredSite[]> {
            return Array.from(sites.values())
                .filter((s) => s.orgId === orgId && (!siteIdFilter || s.id === siteIdFilter))
                .sort(byNewest)
                .map(clone);
        },

        async updateSite(
            orgId: string,
            siteId: string,
            patch: UpdateSiteInput
        ): Promise<StoredSite | null> {
            const existing = sites.get(siteId);
            if (!existing || existing.orgId !== orgId) return null;
            const updated: StoredSite = {
                ...existing,
                ...(patch.name !== undefined ? { name: patch.name } : {}),
                ...(patch.lat !== undefined ? { lat: patch.lat } : {}),
                ...(patch.lng !== undefined ? { lng: patch.lng } : {}),
                ...(patch.geofenceRadiusM !== undefined
                    ? { geofenceRadiusM: patch.geofenceRadiusM }
                    : {}),
                ...(patch.emergencyNumber !== undefined
                    ? { emergencyNumber: patch.emergencyNumber }
                    : {}),
                ...(patch.shiftPinHash !== undefined ? { shiftPinHash: patch.shiftPinHash } : {}),
            };
            sites.set(siteId, updated);
            return clone(updated);
        },

        async rotateSiteQrSecret(
            orgId: string,
            siteId: string,
            newShiftPinHash?: string
        ): Promise<StoredSite | null> {
            const existing = sites.get(siteId);
            if (!existing || existing.orgId !== orgId) return null;
            const updated: StoredSite = {
                ...existing,
                qrSecretVersion: existing.qrSecretVersion + 1,
                ...(newShiftPinHash !== undefined ? { shiftPinHash: newShiftPinHash } : {}),
            };
            sites.set(siteId, updated);
            return clone(updated);
        },

        async createUser(input: CreateUserInput): Promise<StoredUser> {
            const normalizedEmail = input.email.toLowerCase();
            for (const existing of users.values()) {
                if (existing.email === normalizedEmail) {
                    const err = new Error('User email already exists') as Error & { code?: string };
                    err.code = '23505';
                    throw err;
                }
            }
            const record: StoredUser = {
                id: randomUUID(),
                email: normalizedEmail,
                phone: input.phone ?? null,
                passwordHash: input.passwordHash ?? null,
                mfaEnabled: input.mfaEnabled ?? false,
                status: input.status ?? 'active',
                displayName: input.displayName ?? null,
                createdAt: nextTimestamp(),
            };
            users.set(record.id, record);
            return clone(record);
        },

        async getUserById(userId: string): Promise<StoredUser | null> {
            const record = users.get(userId);
            return record ? clone(record) : null;
        },

        async getUserByEmail(email: string): Promise<StoredUser | null> {
            const normalized = email.toLowerCase();
            for (const record of users.values()) {
                if (record.email === normalized) return clone(record);
            }
            return null;
        },

        async updateUserStatus(userId: string, status: UserStatus): Promise<StoredUser | null> {
            const existing = users.get(userId);
            if (!existing) return null;
            const updated: StoredUser = { ...existing, status };
            users.set(userId, updated);
            return clone(updated);
        },

        async createMembership(input: CreateMembershipInput): Promise<MembershipRecord> {
            for (const existing of memberships.values()) {
                if (existing.userId === input.userId && existing.orgId === input.orgId) {
                    const err = new Error('Membership already exists') as Error & { code?: string };
                    err.code = '23505';
                    throw err;
                }
            }
            const record: MembershipRecord = {
                id: randomUUID(),
                userId: input.userId,
                orgId: input.orgId,
                siteId: input.siteId ?? null,
                role: input.role,
                createdAt: nextTimestamp(),
            };
            memberships.set(record.id, record);
            return clone(record);
        },

        async getMembership(userId: string, orgId: string): Promise<MembershipRecord | null> {
            for (const record of memberships.values()) {
                if (record.userId === userId && record.orgId === orgId) return clone(record);
            }
            return null;
        },

        async listMembershipsByUser(userId: string): Promise<MembershipRecord[]> {
            return Array.from(memberships.values())
                .filter((m) => m.userId === userId)
                .sort(byNewest)
                .map(clone);
        },

        async listOrgMembers(orgId: string): Promise<OrgMemberView[]> {
            return Array.from(memberships.values())
                .filter((m) => m.orgId === orgId)
                .sort(byNewest)
                .map((membership) => {
                    const user = users.get(membership.userId);
                    if (!user) return null;
                    return {
                        membership: clone(membership),
                        user: toPublicUser(clone(user)),
                    };
                })
                .filter((item): item is OrgMemberView => item !== null);
        },

        async updateMembership(
            orgId: string,
            userId: string,
            patch: { role?: MemberRole; siteId?: string | null }
        ): Promise<MembershipRecord | null> {
            for (const [id, existing] of memberships.entries()) {
                if (existing.orgId === orgId && existing.userId === userId) {
                    const updated: MembershipRecord = {
                        ...existing,
                        ...(patch.role !== undefined ? { role: patch.role } : {}),
                        ...(patch.siteId !== undefined ? { siteId: patch.siteId } : {}),
                    };
                    memberships.set(id, updated);
                    return clone(updated);
                }
            }
            return null;
        },

        async createKiosk(input: CreateKioskInput): Promise<StoredKioskDevice> {
            const record: StoredKioskDevice = {
                id: randomUUID(),
                orgId: input.orgId,
                siteId: input.siteId,
                label: input.label,
                deviceTokenHash: input.deviceTokenHash,
                revokedAt: null,
                lastSeenAt: null,
                createdAt: nextTimestamp(),
            };
            kiosks.set(record.id, record);
            return clone(record);
        },

        async getKioskById(orgId: string, kioskId: string): Promise<StoredKioskDevice | null> {
            const record = kiosks.get(kioskId);
            if (!record || record.orgId !== orgId) return null;
            return clone(record);
        },

        async getKioskByTokenHash(tokenHash: string): Promise<StoredKioskDevice | null> {
            for (const record of kiosks.values()) {
                if (record.deviceTokenHash === tokenHash) return clone(record);
            }
            return null;
        },

        async listKiosks(orgId: string, siteIdFilter?: string | null): Promise<StoredKioskDevice[]> {
            return Array.from(kiosks.values())
                .filter((k) => k.orgId === orgId && (!siteIdFilter || k.siteId === siteIdFilter))
                .sort(byNewest)
                .map(clone);
        },

        async revokeKiosk(orgId: string, kioskId: string): Promise<StoredKioskDevice | null> {
            const existing = kiosks.get(kioskId);
            if (!existing || existing.orgId !== orgId) return null;
            const updated: StoredKioskDevice = {
                ...existing,
                revokedAt: new Date().toISOString(),
            };
            kiosks.set(kioskId, updated);
            return clone(updated);
        },

        async touchKioskLastSeen(kioskId: string): Promise<void> {
            const existing = kiosks.get(kioskId);
            if (existing) {
                kiosks.set(kioskId, { ...existing, lastSeenAt: new Date().toISOString() });
            }
        },

        async createAllowlistEntry(input: CreateAllowlistInput): Promise<StoredAllowlistEntry> {
            for (const existing of allowlist.values()) {
                if (
                    existing.orgId === input.orgId &&
                    existing.siteId === input.siteId &&
                    existing.phoneHash === input.phoneHash
                ) {
                    const err = new Error('Worker phone already allowlisted for this site') as Error & {
                        code?: string;
                    };
                    err.code = '23505';
                    throw err;
                }
            }
            const record: StoredAllowlistEntry = {
                id: randomUUID(),
                orgId: input.orgId,
                siteId: input.siteId,
                phoneHash: input.phoneHash,
                phoneMasked: input.phoneMasked,
                displayName: input.displayName,
                contractorOrg: input.contractorOrg ?? null,
                active: true,
                revokedAt: null,
                createdAt: nextTimestamp(),
            };
            allowlist.set(record.id, record);
            return clone(record);
        },

        async getAllowlistEntryById(
            orgId: string,
            entryId: string
        ): Promise<StoredAllowlistEntry | null> {
            const record = allowlist.get(entryId);
            if (!record || record.orgId !== orgId) return null;
            return clone(record);
        },

        async getAllowlistByPhoneHash(
            orgId: string,
            siteId: string,
            phoneHash: string
        ): Promise<StoredAllowlistEntry | null> {
            for (const record of allowlist.values()) {
                if (
                    record.orgId === orgId &&
                    record.siteId === siteId &&
                    record.phoneHash === phoneHash
                ) {
                    return clone(record);
                }
            }
            return null;
        },

        async listAllowlist(
            orgId: string,
            siteIdFilter?: string | null
        ): Promise<StoredAllowlistEntry[]> {
            return Array.from(allowlist.values())
                .filter((e) => e.orgId === orgId && (!siteIdFilter || e.siteId === siteIdFilter))
                .sort(byNewest)
                .map(clone);
        },

        async revokeAllowlistEntry(
            orgId: string,
            entryId: string
        ): Promise<StoredAllowlistEntry | null> {
            const existing = allowlist.get(entryId);
            if (!existing || existing.orgId !== orgId) return null;
            const updated: StoredAllowlistEntry = {
                ...existing,
                active: false,
                revokedAt: new Date().toISOString(),
            };
            allowlist.set(entryId, updated);
            return clone(updated);
        },

        async reactivateAllowlistEntry(
            orgId: string,
            entryId: string
        ): Promise<StoredAllowlistEntry | null> {
            const existing = allowlist.get(entryId);
            if (!existing || existing.orgId !== orgId) return null;
            const updated: StoredAllowlistEntry = {
                ...existing,
                active: true,
                revokedAt: null,
            };
            allowlist.set(entryId, updated);
            return clone(updated);
        },

        async createIncident(input: CreateIncidentRecordInput): Promise<IncidentRecordDto> {
            const now = nextTimestamp();
            const record: IncidentRecordDto = {
                id: randomUUID(),
                orgId: input.orgId,
                siteId: input.siteId,
                reporterType: input.reporterType,
                reporterLabel: input.reporterLabel ?? null,
                reportMode: input.reportMode,
                severity: input.severity,
                hazardCategory: input.hazardCategory,
                confidence: input.confidence,
                sopId: input.sopId ?? null,
                sopCode: input.sopCode ?? null,
                summary: input.summary,
                actions: [...input.actions],
                doNotDo: [...input.doNotDo],
                status: 'open',
                latencyMs: input.latencyMs ?? null,
                costUsd: input.costUsd ?? null,
                lat: input.lat ?? null,
                lng: input.lng ?? null,
                isFallback: input.isFallback ?? false,
                createdAt: now,
                updatedAt: now,
            };
            incidents.set(record.id, record);
            return clone(record);
        },

        async getIncidentById(orgId: string, incidentId: string): Promise<IncidentRecordDto | null> {
            const record = incidents.get(incidentId);
            if (!record || record.orgId !== orgId) return null;
            return clone(record);
        },

        async listIncidents(filter: ListIncidentsFilter): Promise<IncidentRecordDto[]> {
            const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
            return Array.from(incidents.values())
                .filter((i) => {
                    if (i.orgId !== filter.orgId) return false;
                    if (filter.siteId && i.siteId !== filter.siteId) return false;
                    if (filter.status && i.status !== filter.status) return false;
                    if (filter.severity && i.severity !== filter.severity) return false;
                    return true;
                })
                .sort(byNewest)
                .slice(0, limit)
                .map(clone);
        },

        async updateIncidentStatus(
            orgId: string,
            incidentId: string,
            status: IncidentStatus
        ): Promise<IncidentRecordDto | null> {
            const existing = incidents.get(incidentId);
            if (!existing || existing.orgId !== orgId) return null;
            const updated: IncidentRecordDto = {
                ...existing,
                status,
                updatedAt: nextTimestamp(),
            };
            incidents.set(incidentId, updated);
            return clone(updated);
        },

        async createSession(input: CreateSessionInput): Promise<StoredSession> {
            const record: StoredSession = {
                id: randomUUID(),
                tokenHash: input.tokenHash,
                actorKind: input.actorKind,
                actorId: input.actorId,
                orgId: input.orgId,
                siteId: input.siteId ?? null,
                role: input.role ?? null,
                email: input.email ?? null,
                displayName: input.displayName ?? null,
                contractorOrg: input.contractorOrg ?? null,
                expiresAt: input.expiresAt.toISOString(),
                revokedAt: null,
                createdAt: nextTimestamp(),
            };
            sessions.set(record.id, record);
            return clone(record);
        },

        async getSessionByTokenHash(tokenHash: string): Promise<StoredSession | null> {
            for (const record of sessions.values()) {
                if (record.tokenHash === tokenHash) return clone(record);
            }
            return null;
        },

        async revokeSessionById(sessionId: string): Promise<void> {
            const existing = sessions.get(sessionId);
            if (existing) {
                sessions.set(sessionId, { ...existing, revokedAt: new Date().toISOString() });
            }
        },

        async revokeSessionsForActor(
            orgId: string,
            actorKind: SessionActorKind,
            actorId: string
        ): Promise<number> {
            let count = 0;
            const now = new Date().toISOString();
            for (const [id, record] of sessions.entries()) {
                if (
                    record.orgId === orgId &&
                    record.actorKind === actorKind &&
                    record.actorId === actorId &&
                    !record.revokedAt
                ) {
                    sessions.set(id, { ...record, revokedAt: now });
                    count += 1;
                }
            }
            return count;
        },

        async revokeShiftQrSessionsForSite(orgId: string, siteId: string): Promise<number> {
            let count = 0;
            const now = new Date().toISOString();
            for (const [id, record] of sessions.entries()) {
                if (
                    record.orgId === orgId &&
                    record.siteId === siteId &&
                    record.actorKind === 'shift_qr' &&
                    !record.revokedAt
                ) {
                    sessions.set(id, { ...record, revokedAt: now });
                    count += 1;
                }
            }
            return count;
        },

        async createOtpChallenge(input: CreateOtpChallengeInput): Promise<StoredOtpChallenge> {
            const record: StoredOtpChallenge = {
                id: randomUUID(),
                orgId: input.orgId,
                siteId: input.siteId ?? null,
                purpose: input.purpose,
                targetHash: input.targetHash,
                codeHash: input.codeHash,
                attempts: 0,
                expiresAt: input.expiresAt.toISOString(),
                consumedAt: null,
                createdAt: nextTimestamp(),
            };
            otpChallenges.set(record.id, record);
            return clone(record);
        },

        async getLatestActiveOtpChallenge(
            orgId: string,
            purpose: OtpPurpose,
            targetHash: string
        ): Promise<StoredOtpChallenge | null> {
            const matches = Array.from(otpChallenges.values())
                .filter(
                    (c) =>
                        c.orgId === orgId &&
                        c.purpose === purpose &&
                        c.targetHash === targetHash &&
                        !c.consumedAt
                )
                .sort(byNewest);
            return matches[0] ? clone(matches[0]) : null;
        },

        async incrementOtpAttempts(challengeId: string): Promise<number> {
            const existing = otpChallenges.get(challengeId);
            if (!existing) return 0;
            const attempts = existing.attempts + 1;
            otpChallenges.set(challengeId, { ...existing, attempts });
            return attempts;
        },

        async consumeOtpChallenge(challengeId: string): Promise<void> {
            const existing = otpChallenges.get(challengeId);
            if (existing) {
                otpChallenges.set(challengeId, { ...existing, consumedAt: new Date().toISOString() });
            }
        },

        async appendAuditLog(input: AppendAuditLogInput): Promise<AuditLogRecord> {
            const record: AuditLogRecord = {
                id: randomUUID(),
                orgId: input.orgId,
                actorId: input.actorId,
                actorKind: input.actorKind,
                action: input.action,
                resourceType: input.resourceType,
                resourceId: input.resourceId ?? null,
                ipHash: input.ipHash ?? null,
                createdAt: nextTimestamp(),
            };
            auditLogs.push(record);
            return clone(record);
        },

        async listAuditLogs(orgId: string, limit = 100): Promise<AuditLogRecord[]> {
            const boundedLimit = Math.min(Math.max(limit, 1), 200);
            return auditLogs
                .filter((log) => log.orgId === orgId)
                .sort(byNewest)
                .slice(0, boundedLimit)
                .map(clone);
        },
    };
}
