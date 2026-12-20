/**
 * Tenant-Scoped Outbound Webhook Management Router
 *
 * Strictly restricted to `org_admin` and `ehs_officer` roles. Validates inputs
 * with Zod, enforces SSRF protections inside `WebhookService`, and never returns
 * raw target URLs or signing secrets in HTTP responses.
 */

import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { validateRequest } from '../schemas/validation.js';
import {
    createWebhookEndpointSchema,
    updateWebhookEndpointSchema,
    WebhookServiceError,
    type WebhookService,
} from '../services/webhookService.js';
import type { AuthenticatedActor, MemberRole } from '../types/enterprise.js';
import type { AppLogger } from '../types/triage.js';
import type { ResolveActorFn } from './sops.js';

interface RequestWithActor extends Request {
    actor?: AuthenticatedActor | null;
}

export interface WebhooksRouterOptions {
    webhookService: WebhookService;
    resolveActor?: ResolveActorFn;
    logger?: AppLogger;
}

const WEBHOOK_ADMIN_ROLES = new Set<MemberRole>(['org_admin', 'ehs_officer']);

function defaultResolveActor(req: Request): AuthenticatedActor | null {
    return (req as RequestWithActor).actor ?? null;
}

function getSingleParam(value: string | string[] | undefined): string {
    return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function handleWebhookError(err: unknown, res: Response, logger?: AppLogger): void {
    if (err instanceof WebhookServiceError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
    }
    logger?.error(
        { action: 'webhook_route_error', error: err instanceof Error ? err.message : 'Unknown error' },
        'Unexpected webhook route failure'
    );
    res.status(500).json({ error: 'Internal server error' });
}

/**
 * Builds the Express router for `/api/webhooks`.
 *
 * Args:
 *     options (WebhooksRouterOptions): Injected `webhookService`, optional `resolveActor`, and optional `logger`.
 *
 * Returns:
 *     Router: Configured Express router.
 */
export function createWebhooksRouter(options: WebhooksRouterOptions): Router {
    const { webhookService, resolveActor = defaultResolveActor, logger } = options;
    const router = express.Router();

    const requireWebhookAdmin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const actor = await resolveActor(req);
            if (!actor || !actor.orgId) {
                res.status(401).json({ error: 'Authentication required' });
                return;
            }
            if (!actor.role || !WEBHOOK_ADMIN_ROLES.has(actor.role)) {
                res.status(403).json({ error: 'Admin or EHS officer permissions required for webhooks' });
                return;
            }
            (req as RequestWithActor).actor = actor;
            next();
        } catch (err) {
            handleWebhookError(err, res, logger);
        }
    };

    const getActor = (req: Request): AuthenticatedActor => {
        return (req as RequestWithActor).actor as AuthenticatedActor;
    };

    // GET /api/webhooks — list redacted webhook endpoints (targetHost only)
    router.get('/', requireWebhookAdmin, async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const rawSiteId = typeof req.query.siteId === 'string' ? req.query.siteId.trim() : undefined;
            if (actor.siteId !== null && rawSiteId && rawSiteId !== actor.siteId) {
                res.status(403).json({ error: 'Cannot view webhooks for another site' });
                return;
            }

            const endpoints = await webhookService.listEndpoints({
                orgId: actor.orgId,
                siteId: actor.siteId !== null ? actor.siteId : rawSiteId,
            });
            const webhooks =
                actor.siteId !== null
                    ? endpoints.filter((endpoint) => endpoint.siteId === actor.siteId)
                    : endpoints;
            res.status(200).json({ webhooks });
        } catch (err) {
            handleWebhookError(err, res, logger);
        }
    });

    // GET /api/webhooks/:id — fetch single redacted endpoint projection
    router.get('/:id', requireWebhookAdmin, async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const webhook = await webhookService.getEndpoint({
                orgId: actor.orgId,
                id: getSingleParam(req.params.id),
            });
            if (actor.siteId !== null && webhook.siteId !== actor.siteId) {
                res.status(403).json({ error: 'Cannot view webhook outside your assigned site' });
                return;
            }
            res.status(200).json({ webhook });
        } catch (err) {
            handleWebhookError(err, res, logger);
        }
    });

    // POST /api/webhooks — register endpoint (never returns raw target URL or signing secret)
    router.post(
        '/',
        requireWebhookAdmin,
        validateRequest(createWebhookEndpointSchema),
        async (req: Request, res: Response) => {
            try {
                const actor = getActor(req);
                const requestedSiteId = req.body.siteId ?? null;
                if (actor.siteId !== null && requestedSiteId !== actor.siteId) {
                    res.status(403).json({ error: 'Site-scoped officers may only register webhooks for their assigned site' });
                    return;
                }

                const webhook = await webhookService.createEndpoint({
                    orgId: actor.orgId,
                    input: {
                        ...req.body,
                        siteId: actor.siteId !== null ? actor.siteId : requestedSiteId,
                    },
                });
                res.status(201).json({ webhook });
            } catch (err) {
                handleWebhookError(err, res, logger);
            }
        }
    );

    // PATCH /api/webhooks/:id — update endpoint settings or rotate secret
    router.patch(
        '/:id',
        requireWebhookAdmin,
        validateRequest(updateWebhookEndpointSchema),
        async (req: Request, res: Response) => {
            try {
                const actor = getActor(req);
                const id = getSingleParam(req.params.id);
                const existing = await webhookService.getEndpoint({ orgId: actor.orgId, id });
                if (actor.siteId !== null && existing.siteId !== actor.siteId) {
                    res.status(403).json({ error: 'Site-scoped officers cannot modify webhooks outside their site' });
                    return;
                }
                if (actor.siteId !== null && req.body.siteId !== undefined && req.body.siteId !== actor.siteId) {
                    res.status(403).json({ error: 'Site-scoped officers cannot reassign webhooks to another site' });
                    return;
                }

                const webhook = await webhookService.updateEndpoint({
                    orgId: actor.orgId,
                    id,
                    input: req.body,
                });
                res.status(200).json({ webhook });
            } catch (err) {
                handleWebhookError(err, res, logger);
            }
        }
    );

    // DELETE /api/webhooks/:id — remove endpoint scoped to orgId
    router.delete('/:id', requireWebhookAdmin, async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const id = getSingleParam(req.params.id);
            const existing = await webhookService.getEndpoint({ orgId: actor.orgId, id });
            if (actor.siteId !== null && existing.siteId !== actor.siteId) {
                res.status(403).json({ error: 'Site-scoped officers cannot delete webhooks outside their site' });
                return;
            }

            await webhookService.deleteEndpoint({ orgId: actor.orgId, id });
            res.status(204).send();
        } catch (err) {
            handleWebhookError(err, res, logger);
        }
    });

    // POST /api/webhooks/:id/test — send signed synthetic webhook.test event
    router.post('/:id/test', requireWebhookAdmin, async (req: Request, res: Response) => {
        try {
            const actor = getActor(req);
            const id = getSingleParam(req.params.id);
            const existing = await webhookService.getEndpoint({ orgId: actor.orgId, id });
            if (actor.siteId !== null && existing.siteId !== actor.siteId) {
                res.status(403).json({ error: 'Site-scoped officers cannot test webhooks outside their site' });
                return;
            }

            const result = await webhookService.sendTestEvent({
                orgId: actor.orgId,
                endpointId: id,
                siteId: actor.siteId ?? undefined,
            });
            res.status(200).json({ result });
        } catch (err) {
            handleWebhookError(err, res, logger);
        }
    });

    return router;
}
