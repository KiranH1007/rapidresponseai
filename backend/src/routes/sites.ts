/**
 * Sites & Rotating Shift QR Router (`/api/sites`)
 *
 * Manages geofenced sites, scrypt-hashed 4-digit Shift PINs, signed rotating
 * Shift QR minting, and instant `qr_secret_version` rotation (invalidating all
 * previously issued QR codes and active `shift_qr` sessions for that site).
 */

import express, { type Response, type Router } from 'express';
import { z } from 'zod';
import {
    createAuthGuards,
    hashSecret,
    isWithinTenantScope,
    MANAGEMENT_ROLES,
    MAX_SHIFT_QR_TTL_MINUTES,
    MIN_SHIFT_QR_TTL_MINUTES,
    mintShiftQrToken,
    recordAuditLog,
    SUPERVISOR_ROLES,
    VIEWER_ROLES,
    type AuthenticatedRequest,
} from '../auth/index.js';
import { toPublicSite, type EnterpriseRepository } from '../db/repository.js';
import { validateRequest } from '../schemas/validation.js';

const createSiteSchema = z.object({
    name: z.string().trim().min(2).max(120),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    geofenceRadiusM: z.number().int().min(50).max(50_000).optional().default(500),
    emergencyNumber: z.string().trim().min(2).max(16).optional().default('112'),
    shiftPin: z.string().regex(/^\d{4}$/, 'Shift PIN must be exactly 4 digits'),
});

const updateSiteSchema = z
    .object({
        name: z.string().trim().min(2).max(120).optional(),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
        geofenceRadiusM: z.number().int().min(50).max(50_000).optional(),
        emergencyNumber: z.string().trim().min(2).max(16).optional(),
        shiftPin: z.string().regex(/^\d{4}$/, 'Shift PIN must be exactly 4 digits').optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
        message: 'At least one site field must be provided',
    });

const mintShiftQrSchema = z.object({
    shiftLabel: z.string().trim().min(1).max(60),
    ttlMinutes: z
        .number()
        .int()
        .min(MIN_SHIFT_QR_TTL_MINUTES)
        .max(MAX_SHIFT_QR_TTL_MINUTES)
        .optional(),
    baseUrl: z.string().url().optional(),
});

const rotateShiftQrSchema = z.object({
    newShiftPin: z.string().regex(/^\d{4}$/, 'Shift PIN must be exactly 4 digits').optional(),
});

export interface SitesRouterOptions {
    repo: EnterpriseRepository;
    shiftQrSecret: string;
    piiHashSecret: string;
    cookieName?: string;
    defaultAppBaseUrl?: string;
}

/**
 * Creates the `/api/sites` Express router.
 *
 * Args:
 *     options (SitesRouterOptions): Persistence repository, Shift QR secret, and PII pepper.
 *
 * Returns:
 *     Router: Configured Express router.
 */
