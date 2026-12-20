/**
 * Tenant-Scoped SOP Management Router
 *
 * Exposes CRUD, hazard resolution, approval, and bounded JSON/Markdown bulk
 * import endpoints with strict Zod validation, `orgId` tenant isolation, and
 * RBAC enforcement (`org_admin` / `ehs_officer` for mutations, console members read-only).
 */

import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { HAZARD_CATEGORY_ENUM, validateRequest } from '../schemas/validation.js';
import {
    bulkSopImportSchema,
    createSopSchema,
    SopServiceError,
    updateSopSchema,
    type SopService,
} from '../services/sopService.js';
import type { AuthenticatedActor, MemberRole } from '../types/enterprise.js';
import type { AppLogger, HazardCategory } from '../types/triage.js';

export type ResolveActorFn = (req: Request) => AuthenticatedActor | null | Promise<AuthenticatedActor | null>;

interface RequestWithActor extends Request {
    actor?: AuthenticatedActor | null;
}

export interface SopsRouterOptions {
    sopService: SopService;
    resolveActor?: ResolveActorFn;
    logger?: AppLogger;
}

const READ_ROLES = new Set<MemberRole>(['org_admin', 'ehs_officer', 'shift_supervisor', 'viewer']);
const WRITE_ROLES = new Set<MemberRole>(['org_admin', 'ehs_officer']);

function defaultResolveActor(req: Request): AuthenticatedActor | null {
    return (req as RequestWithActor).actor ?? null;
}

