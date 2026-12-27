/**
 * Enterprise Multi-Tenant PostgreSQL Schema (Drizzle ORM)
 *
 * Defines all tenant-isolated tables for organizations, sites, identities,
 * RBAC memberships, shared bay kiosks, pre-approved BYOD worker allowlists,
 * SOPs, incidents, outbound webhooks, sessions, OTP challenges, and append-only
 * audit logs. Every tenant-owned row carries `org_id` for strict isolation.
 */

import {
    boolean,
    doublePrecision,
    index,
    integer,
    jsonb,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from 'drizzle-orm/pg-core';

// ─── PostgreSQL Enums ────────────────────────────────────────────────────────

export const planTierEnum = pgEnum('plan_tier', ['trial', 'site', 'enterprise']);

export const memberRoleEnum = pgEnum('member_role', [
    'org_admin',
    'ehs_officer',
    'shift_supervisor',
    'viewer',
]);

export const userStatusEnum = pgEnum('user_status', ['active', 'invited', 'disabled']);

export const reporterTypeEnum = pgEnum('reporter_type', [
    'user',
    'kiosk',
    'shift_qr',
    'otp_worker',
]);

export const actorKindEnum = pgEnum('actor_kind', [
    'user',
    'kiosk',
    'shift_qr',
    'otp_worker',
    'system',
]);

export const reportModeEnum = pgEnum('report_mode', ['emergency', 'near_miss']);

export const severityLevelEnum = pgEnum('severity_level', [
    'Critical',
    'Severe',
    'Moderate',
    'Minor',
]);

export const hazardCategoryEnum = pgEnum('hazard_category', [
    'Thermal_Fire',
    'Chemical_Hazmat',
    'Electrical',
    'Machinery_Crush',
    'Fall_Trauma',
    'Medical_Cardiac',
    'Security_Threat',
    'General',
]);

export const confidenceLevelEnum = pgEnum('confidence_level', ['high', 'medium', 'low']);

export const incidentStatusEnum = pgEnum('incident_status', [
    'open',
    'dispatched',
    'resolved',
]);

export const webhookChannelEnum = pgEnum('webhook_channel', ['slack', 'teams', 'webhook']);

export const otpPurposeEnum = pgEnum('otp_purpose', [
    'worker_login',
    'admin_mfa',
    'magic_link',
]);

// ─── Tenant & Site Tables ────────────────────────────────────────────────────

export const organizations = pgTable(
    'organizations',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        name: text('name').notNull(),
        industry: text('industry').notNull().default('general'),
        planTier: planTierEnum('plan_tier').notNull().default('trial'),
        retentionDays: integer('retention_days').notNull().default(90),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [index('idx_organizations_created_at').on(table.createdAt)]
);

export const sites = pgTable(
    'sites',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        name: text('name').notNull(),
        lat: doublePrecision('lat').notNull(),
        lng: doublePrecision('lng').notNull(),
        geofenceRadiusM: integer('geofence_radius_m').notNull().default(500),
        emergencyNumber: text('emergency_number').notNull().default('112'),
        /** scrypt-hashed 4-digit rotating Shift PIN; never exposed in API projections. */
        shiftPinHash: text('shift_pin_hash').notNull(),
        /** Incrementing version invalidates all previously signed Shift QR tokens immediately. */
        qrSecretVersion: integer('qr_secret_version').notNull().default(1),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index('idx_sites_org_id').on(table.orgId),
        index('idx_sites_created_at').on(table.createdAt),
    ]
);

// ─── Identity & RBAC Tables ──────────────────────────────────────────────────

export const users = pgTable(
    'users',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        email: text('email').notNull(),
        phone: text('phone'),
        /** scrypt-hashed password; null for SSO/magic-link-only invited accounts. */
        passwordHash: text('password_hash'),
        mfaEnabled: boolean('mfa_enabled').notNull().default(false),
        status: userStatusEnum('status').notNull().default('active'),
        displayName: text('display_name'),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex('uq_users_email').on(table.email),
        index('idx_users_created_at').on(table.createdAt),
    ]
);

export const memberships = pgTable(
    'memberships',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        userId: uuid('user_id')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        /** Null grants org-wide access across every site in the organization. */
        siteId: uuid('site_id').references(() => sites.id, { onDelete: 'cascade' }),
        role: memberRoleEnum('role').notNull(),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex('uq_memberships_user_org').on(table.userId, table.orgId),
        index('idx_memberships_org_id').on(table.orgId),
        index('idx_memberships_site_id').on(table.siteId),
    ]
);

// ─── Frontline Access Tables (Shared Kiosks & Pre-Approved BYOD Allowlist) ───

export const kioskDevices = pgTable(
    'kiosk_devices',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        siteId: uuid('site_id')
            .notNull()
            .references(() => sites.id, { onDelete: 'cascade' }),
        label: text('label').notNull(),
        /** SHA-256 hash of the opaque device token; plaintext is returned once on creation. */
        deviceTokenHash: text('device_token_hash').notNull(),
        revokedAt: timestamp('revoked_at', { withTimezone: true }),
        lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex('uq_kiosk_devices_token_hash').on(table.deviceTokenHash),
        index('idx_kiosk_devices_org_site').on(table.orgId, table.siteId),
    ]
);

