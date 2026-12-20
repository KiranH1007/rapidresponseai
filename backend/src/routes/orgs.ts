/**
 * Organizations & Audit Log Router (`/api/orgs`)
 *
 * Strictly enforces `org_id` tenant scoping and RBAC on every endpoint.
 */

import express, { type Response, type Router } from 'express';
import { z } from 'zod';
import {
    ADMIN_ROLES,
    createAuthGuards,
    MANAGEMENT_ROLES,
    recordAuditLog,
    VIEWER_ROLES,
    type AuthenticatedRequest,
} from '../auth/index.js';
import type { EnterpriseRepository } from '../db/repository.js';
import { validateRequest } from '../schemas/validation.js';

const updateOrgSchema = z
    .object({
        name: z.string().trim().min(2).max(120).optional(),
        industry: z.string().trim().min(2).max(80).optional(),
        planTier: z.enum(['trial', 'site', 'enterprise']).optional(),
        retentionDays: z.number().int().min(7).max(3650).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
        message: 'At least one organization field must be provided',
    });

export interface OrgsRouterOptions {
    repo: EnterpriseRepository;
    piiHashSecret: string;
    cookieName?: string;
}

/**
 * Creates the `/api/orgs` Express router.
 *
 * Args:
 *     options (OrgsRouterOptions): Repository and PII hash secret.
 *
 * Returns:
 *     Router: Configured Express router.
 */
export function createOrgsRouter(options: OrgsRouterOptions): Router {
    const router = express.Router();
    const { repo, piiHashSecret } = options;
    const { requireAuth, requireRole, requireTenantScope } = createAuthGuards({
        repo,
        cookieName: options.cookieName,
    });

    router.get('/', requireAuth, requireRole(VIEWER_ROLES), async (req: AuthenticatedRequest, res: Response, next) => {
        try {
            const org = await repo.getOrgById(req.actor!.orgId);
            res.json({ organizations: org ? [org] : [] });
        } catch (error) {
            next(error);
        }
    });

    router.get(
        '/:orgId',
        requireAuth,
        requireRole(VIEWER_ROLES),
        requireTenantScope((req) => ({ orgId: String(req.params.orgId) })),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const org = await repo.getOrgById(String(req.params.orgId));
                if (!org) {
                    res.status(404).json({ error: 'Organization not found' });
                    return;
                }
                res.json({ organization: org });
            } catch (error) {
                next(error);
            }
        }
    );

    router.patch(
        '/:orgId',
        requireAuth,
        requireRole(ADMIN_ROLES),
        requireTenantScope((req) => ({ orgId: String(req.params.orgId) })),
        validateRequest(updateOrgSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const orgId = String(req.params.orgId);
                const updated = await repo.updateOrg(orgId, req.body as z.infer<typeof updateOrgSchema>);
                if (!updated) {
                    res.status(404).json({ error: 'Organization not found' });
                    return;
                }

                await recordAuditLog({
                    repo,
                    req,
                    orgId,
                    actorId: req.actor!.actorId,
                    actorKind: req.actor!.kind,
                    action: 'org.update',
                    resourceType: 'organization',
                    resourceId: orgId,
                    piiSecret: piiHashSecret,
                });

                res.json({ organization: updated });
            } catch (error) {
                next(error);
            }
        }
    );

    router.get(
        '/:orgId/audit-logs',
        requireAuth,
        requireRole(MANAGEMENT_ROLES),
        requireTenantScope((req) => ({ orgId: String(req.params.orgId) })),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const rawLimit = Number(req.query.limit ?? 100);
                const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 100;
                const logs = await repo.listAuditLogs(String(req.params.orgId), limit);
                res.json({ auditLogs: logs });
            } catch (error) {
                next(error);
            }
        }
    );

    return router;
}
