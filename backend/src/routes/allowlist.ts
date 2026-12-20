/**
 * Pre-Approved BYOD Worker Allowlist Router (`/api/allowlist`)
 *
 * Manages pre-approved contractor/worker phone numbers for OTP login without
 * requiring per-worker hardware. Phone numbers are hashed (HMAC-SHA256) and
 * masked immediately; revoking an entry kills active 30-day OTP sessions instantaneously.
 */

import express, { type Response, type Router } from 'express';
import { z } from 'zod';
import {
    createAuthGuards,
    hashPii,
    isWithinTenantScope,
    MANAGEMENT_ROLES,
    maskPhone,
    normalizePhone,
    recordAuditLog,
    SUPERVISOR_ROLES,
    type AuthenticatedRequest,
} from '../auth/index.js';
import { toPublicAllowlist, type EnterpriseRepository } from '../db/repository.js';
import { validateRequest } from '../schemas/validation.js';

const createAllowlistSchema = z.object({
    siteId: z.string().uuid(),
    phone: z.string().trim().min(7).max(24),
    displayName: z.string().trim().min(2).max(100),
    contractorOrg: z.string().trim().min(1).max(120).nullable().optional(),
});

export interface AllowlistRouterOptions {
    repo: EnterpriseRepository;
    piiHashSecret: string;
    cookieName?: string;
}

function isUniqueViolation(error: unknown): boolean {
    return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

/**
 * Creates the `/api/allowlist` Express router.
 *
 * Args:
 *     options (AllowlistRouterOptions): Persistence repository and PII HMAC secret.
 *
 * Returns:
 *     Router: Configured Express router.
 */
export function createAllowlistRouter(options: AllowlistRouterOptions): Router {
    const router = express.Router();
    const { repo, piiHashSecret } = options;
    const { requireAuth, requireRole } = createAuthGuards({
        repo,
        cookieName: options.cookieName,
    });

    router.get('/', requireAuth, requireRole(SUPERVISOR_ROLES), async (req: AuthenticatedRequest, res: Response, next) => {
        try {
            const actor = req.actor!;
            const requestedSiteId =
                typeof req.query.siteId === 'string' && req.query.siteId.trim()
                    ? req.query.siteId.trim()
                    : null;

            if (requestedSiteId && !isWithinTenantScope(actor, actor.orgId, requestedSiteId)) {
                res.status(403).json({ error: 'Cross-site access denied' });
                return;
            }

            const effectiveSiteId = actor.siteId ?? requestedSiteId;
            const entries = await repo.listAllowlist(actor.orgId, effectiveSiteId);
            res.json({ entries: entries.map(toPublicAllowlist) });
        } catch (error) {
            next(error);
        }
    });

    router.post(
        '/',
        requireAuth,
        requireRole(SUPERVISOR_ROLES),
        validateRequest(createAllowlistSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const body = req.body as z.infer<typeof createAllowlistSchema>;

                if (!isWithinTenantScope(actor, actor.orgId, body.siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }

                const site = await repo.getSiteById(actor.orgId, body.siteId);
                if (!site) {
                    res.status(404).json({ error: 'Site not found in this organization' });
                    return;
                }

                const normalized = normalizePhone(body.phone);
                if (normalized.replace(/\D/g, '').length < 7) {
                    res.status(400).json({ error: 'Phone number must contain at least 7 digits' });
                    return;
                }

                const phoneHash = hashPii(normalized, piiHashSecret);
                const created = await repo.createAllowlistEntry({
                    orgId: actor.orgId,
                    siteId: site.id,
                    phoneHash,
                    phoneMasked: maskPhone(normalized),
                    displayName: body.displayName,
                    contractorOrg: body.contractorOrg ?? null,
                });

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'allowlist.add',
                    resourceType: 'worker_allowlist',
                    resourceId: created.id,
                    piiSecret: piiHashSecret,
                });

                res.status(201).json({ entry: toPublicAllowlist(created) });
            } catch (error) {
                if (isUniqueViolation(error)) {
                    res.status(409).json({
                        error: 'This phone number is already on the allowlist for this site',
                    });
                    return;
                }
                next(error);
            }
        }
    );

    router.post(
        '/:entryId/revoke',
        requireAuth,
        requireRole(SUPERVISOR_ROLES),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const entryId = String(req.params.entryId);
                const existing = await repo.getAllowlistEntryById(actor.orgId, entryId);
                if (!existing) {
                    res.status(404).json({ error: 'Allowlist entry not found' });
                    return;
                }

                if (!isWithinTenantScope(actor, actor.orgId, existing.siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }

                const revoked = await repo.revokeAllowlistEntry(actor.orgId, entryId);
                // Immediately terminate any active 30-day worker OTP sessions on contractor exit.
                const revokedSessions = await repo.revokeSessionsForActor(
                    actor.orgId,
                    'otp_worker',
                    entryId
                );

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'allowlist.revoke',
                    resourceType: 'worker_allowlist',
                    resourceId: entryId,
                    piiSecret: piiHashSecret,
                });

                res.json({
                    entry: revoked ? toPublicAllowlist(revoked) : null,
                    revokedSessions,
                });
            } catch (error) {
                next(error);
            }
        }
    );

    router.post(
        '/:entryId/reactivate',
        requireAuth,
        requireRole(MANAGEMENT_ROLES),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const entryId = String(req.params.entryId);
                const existing = await repo.getAllowlistEntryById(actor.orgId, entryId);
                if (!existing) {
                    res.status(404).json({ error: 'Allowlist entry not found' });
                    return;
                }

                if (!isWithinTenantScope(actor, actor.orgId, existing.siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }

                const reactivated = await repo.reactivateAllowlistEntry(actor.orgId, entryId);

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'allowlist.reactivate',
                    resourceType: 'worker_allowlist',
                    resourceId: entryId,
                    piiSecret: piiHashSecret,
                });

                res.json({ entry: reactivated ? toPublicAllowlist(reactivated) : null });
            } catch (error) {
                next(error);
            }
        }
    );

    return router;
}
