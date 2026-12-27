/**
 * Drizzle ORM Implementation of `WebhookStore`
 *
 * Persists encrypted webhook endpoints in PostgreSQL (`webhook_endpoints` table)
 * with strict `org_id` + optional `site_id` tenant scoping.
 */

import { and, eq, isNull, or } from 'drizzle-orm';
import type { StoredWebhookEndpoint, WebhookStore } from '../services/webhookService.js';
import type { WebhookChannel } from '../types/enterprise.js';
import type { EnterpriseDatabase } from './client.js';
import { webhookEndpoints } from './schema.js';

function toStoredEndpoint(row: typeof webhookEndpoints.$inferSelect): StoredWebhookEndpoint {
    return {
        id: row.id,
        orgId: row.orgId,
        siteId: row.siteId ?? null,
        channel: row.channel as WebhookChannel,
        targetHost: row.targetHost,
        targetUrlEncrypted: row.targetUrlEncrypted,
        signingSecretHash: row.signingSecretHash,
        signingSecretEncrypted: row.signingSecretEncrypted ?? '',
        active: row.active,
        createdAt: row.createdAt.toISOString(),
    };
}

/**
 * Builds a PostgreSQL/Drizzle-backed `WebhookStore`.
 *
 * Args:
 *     db (EnterpriseDatabase): Initialized Drizzle database client.
 *
 * Returns:
 *     WebhookStore: Tenant-isolated persistent webhook endpoint store.
 */
export function createDrizzleWebhookStore(db: EnterpriseDatabase): WebhookStore {
    return {
        async list({ orgId, siteId, activeOnly = false }) {
            const conditions = [eq(webhookEndpoints.orgId, orgId)];
            if (activeOnly) {
                conditions.push(eq(webhookEndpoints.active, true));
            }
            if (siteId !== undefined) {
                if (siteId === null) {
                    conditions.push(isNull(webhookEndpoints.siteId));
                } else {
                    const siteMatch = or(eq(webhookEndpoints.siteId, siteId), isNull(webhookEndpoints.siteId));
                    if (siteMatch) conditions.push(siteMatch);
                }
            }
            const rows = await db
                .select()
                .from(webhookEndpoints)
                .where(and(...conditions));
            return rows.map(toStoredEndpoint);
        },

        async findById({ orgId, id }) {
            const [row] = await db
                .select()
                .from(webhookEndpoints)
                .where(and(eq(webhookEndpoints.orgId, orgId), eq(webhookEndpoints.id, id)))
                .limit(1);
            return row ? toStoredEndpoint(row) : null;
        },

        async create(record) {
            const [row] = await db
                .insert(webhookEndpoints)
                .values({
                    id: record.id,
                    orgId: record.orgId,
                    siteId: record.siteId,
                    channel: record.channel,
                    targetHost: record.targetHost,
                    targetUrlEncrypted: record.targetUrlEncrypted,
                    signingSecretHash: record.signingSecretHash,
                    signingSecretEncrypted: record.signingSecretEncrypted,
                    active: record.active,
                    createdAt: new Date(record.createdAt),
                })
                .returning();
            return toStoredEndpoint(row);
        },

        async update({ orgId, id, patch }) {
            const updateValues: Partial<typeof webhookEndpoints.$inferInsert> = {};
            if (patch.siteId !== undefined) updateValues.siteId = patch.siteId;
            if (patch.channel !== undefined) updateValues.channel = patch.channel;
            if (patch.targetHost !== undefined) updateValues.targetHost = patch.targetHost;
            if (patch.targetUrlEncrypted !== undefined) updateValues.targetUrlEncrypted = patch.targetUrlEncrypted;
            if (patch.signingSecretHash !== undefined) updateValues.signingSecretHash = patch.signingSecretHash;
            if (patch.signingSecretEncrypted !== undefined) {
                updateValues.signingSecretEncrypted = patch.signingSecretEncrypted;
            }
            if (patch.active !== undefined) updateValues.active = patch.active;

            const [row] = await db
                .update(webhookEndpoints)
                .set(updateValues)
                .where(and(eq(webhookEndpoints.orgId, orgId), eq(webhookEndpoints.id, id)))
                .returning();
            return row ? toStoredEndpoint(row) : null;
        },

        async delete({ orgId, id }) {
            const deleted = await db
                .delete(webhookEndpoints)
                .where(and(eq(webhookEndpoints.orgId, orgId), eq(webhookEndpoints.id, id)))
                .returning({ id: webhookEndpoints.id });
            return deleted.length > 0;
        },
    };
}
