/**
 * Drizzle ORM Implementation of `SopStore`
 *
 * Persists tenant- and site-scoped Standard Operating Procedures inside
 * PostgreSQL (`sops` table) with strict `org_id` isolation on every query.
 */

import { and, asc, eq, isNull, or } from 'drizzle-orm';
import type { SopStore } from '../services/sopService.js';
import type { SopRecord } from '../types/enterprise.js';
import type { HazardCategory } from '../types/triage.js';
import type { EnterpriseDatabase } from './client.js';
import { sops } from './schema.js';

function toSopRecord(row: typeof sops.$inferSelect): SopRecord {
    return {
        id: row.id,
        orgId: row.orgId,
        siteId: row.siteId ?? null,
        hazardCategory: row.hazardCategory as HazardCategory,
        code: row.code,
        title: row.title,
        directive: row.directive,
        version: row.version,
        approvedBy: row.approvedBy ?? null,
        approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}

/**
 * Builds a PostgreSQL/Drizzle-backed `SopStore`.
 *
 * Args:
 *     db (EnterpriseDatabase): Initialized Drizzle database client.
 *
 * Returns:
 *     SopStore: Tenant-isolated persistent SOP store.
 */
export function createDrizzleSopStore(db: EnterpriseDatabase): SopStore {
    return {
        async list({ orgId, siteId, hazardCategory, includeOrgWideWhenSiteScoped = true }) {
            const conditions = [eq(sops.orgId, orgId)];
            if (hazardCategory) {
                conditions.push(eq(sops.hazardCategory, hazardCategory));
            }
            if (siteId !== undefined) {
                if (siteId === null) {
                    conditions.push(isNull(sops.siteId));
                } else if (includeOrgWideWhenSiteScoped) {
                    const siteMatch = or(eq(sops.siteId, siteId), isNull(sops.siteId));
                    if (siteMatch) conditions.push(siteMatch);
                } else {
                    conditions.push(eq(sops.siteId, siteId));
                }
            }
            const rows = await db
                .select()
                .from(sops)
                .where(and(...conditions))
                .orderBy(asc(sops.code));
            return rows.map(toSopRecord);
        },

        async findById({ orgId, id }) {
            const [row] = await db
                .select()
                .from(sops)
                .where(and(eq(sops.orgId, orgId), eq(sops.id, id)))
                .limit(1);
            return row ? toSopRecord(row) : null;
        },

        async findByCode({ orgId, siteId, code }) {
            const siteCondition = siteId === null ? isNull(sops.siteId) : eq(sops.siteId, siteId);
            const [row] = await db
                .select()
                .from(sops)
                .where(and(eq(sops.orgId, orgId), siteCondition, eq(sops.code, code.trim().toUpperCase())))
                .limit(1);
            return row ? toSopRecord(row) : null;
        },

        async create(record) {
            const [row] = await db
                .insert(sops)
                .values({
                    id: record.id,
                    orgId: record.orgId,
                    siteId: record.siteId,
                    hazardCategory: record.hazardCategory,
                    code: record.code.trim().toUpperCase(),
                    title: record.title,
                    directive: record.directive,
                    version: record.version,
                    approvedBy: record.approvedBy,
                    approvedAt: record.approvedAt ? new Date(record.approvedAt) : null,
                    createdAt: new Date(record.createdAt),
                })
                .returning();
            return toSopRecord(row);
        },

        async update({ orgId, id, patch }) {
            const updateValues: Partial<typeof sops.$inferInsert> = {};
            if (patch.siteId !== undefined) updateValues.siteId = patch.siteId;
            if (patch.hazardCategory !== undefined) updateValues.hazardCategory = patch.hazardCategory;
            if (patch.code !== undefined) updateValues.code = patch.code.trim().toUpperCase();
            if (patch.title !== undefined) updateValues.title = patch.title;
            if (patch.directive !== undefined) updateValues.directive = patch.directive;
            if (patch.version !== undefined) updateValues.version = patch.version;
            if (patch.approvedBy !== undefined) updateValues.approvedBy = patch.approvedBy;
            if (patch.approvedAt !== undefined) {
                updateValues.approvedAt = patch.approvedAt ? new Date(patch.approvedAt) : null;
            }
            const [row] = await db
                .update(sops)
                .set(updateValues)
                .where(and(eq(sops.orgId, orgId), eq(sops.id, id)))
                .returning();
            return row ? toSopRecord(row) : null;
        },

        async delete({ orgId, id }) {
            const deleted = await db
                .delete(sops)
                .where(and(eq(sops.orgId, orgId), eq(sops.id, id)))
                .returning({ id: sops.id });
            return deleted.length > 0;
        },

        async resolveForHazard({ orgId, siteId, hazardCategory }) {
            const candidates = await this.list({
                orgId,
                siteId: siteId ?? undefined,
                hazardCategory,
                includeOrgWideWhenSiteScoped: true,
            });
            if (candidates.length === 0) return null;
            // Prefer site-specific SOPs over org-wide defaults, then highest version, then newest timestamp.
            candidates.sort((a, b) => {
                const aSiteMatch = siteId && a.siteId === siteId ? 1 : 0;
                const bSiteMatch = siteId && b.siteId === siteId ? 1 : 0;
                if (aSiteMatch !== bSiteMatch) return bSiteMatch - aSiteMatch;
                if (a.version !== b.version) return b.version - a.version;
                return (b.approvedAt ?? b.createdAt).localeCompare(a.approvedAt ?? a.createdAt);
            });
            return candidates[0] ?? null;
        },
    };
}
