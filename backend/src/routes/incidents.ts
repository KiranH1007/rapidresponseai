/**
 * Persistent Multi-Tenant Incidents Router (`/api/incidents`)
 *
 * Replaces seeded mock queues with tenant-isolated persistence. Any valid
 * authenticated actor (`user`, `kiosk`, `shift_qr`, `otp_worker`) may submit an
 * incident strictly under its own `orgId` and `siteId`; reading and lifecycle
 * transitions (`open` -> `dispatched` -> `resolved`) require console RBAC roles.
 */

import express, { type Response, type Router } from 'express';
import { z } from 'zod';
import {
    createAuthGuards,
    isWithinTenantScope,
    recordAuditLog,
    SUPERVISOR_ROLES,
    VIEWER_ROLES,
    type AuthenticatedRequest,
} from '../auth/index.js';
import type { EnterpriseRepository } from '../db/repository.js';
import {
    CONFIDENCE_ENUM,
    HAZARD_CATEGORY_ENUM,
    REPORT_MODE_ENUM,
    SEVERITY_ENUM,
    validateRequest,
} from '../schemas/validation.js';
import type { IncidentStatus } from '../types/enterprise.js';
import type { SeverityLevel } from '../types/triage.js';
import {
    applyDeterministicEscalation,
    applyReportModePolicy,
} from '../services/triageRules.js';

const INCIDENT_STATUS_ENUM = z.enum(['open', 'dispatched', 'resolved']);

const ALLOWED_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
    open: ['dispatched', 'resolved'],
    dispatched: ['resolved'],
    resolved: [],
};

const createIncidentSchema = z.object({
    siteId: z.string().uuid().optional(),
    reportMode: REPORT_MODE_ENUM.optional().default('emergency'),
    severity: SEVERITY_ENUM,
    hazardCategory: HAZARD_CATEGORY_ENUM,
    confidence: CONFIDENCE_ENUM.optional().default('medium'),
    sopId: z.string().uuid().nullable().optional(),
    sopCode: z.string().trim().max(64).nullable().optional(),
    summary: z.string().trim().min(3).max(2000),
    actions: z.array(z.string().trim().min(1).max(500)).min(1).max(20),
    doNotDo: z.array(z.string().trim().min(1).max(500)).max(20).optional().default([]),
    latencyMs: z.number().int().min(0).max(600_000).nullable().optional(),
    costUsd: z.number().min(0).max(100).nullable().optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    isFallback: z.boolean().optional().default(false),
});

const updateStatusSchema = z.object({
    status: INCIDENT_STATUS_ENUM,
});

export interface IncidentsRouterOptions {
    repo: EnterpriseRepository;
    piiHashSecret: string;
    cookieName?: string;
}

/**
 * Creates the `/api/incidents` Express router.
 *
 * Args:
 *     options (IncidentsRouterOptions): Persistence repository and PII HMAC secret.
 *
 * Returns:
 *     Router: Configured Express router.
 */
