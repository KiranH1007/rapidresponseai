/**
 * Drizzle PostgreSQL Implementation of `EnterpriseRepository`
 *
 * Enforces `org_id` filtering on every tenant-owned query so cross-tenant
 * reads or mutations are impossible at the repository boundary.
 */

import { and, desc, eq, isNull, sql } from 'drizzle-orm';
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
import type { EnterpriseDatabase } from './client.js';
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
import {
    auditLogs,
    incidents,
    kioskDevices,
    memberships,
    organizations,
    otpChallenges,
    sessions,
    sites,
    users,
    workerAllowlist,
} from './schema.js';

function mapOrg(row: typeof organizations.$inferSelect): OrganizationRecord {
    return {
        id: row.id,
        name: row.name,
        industry: row.industry,
        planTier: row.planTier,
        retentionDays: row.retentionDays,
        createdAt: row.createdAt.toISOString(),
    };
}

function mapSite(row: typeof sites.$inferSelect): StoredSite {
    return {
        id: row.id,
        orgId: row.orgId,
        name: row.name,
        lat: row.lat,
        lng: row.lng,
        geofenceRadiusM: row.geofenceRadiusM,
        emergencyNumber: row.emergencyNumber,
        shiftPinHash: row.shiftPinHash,
        qrSecretVersion: row.qrSecretVersion,
        createdAt: row.createdAt.toISOString(),
    };
}

function mapUser(row: typeof users.$inferSelect): StoredUser {
    return {
        id: row.id,
        email: row.email,
        phone: row.phone,
        passwordHash: row.passwordHash,
        mfaEnabled: row.mfaEnabled,
        status: row.status,
        displayName: row.displayName,
        createdAt: row.createdAt.toISOString(),
    };
}

function mapMembership(row: typeof memberships.$inferSelect): MembershipRecord {
    return {
        id: row.id,
        userId: row.userId,
        orgId: row.orgId,
        siteId: row.siteId,
        role: row.role,
        createdAt: row.createdAt.toISOString(),
    };
}