export function createSitesRouter(options: SitesRouterOptions): Router {
    const router = express.Router();
    const { repo, shiftQrSecret, piiHashSecret, defaultAppBaseUrl = '' } = options;
    const { requireAuth, requireRole } = createAuthGuards({
        repo,
        cookieName: options.cookieName,
    });

    router.get('/', requireAuth, requireRole(VIEWER_ROLES), async (req: AuthenticatedRequest, res: Response, next) => {
        try {
            const actor = req.actor!;
            const sites = await repo.listSitesByOrg(actor.orgId, actor.siteId);
            res.json({ sites: sites.map(toPublicSite) });
        } catch (error) {
            next(error);
        }
    });

    router.post(
        '/',
        requireAuth,
        requireRole(MANAGEMENT_ROLES),
        validateRequest(createSiteSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                if (actor.siteId !== null) {
                    res.status(403).json({ error: 'Only org-wide administrators can create new sites' });
                    return;
                }
                const body = req.body as z.infer<typeof createSiteSchema>;
                const shiftPinHash = await hashSecret(body.shiftPin);
                const created = await repo.createSite({
                    orgId: actor.orgId,
                    name: body.name,
                    lat: body.lat,
                    lng: body.lng,
                    geofenceRadiusM: body.geofenceRadiusM,
                    emergencyNumber: body.emergencyNumber,
                    shiftPinHash,
                });

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'site.create',
                    resourceType: 'site',
                    resourceId: created.id,
                    piiSecret: piiHashSecret,
                });

                res.status(201).json({ site: toPublicSite(created) });
            } catch (error) {
                next(error);
            }
        }
    );

    router.get(
        '/:siteId',
        requireAuth,
        requireRole(VIEWER_ROLES),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const siteId = String(req.params.siteId);
                if (!isWithinTenantScope(actor, actor.orgId, siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }
                const site = await repo.getSiteById(actor.orgId, siteId);
                if (!site) {
                    res.status(404).json({ error: 'Site not found' });
                    return;
                }
                res.json({ site: toPublicSite(site) });
            } catch (error) {
                next(error);
            }
        }
    );

    router.patch(
        '/:siteId',
        requireAuth,
        requireRole(MANAGEMENT_ROLES),
        validateRequest(updateSiteSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const siteId = String(req.params.siteId);
                if (!isWithinTenantScope(actor, actor.orgId, siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }

                const body = req.body as z.infer<typeof updateSiteSchema>;
                const patch = {
                    name: body.name,
                    lat: body.lat,
                    lng: body.lng,
                    geofenceRadiusM: body.geofenceRadiusM,
                    emergencyNumber: body.emergencyNumber,
                    ...(body.shiftPin ? { shiftPinHash: await hashSecret(body.shiftPin) } : {}),
                };

                const updated = await repo.updateSite(actor.orgId, siteId, patch);
                if (!updated) {
                    res.status(404).json({ error: 'Site not found' });
                    return;
                }

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'site.update',
                    resourceType: 'site',
                    resourceId: siteId,
                    piiSecret: piiHashSecret,
                });

                res.json({ site: toPublicSite(updated) });
            } catch (error) {
                next(error);
            }
        }
    );

    router.post(
        '/:siteId/shift-qr',
        requireAuth,
        requireRole(SUPERVISOR_ROLES),
        validateRequest(mintShiftQrSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const siteId = String(req.params.siteId);
                if (!isWithinTenantScope(actor, actor.orgId, siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }

                const site = await repo.getSiteById(actor.orgId, siteId);
                if (!site) {
                    res.status(404).json({ error: 'Site not found' });
                    return;
                }

                const body = req.body as z.infer<typeof mintShiftQrSchema>;
                const minted = mintShiftQrToken({
                    masterSecret: shiftQrSecret,
                    orgId: site.orgId,
                    siteId: site.id,
                    secretVersion: site.qrSecretVersion,
                    shiftLabel: body.shiftLabel,
                    ttlMinutes: body.ttlMinutes,
                    baseUrl: body.baseUrl ?? defaultAppBaseUrl,
                });

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'site.shift_qr_minted',
                    resourceType: 'site',
                    resourceId: site.id,
                    piiSecret: piiHashSecret,
                });

                res.status(201).json(minted);
            } catch (error) {
                next(error);
            }
        }
    );

    router.post(
        '/:siteId/shift-qr/rotate',
        requireAuth,
        requireRole(SUPERVISOR_ROLES),
        validateRequest(rotateShiftQrSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const siteId = String(req.params.siteId);
                if (!isWithinTenantScope(actor, actor.orgId, siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }

                const body = req.body as z.infer<typeof rotateShiftQrSchema>;
                const newPinHash = body.newShiftPin ? await hashSecret(body.newShiftPin) : undefined;
                const rotated = await repo.rotateSiteQrSecret(actor.orgId, siteId, newPinHash);
                if (!rotated) {
                    res.status(404).json({ error: 'Site not found' });
                    return;
                }

                // Immediately drop active Shift QR sessions minted against the old version.
                const revokedSessions = await repo.revokeShiftQrSessionsForSite(actor.orgId, siteId);

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'site.shift_qr_rotated',
                    resourceType: 'site',
                    resourceId: siteId,
                    piiSecret: piiHashSecret,
                });

                res.json({
                    site: toPublicSite(rotated),
                    revokedSessions,
                });
            } catch (error) {
                next(error);
            }
        }
    );

    return router;
}