export function createIncidentsRouter(options: IncidentsRouterOptions): Router {
    const router = express.Router();
    const { repo, piiHashSecret } = options;
    const { requireAuth, requireRole } = createAuthGuards({
        repo,
        cookieName: options.cookieName,
    });

    router.get('/', requireAuth, requireRole(VIEWER_ROLES), async (req: AuthenticatedRequest, res: Response, next) => {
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

            const statusParsed = INCIDENT_STATUS_ENUM.safeParse(req.query.status);
            const severityParsed = SEVERITY_ENUM.safeParse(req.query.severity);
            const rawLimit = Number(req.query.limit ?? 50);
            const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;

            const incidents = await repo.listIncidents({
                orgId: actor.orgId,
                siteId: actor.siteId ?? requestedSiteId,
                status: statusParsed.success ? statusParsed.data : undefined,
                severity: severityParsed.success ? (severityParsed.data as SeverityLevel) : undefined,
                limit,
            });

            res.json({ incidents });
        } catch (error) {
            next(error);
        }
    });

    router.post(
        '/',
        requireAuth,
        validateRequest(createIncidentSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const body = req.body as z.infer<typeof createIncidentSchema>;

                // Derive orgId and reporterType strictly from the verified session actor.
                const effectiveSiteId = actor.siteId ?? body.siteId ?? null;
                if (!effectiveSiteId) {
                    res.status(400).json({ error: 'siteId is required for org-wide accounts' });
                    return;
                }

                if (actor.siteId !== null && body.siteId && body.siteId !== actor.siteId) {
                    res.status(403).json({ error: 'Cross-site incident submission denied' });
                    return;
                }

                const site = await repo.getSiteById(actor.orgId, effectiveSiteId);
                if (!site) {
                    res.status(404).json({ error: 'Site not found in this organization' });
                    return;
                }

                // Never trust client-supplied severity, SOP, or costUsd: re-run deterministic safety policy server-side.
                const isConsoleStaff = actor.kind === 'user' && actor.role !== null;
                const modeAdjusted = applyReportModePolicy({
                    reportMode: body.reportMode,
                    analysisPart: {
                        severity: isConsoleStaff ? body.severity : 'Moderate',
                        summary: body.summary,
                        actionList: body.actions,
                        doNotDo: body.doNotDo,
                        resourceType: 'Ambulance',
                        confidence: body.confidence,
                        hazardCategory: body.hazardCategory,
                    },
                });
                const enforced = applyDeterministicEscalation({
                    description: body.summary,
                    analysisPart: modeAdjusted,
                });

                const created = await repo.createIncident({
                    orgId: actor.orgId,
                    siteId: site.id,
                    reporterType: actor.kind,
                    reporterLabel: actor.displayName ?? actor.email ?? actor.kind,
                    reportMode: body.reportMode,
                    severity: enforced.severity,
                    hazardCategory: enforced.hazardCategory ?? body.hazardCategory,
                    confidence: enforced.confidence ?? body.confidence,
                    sopId: isConsoleStaff ? (body.sopId ?? null) : null,
                    sopCode: isConsoleStaff ? (body.sopCode ?? null) : null,
                    summary: enforced.summary,
                    actions: enforced.actionList,
                    doNotDo: enforced.doNotDo,
                    latencyMs: isConsoleStaff ? (body.latencyMs ?? null) : null,
                    costUsd: isConsoleStaff ? (body.costUsd ?? null) : null,
                    lat: body.lat ?? null,
                    lng: body.lng ?? null,
                    isFallback: body.isFallback,
                });

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'incident.create',
                    resourceType: 'incident',
                    resourceId: created.id,
                    piiSecret: piiHashSecret,
                });

                res.status(201).json({ incident: created });
            } catch (error) {
                next(error);
            }
        }
    );

    router.get(
        '/:incidentId',
        requireAuth,
        requireRole(VIEWER_ROLES),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const incident = await repo.getIncidentById(actor.orgId, String(req.params.incidentId));
                if (!incident) {
                    // Return 404 for both missing and cross-org IDs to avoid leaking existence.
                    res.status(404).json({ error: 'Incident not found' });
                    return;
                }
                if (!isWithinTenantScope(actor, incident.orgId, incident.siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }
                res.json({ incident });
            } catch (error) {
                next(error);
            }
        }
    );

    router.patch(
        '/:incidentId/status',
        requireAuth,
        requireRole(SUPERVISOR_ROLES),
        validateRequest(updateStatusSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const incidentId = String(req.params.incidentId);
                const { status: nextStatus } = req.body as z.infer<typeof updateStatusSchema>;

                const existing = await repo.getIncidentById(actor.orgId, incidentId);
                if (!existing) {
                    res.status(404).json({ error: 'Incident not found' });
                    return;
                }
                if (!isWithinTenantScope(actor, existing.orgId, existing.siteId)) {
                    res.status(403).json({ error: 'Cross-site access denied' });
                    return;
                }

                const allowed = ALLOWED_TRANSITIONS[existing.status];
                if (!allowed.includes(nextStatus)) {
                    res.status(409).json({
                        error: `Invalid incident transition from '${existing.status}' to '${nextStatus}'`,
                    });
                    return;
                }

                const updated = await repo.updateIncidentStatus(actor.orgId, incidentId, nextStatus);

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: `incident.status_${nextStatus}`,
                    resourceType: 'incident',
                    resourceId: incidentId,
                    piiSecret: piiHashSecret,
                });

                res.json({ incident: updated });
            } catch (error) {
                next(error);
            }
        }
    );

    return router;
}