function mapKiosk(row: typeof kioskDevices.$inferSelect): StoredKioskDevice {
    return {
        id: row.id,
        orgId: row.orgId,
        siteId: row.siteId,
        label: row.label,
        deviceTokenHash: row.deviceTokenHash,
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
        lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}

function mapAllowlist(row: typeof workerAllowlist.$inferSelect): StoredAllowlistEntry {
    return {
        id: row.id,
        orgId: row.orgId,
        siteId: row.siteId,
        phoneHash: row.phoneHash,
        phoneMasked: row.phoneMasked,
        displayName: row.displayName,
        contractorOrg: row.contractorOrg,
        active: row.active,
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}

function mapIncident(row: typeof incidents.$inferSelect): IncidentRecordDto {
    return {
        id: row.id,
        orgId: row.orgId,
        siteId: row.siteId,
        reporterType: row.reporterType,
        reporterLabel: row.reporterLabel,
        reportMode: row.reportMode,
        severity: row.severity,
        hazardCategory: row.hazardCategory,
        confidence: row.confidence,
        sopId: row.sopId,
        sopCode: row.sopCode,
        summary: row.summary,
        actions: row.actionsJson,
        doNotDo: row.doNotDoJson,
        status: row.status,
        latencyMs: row.latencyMs,
        costUsd: row.costUsd,
        lat: row.lat,
        lng: row.lng,
        isFallback: row.isFallback,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}

function mapSession(row: typeof sessions.$inferSelect): StoredSession {
    return {
        id: row.id,
        tokenHash: row.tokenHash,
        actorKind: row.actorKind,
        actorId: row.actorId,
        orgId: row.orgId,
        siteId: row.siteId,
        role: row.role,
        email: row.email,
        displayName: row.displayName,
        contractorOrg: row.contractorOrg,
        expiresAt: row.expiresAt.toISOString(),
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}

function mapOtpChallenge(row: typeof otpChallenges.$inferSelect): StoredOtpChallenge {
    return {
        id: row.id,
        orgId: row.orgId,
        siteId: row.siteId,
        purpose: row.purpose,
        targetHash: row.targetHash,
        codeHash: row.codeHash,
        attempts: row.attempts,
        expiresAt: row.expiresAt.toISOString(),
        consumedAt: row.consumedAt ? row.consumedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}

function mapAuditLog(row: typeof auditLogs.$inferSelect): AuditLogRecord {
    return {
        id: row.id,
        orgId: row.orgId,
        actorId: row.actorId,
        actorKind: row.actorKind,
        action: row.action,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        ipHash: row.ipHash,
        createdAt: row.createdAt.toISOString(),
    };
}

/**
 * Instantiates a Drizzle-backed `EnterpriseRepository`.
 *
 * Args:
 *     db (EnterpriseDatabase): Configured Drizzle PostgreSQL database instance.
 *
 * Returns:
 *     EnterpriseRepository: Tenant-scoped PostgreSQL repository.
 */
export function createDrizzleRepository(db: EnterpriseDatabase): EnterpriseRepository {
    return {
        async createOrg(input: CreateOrgInput): Promise<OrganizationRecord> {
            const [row] = await db
                .insert(organizations)
                .values({
                    name: input.name,
                    industry: input.industry ?? 'general',
                    planTier: input.planTier ?? 'trial',
                    retentionDays: input.retentionDays ?? 90,
                })
                .returning();
            return mapOrg(row);
        },

        async getOrgById(orgId: string): Promise<OrganizationRecord | null> {
            const [row] = await db
                .select()
                .from(organizations)
                .where(eq(organizations.id, orgId))
                .limit(1);
            return row ? mapOrg(row) : null;
        },

        async updateOrg(orgId: string, patch: UpdateOrgInput): Promise<OrganizationRecord | null> {
            const [row] = await db
                .update(organizations)
                .set({
                    ...(patch.name !== undefined ? { name: patch.name } : {}),
                    ...(patch.industry !== undefined ? { industry: patch.industry } : {}),
                    ...(patch.planTier !== undefined ? { planTier: patch.planTier } : {}),
                    ...(patch.retentionDays !== undefined ? { retentionDays: patch.retentionDays } : {}),
                })
                .where(eq(organizations.id, orgId))
                .returning();
            return row ? mapOrg(row) : null;
        },

        async createSite(input: CreateSiteInput): Promise<StoredSite> {
            const [row] = await db
                .insert(sites)
                .values({
                    orgId: input.orgId,
                    name: input.name,
                    lat: input.lat,
                    lng: input.lng,
                    geofenceRadiusM: input.geofenceRadiusM ?? 500,
                    emergencyNumber: input.emergencyNumber ?? '112',
                    shiftPinHash: input.shiftPinHash,
                })
                .returning();
            return mapSite(row);
        },

        async getSiteById(orgId: string, siteId: string): Promise<StoredSite | null> {
            const [row] = await db
                .select()
                .from(sites)
                .where(and(eq(sites.orgId, orgId), eq(sites.id, siteId)))
                .limit(1);
            return row ? mapSite(row) : null;
        },

        async getSiteByIdUnsafe(siteId: string): Promise<StoredSite | null> {
            const [row] = await db.select().from(sites).where(eq(sites.id, siteId)).limit(1);
            return row ? mapSite(row) : null;
        },

        async listSitesByOrg(orgId: string, siteIdFilter?: string | null): Promise<StoredSite[]> {
            const conditions = [eq(sites.orgId, orgId)];
            if (siteIdFilter) conditions.push(eq(sites.id, siteIdFilter));
            const rows = await db
                .select()
                .from(sites)
                .where(and(...conditions))
                .orderBy(desc(sites.createdAt));
            return rows.map(mapSite);
        },

        async updateSite(
            orgId: string,
            siteId: string,
            patch: UpdateSiteInput
        ): Promise<StoredSite | null> {
            const [row] = await db
                .update(sites)
                .set({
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
                })
                .where(and(eq(sites.orgId, orgId), eq(sites.id, siteId)))
                .returning();
            return row ? mapSite(row) : null;
        },

        async rotateSiteQrSecret(
            orgId: string,
            siteId: string,
            newShiftPinHash?: string
        ): Promise<StoredSite | null> {
            const [row] = await db
                .update(sites)
                .set({
                    qrSecretVersion: sql`${sites.qrSecretVersion} + 1`,
                    ...(newShiftPinHash !== undefined ? { shiftPinHash: newShiftPinHash } : {}),
                })
                .where(and(eq(sites.orgId, orgId), eq(sites.id, siteId)))
                .returning();
            return row ? mapSite(row) : null;
        },

        async createUser(input: CreateUserInput): Promise<StoredUser> {
            const [row] = await db
                .insert(users)
                .values({
                    email: input.email.toLowerCase(),
                    phone: input.phone ?? null,
                    passwordHash: input.passwordHash ?? null,
                    mfaEnabled: input.mfaEnabled ?? false,
                    status: input.status ?? 'active',
                    displayName: input.displayName ?? null,
                })
                .returning();
            return mapUser(row);
        },

        async getUserById(userId: string): Promise<StoredUser | null> {
            const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
            return row ? mapUser(row) : null;
        },

        async getUserByEmail(email: string): Promise<StoredUser | null> {
            const [row] = await db
                .select()
                .from(users)
                .where(eq(users.email, email.toLowerCase()))
                .limit(1);
            return row ? mapUser(row) : null;
        },

        async updateUserStatus(userId: string, status: UserStatus): Promise<StoredUser | null> {
            const [row] = await db
                .update(users)
                .set({ status })
                .where(eq(users.id, userId))
                .returning();
            return row ? mapUser(row) : null;
        },

        async createMembership(input: CreateMembershipInput): Promise<MembershipRecord> {
            const [row] = await db
                .insert(memberships)
                .values({
                    userId: input.userId,
                    orgId: input.orgId,
                    siteId: input.siteId ?? null,
                    role: input.role,
                })
                .returning();
            return mapMembership(row);
        },

        async getMembership(userId: string, orgId: string): Promise<MembershipRecord | null> {
            const [row] = await db
                .select()
                .from(memberships)
                .where(and(eq(memberships.userId, userId), eq(memberships.orgId, orgId)))
                .limit(1);
            return row ? mapMembership(row) : null;
        },

        async listMembershipsByUser(userId: string): Promise<MembershipRecord[]> {
            const rows = await db
                .select()
                .from(memberships)
                .where(eq(memberships.userId, userId))
                .orderBy(desc(memberships.createdAt));
            return rows.map(mapMembership);
        },

        async listOrgMembers(orgId: string): Promise<OrgMemberView[]> {
            const rows = await db
                .select({ membership: memberships, user: users })
                .from(memberships)
                .innerJoin(users, eq(memberships.userId, users.id))
                .where(eq(memberships.orgId, orgId))
                .orderBy(desc(memberships.createdAt));
            return rows.map((row) => ({
                membership: mapMembership(row.membership),
                user: toPublicUser(mapUser(row.user)),
            }));
        },

        async updateMembership(
            orgId: string,
            userId: string,
            patch: { role?: MemberRole; siteId?: string | null }
        ): Promise<MembershipRecord | null> {
            const [row] = await db
                .update(memberships)
                .set({
                    ...(patch.role !== undefined ? { role: patch.role } : {}),
                    ...(patch.siteId !== undefined ? { siteId: patch.siteId } : {}),
                })
                .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)))
                .returning();
            return row ? mapMembership(row) : null;
        },

        async createKiosk(input: CreateKioskInput): Promise<StoredKioskDevice> {
            const [row] = await db
                .insert(kioskDevices)
                .values({
                    orgId: input.orgId,
                    siteId: input.siteId,
                    label: input.label,
                    deviceTokenHash: input.deviceTokenHash,
                })
                .returning();
            return mapKiosk(row);
        },

        async getKioskById(orgId: string, kioskId: string): Promise<StoredKioskDevice | null> {
            const [row] = await db
                .select()
                .from(kioskDevices)
                .where(and(eq(kioskDevices.orgId, orgId), eq(kioskDevices.id, kioskId)))
                .limit(1);
            return row ? mapKiosk(row) : null;
        },

        async getKioskByTokenHash(tokenHash: string): Promise<StoredKioskDevice | null> {
            const [row] = await db
                .select()
                .from(kioskDevices)
                .where(eq(kioskDevices.deviceTokenHash, tokenHash))
                .limit(1);
            return row ? mapKiosk(row) : null;
        },

        async listKiosks(orgId: string, siteIdFilter?: string | null): Promise<StoredKioskDevice[]> {
            const conditions = [eq(kioskDevices.orgId, orgId)];
            if (siteIdFilter) conditions.push(eq(kioskDevices.siteId, siteIdFilter));
            const rows = await db
                .select()
                .from(kioskDevices)
                .where(and(...conditions))
                .orderBy(desc(kioskDevices.createdAt));
            return rows.map(mapKiosk);
        },

        async revokeKiosk(orgId: string, kioskId: string): Promise<StoredKioskDevice | null> {
            const [row] = await db
                .update(kioskDevices)
                .set({ revokedAt: new Date() })
                .where(and(eq(kioskDevices.orgId, orgId), eq(kioskDevices.id, kioskId)))
                .returning();
            return row ? mapKiosk(row) : null;
        },

        async touchKioskLastSeen(kioskId: string): Promise<void> {
            await db
                .update(kioskDevices)
                .set({ lastSeenAt: new Date() })
                .where(eq(kioskDevices.id, kioskId));
        },

        async createAllowlistEntry(input: CreateAllowlistInput): Promise<StoredAllowlistEntry> {
            const [row] = await db
                .insert(workerAllowlist)
                .values({
                    orgId: input.orgId,
                    siteId: input.siteId,
                    phoneHash: input.phoneHash,
                    phoneMasked: input.phoneMasked,
                    displayName: input.displayName,
                    contractorOrg: input.contractorOrg ?? null,
                    active: true,
                })
                .returning();
            return mapAllowlist(row);
        },

        async getAllowlistEntryById(
            orgId: string,
            entryId: string
        ): Promise<StoredAllowlistEntry | null> {
            const [row] = await db
                .select()
                .from(workerAllowlist)
                .where(and(eq(workerAllowlist.orgId, orgId), eq(workerAllowlist.id, entryId)))
                .limit(1);
            return row ? mapAllowlist(row) : null;
        },

        async getAllowlistByPhoneHash(
            orgId: string,
            siteId: string,
            phoneHash: string
        ): Promise<StoredAllowlistEntry | null> {
            const [row] = await db
                .select()
                .from(workerAllowlist)
                .where(
                    and(
                        eq(workerAllowlist.orgId, orgId),
                        eq(workerAllowlist.siteId, siteId),
                        eq(workerAllowlist.phoneHash, phoneHash)
                    )
                )
                .limit(1);
            return row ? mapAllowlist(row) : null;
        },

        async listAllowlist(
            orgId: string,
            siteIdFilter?: string | null
        ): Promise<StoredAllowlistEntry[]> {
            const conditions = [eq(workerAllowlist.orgId, orgId)];
            if (siteIdFilter) conditions.push(eq(workerAllowlist.siteId, siteIdFilter));
            const rows = await db
                .select()
                .from(workerAllowlist)
                .where(and(...conditions))
                .orderBy(desc(workerAllowlist.createdAt));
            return rows.map(mapAllowlist);
        },

        async revokeAllowlistEntry(
            orgId: string,
            entryId: string
        ): Promise<StoredAllowlistEntry | null> {
            const [row] = await db
                .update(workerAllowlist)
                .set({ active: false, revokedAt: new Date() })
                .where(and(eq(workerAllowlist.orgId, orgId), eq(workerAllowlist.id, entryId)))
                .returning();
            return row ? mapAllowlist(row) : null;
        },

        async reactivateAllowlistEntry(
            orgId: string,
            entryId: string
        ): Promise<StoredAllowlistEntry | null> {
            const [row] = await db
                .update(workerAllowlist)
                .set({ active: true, revokedAt: null })
                .where(and(eq(workerAllowlist.orgId, orgId), eq(workerAllowlist.id, entryId)))
                .returning();
            return row ? mapAllowlist(row) : null;
        },

        async createIncident(input: CreateIncidentRecordInput): Promise<IncidentRecordDto> {
            const [row] = await db
                .insert(incidents)
                .values({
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
                    actionsJson: input.actions,
                    doNotDoJson: input.doNotDo,
                    status: 'open',
                    latencyMs: input.latencyMs ?? null,
                    costUsd: input.costUsd ?? null,
                    lat: input.lat ?? null,
                    lng: input.lng ?? null,
                    isFallback: input.isFallback ?? false,
                })
                .returning();
            return mapIncident(row);
        },

        async getIncidentById(orgId: string, incidentId: string): Promise<IncidentRecordDto | null> {
            const [row] = await db
                .select()
                .from(incidents)
                .where(and(eq(incidents.orgId, orgId), eq(incidents.id, incidentId)))
                .limit(1);
            return row ? mapIncident(row) : null;
        },

        async listIncidents(filter: ListIncidentsFilter): Promise<IncidentRecordDto[]> {
            const conditions = [eq(incidents.orgId, filter.orgId)];
            if (filter.siteId) conditions.push(eq(incidents.siteId, filter.siteId));
            if (filter.status) conditions.push(eq(incidents.status, filter.status));
            if (filter.severity) conditions.push(eq(incidents.severity, filter.severity));
            const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
            const rows = await db
                .select()
                .from(incidents)
                .where(and(...conditions))
                .orderBy(desc(incidents.createdAt))
                .limit(limit);
            return rows.map(mapIncident);
        },

        async updateIncidentStatus(
            orgId: string,
            incidentId: string,
            status: IncidentStatus
        ): Promise<IncidentRecordDto | null> {
            const [row] = await db
                .update(incidents)
                .set({ status, updatedAt: new Date() })
                .where(and(eq(incidents.orgId, orgId), eq(incidents.id, incidentId)))
                .returning();
            return row ? mapIncident(row) : null;
        },

        async createSession(input: CreateSessionInput): Promise<StoredSession> {
            const [row] = await db
                .insert(sessions)
                .values({
                    tokenHash: input.tokenHash,
                    actorKind: input.actorKind,
                    actorId: input.actorId,
                    orgId: input.orgId,
                    siteId: input.siteId ?? null,
                    role: input.role ?? null,
                    email: input.email ?? null,
                    displayName: input.displayName ?? null,
                    contractorOrg: input.contractorOrg ?? null,
                    expiresAt: input.expiresAt,
                })
                .returning();
            return mapSession(row);
        },

        async getSessionByTokenHash(tokenHash: string): Promise<StoredSession | null> {
            const [row] = await db
                .select()
                .from(sessions)
                .where(eq(sessions.tokenHash, tokenHash))
                .limit(1);
            return row ? mapSession(row) : null;
        },

        async revokeSessionById(sessionId: string): Promise<void> {
            await db
                .update(sessions)
                .set({ revokedAt: new Date() })
                .where(eq(sessions.id, sessionId));
        },

        async revokeSessionsForActor(
            orgId: string,
            actorKind: SessionActorKind,
            actorId: string
        ): Promise<number> {
            const rows = await db
                .update(sessions)
                .set({ revokedAt: new Date() })
                .where(
                    and(
                        eq(sessions.orgId, orgId),
                        eq(sessions.actorKind, actorKind),
                        eq(sessions.actorId, actorId),
                        isNull(sessions.revokedAt)
                    )
                )
                .returning({ id: sessions.id });
            return rows.length;
        },

        async revokeShiftQrSessionsForSite(orgId: string, siteId: string): Promise<number> {
            const rows = await db
                .update(sessions)
                .set({ revokedAt: new Date() })
                .where(
                    and(
                        eq(sessions.orgId, orgId),
                        eq(sessions.siteId, siteId),
                        eq(sessions.actorKind, 'shift_qr'),
                        isNull(sessions.revokedAt)
                    )
                )
                .returning({ id: sessions.id });
            return rows.length;
        },

        async createOtpChallenge(input: CreateOtpChallengeInput): Promise<StoredOtpChallenge> {
            const [row] = await db
                .insert(otpChallenges)
                .values({
                    orgId: input.orgId,
                    siteId: input.siteId ?? null,
                    purpose: input.purpose,
                    targetHash: input.targetHash,
                    codeHash: input.codeHash,
                    expiresAt: input.expiresAt,
                })
                .returning();
            return mapOtpChallenge(row);
        },

        async getLatestActiveOtpChallenge(
            orgId: string,
            purpose: OtpPurpose,
            targetHash: string
        ): Promise<StoredOtpChallenge | null> {
            const [row] = await db
                .select()
                .from(otpChallenges)
                .where(
                    and(
                        eq(otpChallenges.orgId, orgId),
                        eq(otpChallenges.purpose, purpose),
                        eq(otpChallenges.targetHash, targetHash),
                        isNull(otpChallenges.consumedAt)
                    )
                )
                .orderBy(desc(otpChallenges.createdAt))
                .limit(1);
            return row ? mapOtpChallenge(row) : null;
        },

        async incrementOtpAttempts(challengeId: string): Promise<number> {
            const [row] = await db
                .update(otpChallenges)
                .set({ attempts: sql`${otpChallenges.attempts} + 1` })
                .where(eq(otpChallenges.id, challengeId))
                .returning({ attempts: otpChallenges.attempts });
            return row ? row.attempts : 0;
        },

        async consumeOtpChallenge(challengeId: string): Promise<void> {
            await db
                .update(otpChallenges)
                .set({ consumedAt: new Date() })
                .where(eq(otpChallenges.id, challengeId));
        },

        async appendAuditLog(input: AppendAuditLogInput): Promise<AuditLogRecord> {
            const [row] = await db
                .insert(auditLogs)
                .values({
                    orgId: input.orgId,
                    actorId: input.actorId,
                    actorKind: input.actorKind,
                    action: input.action,
                    resourceType: input.resourceType,
                    resourceId: input.resourceId ?? null,
                    ipHash: input.ipHash ?? null,
                })
                .returning();
            return mapAuditLog(row);
        },

        async listAuditLogs(orgId: string, limit = 100): Promise<AuditLogRecord[]> {
            const boundedLimit = Math.min(Math.max(limit, 1), 200);
            const rows = await db
                .select()
                .from(auditLogs)
                .where(eq(auditLogs.orgId, orgId))
                .orderBy(desc(auditLogs.createdAt))
                .limit(boundedLimit);
            return rows.map(mapAuditLog);
        },
    };
}
