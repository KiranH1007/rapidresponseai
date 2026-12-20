/**
 * Shared Bay Kiosk Devices Router (`/api/kiosks`)
 *
 * Manages optional 1–2 wall-mounted shared tablets for no-phone hazardous zones
 * ONLY (never per-worker tablets). Plaintext device tokens are returned once on
 * provisioning; only SHA-256 hashes are stored, and revoking kills sessions immediately.
 */

import express, { type Response, type Router } from 'express';
import { z } from 'zod';
import {
    createAuthGuards,
    generateSecureToken,
    hashOpaqueToken,
    isWithinTenantScope,
    MANAGEMENT_ROLES,
    recordAuditLog,
    SUPERVISOR_ROLES,
    type AuthenticatedRequest,
} from '../auth/index.js';
import { toPublicKiosk, type EnterpriseRepository } from '../db/repository.js';
import { validateRequest } from '../schemas/validation.js';

const createKioskSchema = z.object({
    siteId: z.string().uuid(),
    label: z.string().trim().min(2).max(80),
});

export interface KiosksRouterOptions {
    repo: EnterpriseRepository;
    piiHashSecret: string;
    cookieName?: string;
}

/**
 * Creates the `/api/kiosks` Express router.
 *
 * Args:
 *     options (KiosksRouterOptions): Persistence repository and PII pepper.
 *
 * Returns:
 *     Router: Configured Express router.
 */
export function createKiosksRouter(options: KiosksRouterOptions): Router {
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
            const devices = await repo.listKiosks(actor.orgId, effectiveSiteId);
            res.json({ kiosks: devices.map(toPublicKiosk) });
        } catch (error) {
            next(error);
        }
    });

    router.post(
        '/',
        requireAuth,
        requireRole(MANAGEMENT_ROLES),
        validateRequest(createKioskSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const body = req.body as z.infer<typeof createKioskSchema>;

                if (!isWithinTenantScope(actor, actor.orgId, body.siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }

                const site = await repo.getSiteById(actor.orgId, body.siteId);
                if (!site) {
                    res.status(404).json({ error: 'Site not found in this organization' });
                    return;
                }

                // Store only SHA-256 hash; return plaintext once during bay tablet setup.
                const deviceToken = `rrk_${generateSecureToken(32)}`;
                const created = await repo.createKiosk({
                    orgId: actor.orgId,
                    siteId: site.id,
                    label: body.label,
                    deviceTokenHash: hashOpaqueToken(deviceToken),
                });

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'kiosk.create',
                    resourceType: 'kiosk_device',
                    resourceId: created.id,
                    piiSecret: piiHashSecret,
                });

                res.status(201).json({
                    kiosk: toPublicKiosk(created),
                    deviceToken,
                });
            } catch (error) {
                next(error);
            }
        }
    );

    router.post(
        '/:kioskId/revoke',
        requireAuth,
        requireRole(MANAGEMENT_ROLES),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const kioskId = String(req.params.kioskId);
                const existing = await repo.getKioskById(actor.orgId, kioskId);
                if (!existing) {
                    res.status(404).json({ error: 'Kiosk device not found' });
                    return;
                }

                if (!isWithinTenantScope(actor, actor.orgId, existing.siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }

                const revoked = await repo.revokeKiosk(actor.orgId, kioskId);
                const revokedSessions = await repo.revokeSessionsForActor(
                    actor.orgId,
                    'kiosk',
                    kioskId
                );

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'kiosk.revoke',
                    resourceType: 'kiosk_device',
                    resourceId: kioskId,
                    piiSecret: piiHashSecret,
                });

                res.json({
                    kiosk: revoked ? toPublicKiosk(revoked) : null,
                    revokedSessions,
                });
            } catch (error) {
                next(error);
            }
        }
    );

    return router;
}