export const workerAllowlist = pgTable(
    'worker_allowlist',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        siteId: uuid('site_id')
            .notNull()
            .references(() => sites.id, { onDelete: 'cascade' }),
        /** Salted HMAC-SHA256 hash of normalized E.164 phone number for PII-safe lookup. */
        phoneHash: text('phone_hash').notNull(),
        phoneMasked: text('phone_masked').notNull(),
        displayName: text('display_name').notNull(),
        contractorOrg: text('contractor_org'),
        active: boolean('active').notNull().default(true),
        revokedAt: timestamp('revoked_at', { withTimezone: true }),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex('uq_worker_allowlist_org_site_phone').on(
            table.orgId,
            table.siteId,
            table.phoneHash
        ),
        index('idx_worker_allowlist_org_site').on(table.orgId, table.siteId),
        index('idx_worker_allowlist_created_at').on(table.createdAt),
    ]
);

// ─── SOPs, Incidents & Webhooks ──────────────────────────────────────────────

export const sops = pgTable(
    'sops',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        siteId: uuid('site_id').references(() => sites.id, { onDelete: 'cascade' }),
        hazardCategory: hazardCategoryEnum('hazard_category').notNull(),
        code: text('code').notNull(),
        title: text('title').notNull(),
        directive: text('directive').notNull(),
        version: integer('version').notNull().default(1),
        approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
        approvedAt: timestamp('approved_at', { withTimezone: true }),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index('idx_sops_org_site_hazard').on(table.orgId, table.siteId, table.hazardCategory),
        index('idx_sops_created_at').on(table.createdAt),
    ]
);

export const incidents = pgTable(
    'incidents',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        siteId: uuid('site_id')
            .notNull()
            .references(() => sites.id, { onDelete: 'cascade' }),
        reporterType: reporterTypeEnum('reporter_type').notNull(),
        reporterLabel: text('reporter_label'),
        reportMode: reportModeEnum('report_mode').notNull().default('emergency'),
        severity: severityLevelEnum('severity').notNull(),
        hazardCategory: hazardCategoryEnum('hazard_category').notNull(),
        confidence: confidenceLevelEnum('confidence').notNull(),
        sopId: uuid('sop_id').references(() => sops.id, { onDelete: 'set null' }),
        sopCode: text('sop_code'),
        summary: text('summary').notNull(),
        actionsJson: jsonb('actions_json').$type<string[]>().notNull(),
        doNotDoJson: jsonb('do_not_do_json').$type<string[]>().notNull(),
        status: incidentStatusEnum('status').notNull().default('open'),
        latencyMs: integer('latency_ms'),
        costUsd: doublePrecision('cost_usd'),
        lat: doublePrecision('lat'),
        lng: doublePrecision('lng'),
        isFallback: boolean('is_fallback').notNull().default(false),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index('idx_incidents_org_created').on(table.orgId, table.createdAt),
        index('idx_incidents_org_site_status').on(table.orgId, table.siteId, table.status),
    ]
);

export const webhookEndpoints = pgTable(
    'webhook_endpoints',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        siteId: uuid('site_id').references(() => sites.id, { onDelete: 'cascade' }),
        channel: webhookChannelEnum('channel').notNull(),
        targetUrlEncrypted: text('target_url_encrypted').notNull(),
        targetHost: text('target_host').notNull(),
        signingSecretHash: text('signing_secret_hash').notNull(),
        signingSecretEncrypted: text('signing_secret_encrypted'),
        active: boolean('active').notNull().default(true),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index('idx_webhook_endpoints_org_site').on(table.orgId, table.siteId),
        index('idx_webhook_endpoints_created_at').on(table.createdAt),
    ]
);

// ─── Append-Only Audit Logs, Sessions & OTP Challenges ───────────────────────

export const auditLogs = pgTable(
    'audit_logs',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        actorId: text('actor_id').notNull(),
        actorKind: actorKindEnum('actor_kind').notNull(),
        action: text('action').notNull(),
        resourceType: text('resource_type').notNull(),
        resourceId: text('resource_id'),
        /** HMAC-SHA256 hash of client IP; raw IP/audio/image/phone PII is never stored. */
        ipHash: text('ip_hash'),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index('idx_audit_logs_org_created').on(table.orgId, table.createdAt),
        index('idx_audit_logs_resource').on(table.resourceType, table.resourceId),
    ]
);

export const sessions = pgTable(
    'sessions',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        /** SHA-256 hash of the opaque cookie/bearer token; raw token is never persisted. */
        tokenHash: text('token_hash').notNull(),
        actorKind: reporterTypeEnum('actor_kind').notNull(),
        actorId: text('actor_id').notNull(),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        siteId: uuid('site_id').references(() => sites.id, { onDelete: 'cascade' }),
        role: memberRoleEnum('role'),
        email: text('email'),
        displayName: text('display_name'),
        contractorOrg: text('contractor_org'),
        expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
        revokedAt: timestamp('revoked_at', { withTimezone: true }),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex('uq_sessions_token_hash').on(table.tokenHash),
        index('idx_sessions_org_actor').on(table.orgId, table.actorKind, table.actorId),
        index('idx_sessions_expires_at').on(table.expiresAt),
    ]
);

export const otpChallenges = pgTable(
    'otp_challenges',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        orgId: uuid('org_id')
            .notNull()
            .references(() => organizations.id, { onDelete: 'cascade' }),
        siteId: uuid('site_id').references(() => sites.id, { onDelete: 'cascade' }),
        purpose: otpPurposeEnum('purpose').notNull(),
        /** HMAC-SHA256 hash of target email or E.164 phone number. */
        targetHash: text('target_hash').notNull(),
        /** SHA-256 hash of the generated OTP code or magic-link token. */
        codeHash: text('code_hash').notNull(),
        attempts: integer('attempts').notNull().default(0),
        expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
        consumedAt: timestamp('consumed_at', { withTimezone: true }),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index('idx_otp_challenges_lookup').on(table.orgId, table.purpose, table.targetHash),
        index('idx_otp_challenges_expires_at').on(table.expiresAt),
    ]
);