function getSingleParam(value: string | string[] | undefined): string {
    return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function handleSopError(err: unknown, res: Response, logger?: AppLogger): void {
    if (err instanceof SopServiceError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
    }
    logger?.error(
        { action: 'sop_route_error', error: err instanceof Error ? err.message : 'Unknown error' },
        'Unexpected SOP route failure'
    );
    res.status(500).json({ error: 'Internal server error' });
}

/**
 * Builds the Express router for `/api/sops`.
 *
 * Args:
 *     options (SopsRouterOptions): Injected `sopService`, optional `resolveActor`, and optional `logger`.
 *
 * Returns:
 *     Router: Configured Express router.
 */
export function createSopsRouter(options: SopsRouterOptions): Router {
    const { sopService, resolveActor = defaultResolveActor, logger } = options;
    const router = express.Router();

    const requireActor = (allowedRoles: Set<MemberRole>) => {
        return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
            try {
                const actor = await resolveActor(req);
                if (!actor || !actor.orgId) {
                    res.status(401).json({ error: 'Authentication required' });
                    return;
                }
                if (!actor.role || !allowedRoles.has(actor.role)) {
                    res.status(403).json({ error: 'Insufficient permissions for SOP operation' });
                    return;
                }
                (req as RequestWithActor).actor = actor;
                next();
            } catch (err) {
                handleSopError(err, res, logger);
            }
        };
    };

    const getActor = (req: Request): AuthenticatedActor => {
        return (req as RequestWithActor).actor as AuthenticatedActor;
    };

    // GET /api/sops — list SOPs visible to the authenticated tenant/site actor
    router.get('/', requireActor(READ_ROLES), async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const rawSiteId = typeof req.query.siteId === 'string' ? req.query.siteId.trim() : undefined;
            const rawHazard = typeof req.query.hazardCategory === 'string' ? req.query.hazardCategory.trim() : undefined;

            let hazardCategory: HazardCategory | undefined;
            if (rawHazard) {
                const parsedHazard = HAZARD_CATEGORY_ENUM.safeParse(rawHazard);
                if (!parsedHazard.success) {
                    res.status(400).json({ error: 'Invalid hazardCategory query parameter' });
                    return;
                }
                hazardCategory = parsedHazard.data;
            }

            if (actor.siteId !== null && rawSiteId && rawSiteId !== actor.siteId) {
                res.status(403).json({ error: 'Cannot access SOPs for another site' });
                return;
            }

            const effectiveSiteId = actor.siteId !== null ? actor.siteId : rawSiteId;
            const sops = await sopService.listSops({
                orgId: actor.orgId,
                siteId: effectiveSiteId,
                hazardCategory,
                includeOrgWideWhenSiteScoped: true,
            });
            res.status(200).json({ sops });
        } catch (err) {
            handleSopError(err, res, logger);
        }
    });

    // GET /api/sops/resolve — resolve highest-precedence SOP for hazardCategory + siteId
    router.get('/resolve', requireActor(READ_ROLES), async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const parsedHazard = HAZARD_CATEGORY_ENUM.safeParse(req.query.hazardCategory);
            if (!parsedHazard.success) {
                res.status(400).json({ error: 'Valid hazardCategory query parameter is required' });
                return;
            }
            const rawSiteId = typeof req.query.siteId === 'string' ? req.query.siteId.trim() : undefined;
            if (actor.siteId !== null && rawSiteId && rawSiteId !== actor.siteId) {
                res.status(403).json({ error: 'Cannot resolve SOPs for another site' });
                return;
            }

            const sop = await sopService.resolveForHazard({
                orgId: actor.orgId,
                siteId: actor.siteId !== null ? actor.siteId : (rawSiteId ?? null),
                hazardCategory: parsedHazard.data,
            });
            res.status(200).json({ sop });
        } catch (err) {
            handleSopError(err, res, logger);
        }
    });

    // GET /api/sops/:id — fetch single SOP scoped to orgId
    router.get('/:id', requireActor(READ_ROLES), async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const sop = await sopService.getSop({ orgId: actor.orgId, id: getSingleParam(req.params.id) });
            if (actor.siteId !== null && sop.siteId !== null && sop.siteId !== actor.siteId) {
                res.status(403).json({ error: 'Cannot access SOP for another site' });
                return;
            }
            res.status(200).json({ sop });
        } catch (err) {
            handleSopError(err, res, logger);
        }
    });

    // POST /api/sops — create SOP (org_admin / ehs_officer only)
    router.post('/', requireActor(WRITE_ROLES), validateRequest(createSopSchema), async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const requestedSiteId = req.body.siteId ?? null;
            if (actor.siteId !== null && requestedSiteId !== actor.siteId) {
                res.status(403).json({ error: 'Site-scoped officers may only create SOPs for their assigned site' });
                return;
            }

            const sop = await sopService.createSop({
                orgId: actor.orgId,
                input: {
                    ...req.body,
                    siteId: actor.siteId !== null ? actor.siteId : requestedSiteId,
                },
                actorId: actor.actorId,
            });
            res.status(201).json({ sop });
        } catch (err) {
            handleSopError(err, res, logger);
        }
    });

    // POST /api/sops/import — bounded bulk JSON/Markdown SOP import
    router.post(
        '/import',
        requireActor(WRITE_ROLES),
        validateRequest(bulkSopImportSchema),
        async (req: Request, res: Response) => {
            try {
                const actor = getActor(req);
                const requestedSiteId = req.body.siteId ?? null;
                if (actor.siteId !== null && requestedSiteId !== null && requestedSiteId !== actor.siteId) {
                    res.status(403).json({ error: 'Site-scoped officers cannot import SOPs for another site' });
                    return;
                }

                const result = await sopService.bulkImport({
                    orgId: actor.orgId,
                    input: req.body,
                    enforcedSiteId: actor.siteId !== null ? actor.siteId : undefined,
                });
                res.status(200).json(result);
            } catch (err) {
                handleSopError(err, res, logger);
            }
        }
    );

    // PATCH /api/sops/:id — update SOP (auto-increments version)
    router.patch(
        '/:id',
        requireActor(WRITE_ROLES),
        validateRequest(updateSopSchema),
        async (req: Request, res: Response) => {
            try {
                const actor = getActor(req);
                const id = getSingleParam(req.params.id);
                const existing = await sopService.getSop({ orgId: actor.orgId, id });
                if (actor.siteId !== null && existing.siteId !== actor.siteId) {
                    res.status(403).json({ error: 'Site-scoped officers cannot modify SOPs outside their site' });
                    return;
                }
                if (actor.siteId !== null && req.body.siteId !== undefined && req.body.siteId !== actor.siteId) {
                    res.status(403).json({ error: 'Site-scoped officers cannot reassign SOPs to another site' });
                    return;
                }

                const sop = await sopService.updateSop({
                    orgId: actor.orgId,
                    id,
                    input: req.body,
                });
                res.status(200).json({ sop });
            } catch (err) {
                handleSopError(err, res, logger);
            }
        }
    );

    // POST /api/sops/:id/approve — record officer/admin approval
    router.post('/:id/approve', requireActor(WRITE_ROLES), async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const id = getSingleParam(req.params.id);
            const existing = await sopService.getSop({ orgId: actor.orgId, id });
            if (actor.siteId !== null && existing.siteId !== actor.siteId) {
                res.status(403).json({ error: 'Site-scoped officers cannot approve SOPs outside their site' });
                return;
            }

            const sop = await sopService.approveSop({
                orgId: actor.orgId,
                id,
                approvedBy: actor.actorId,
            });
            res.status(200).json({ sop });
        } catch (err) {
            handleSopError(err, res, logger);
        }
    });

    // DELETE /api/sops/:id — delete SOP scoped to orgId
    router.delete('/:id', requireActor(WRITE_ROLES), async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const id = getSingleParam(req.params.id);
            const existing = await sopService.getSop({ orgId: actor.orgId, id });
            if (actor.siteId !== null && existing.siteId !== actor.siteId) {
                res.status(403).json({ error: 'Site-scoped officers cannot delete SOPs outside their site' });
                return;
            }

            await sopService.deleteSop({ orgId: actor.orgId, id });
            res.status(204).send();
        } catch (err) {
            handleSopError(err, res, logger);
        }
    });

    return router;
}
