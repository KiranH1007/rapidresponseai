/**
 * RBAC & Multi-Tenant Isolation Guards
 *
 * Express middleware factories enforcing authentication (`401`), role-based
 * access control (`403`), and strict `org_id` + `site_id` scoping before any
 * route handler reads tenant data or calls downstream AI services.
 */

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { EnterpriseRepository } from '../db/repository.js';
import type { AuthenticatedActor, MemberRole } from '../types/enterprise.js';
import { hashPii } from './password.js';
import {
    extractSessionToken,
    KIOSK_TOKEN_HEADER,
    resolveActorFromKioskToken,
    resolveActorFromToken,
    SESSION_COOKIE_NAME,
} from './sessions.js';

export interface AuthenticatedRequest extends Request {
    actor?: AuthenticatedActor;
    correlationId?: string;
}

export const ADMIN_ROLES: readonly MemberRole[] = ['org_admin'];
export const MANAGEMENT_ROLES: readonly MemberRole[] = ['org_admin', 'ehs_officer'];
export const SUPERVISOR_ROLES: readonly MemberRole[] = [
    'org_admin',
    'ehs_officer',
    'shift_supervisor',
];
export const VIEWER_ROLES: readonly MemberRole[] = [
    'org_admin',
    'ehs_officer',
    'shift_supervisor',
    'viewer',
];

export interface TenantTarget {
    orgId?: string;
    siteId?: string | null;
}

export interface AuthMiddlewareOptions {
    repo: EnterpriseRepository;
    cookieName?: string;
    kioskHeaderName?: string;
}

/**
 * Resolves the active `AuthenticatedActor` from HTTP-only cookie, Bearer header,
 * or shared bay kiosk token header.
 */
async function resolveRequestActor(
    req: Request,
    repo: EnterpriseRepository,
    cookieName: string,
    kioskHeaderName: string
): Promise<AuthenticatedActor | null> {
    const rawToken = extractSessionToken(req, cookieName);
    if (rawToken) {
        const sessionActor = await resolveActorFromToken(repo, rawToken);
        if (sessionActor) return sessionActor;
    }

    const kioskHeader = req.headers[kioskHeaderName.toLowerCase()];
    if (typeof kioskHeader === 'string' && kioskHeader.trim().length > 0) {
        return resolveActorFromKioskToken(repo, kioskHeader.trim());
    }

    return null;
}

/**
 * Builds composable auth, RBAC, and tenant-scope guards bound to a repository.
 *
 * Args:
 *     options (AuthMiddlewareOptions): Repository and optional cookie/header overrides.
 *
 * Returns:
 *     Object containing `attachActor`, `requireAuth`, `requireRole`, and `requireTenantScope`.
 */
export function createAuthGuards(options: AuthMiddlewareOptions) {
    const cookieName = options.cookieName ?? SESSION_COOKIE_NAME;
    const kioskHeaderName = options.kioskHeaderName ?? KIOSK_TOKEN_HEADER;

    const attachActor: RequestHandler = async (
        req: AuthenticatedRequest,
        _res: Response,
        next: NextFunction
    ): Promise<void> => {
        try {
            const actor = await resolveRequestActor(req, options.repo, cookieName, kioskHeaderName);
            if (actor) req.actor = actor;
            next();
        } catch (error) {
            next(error);
        }
    };

    const requireAuth: RequestHandler = async (
        req: AuthenticatedRequest,
        res: Response,
        next: NextFunction
    ): Promise<void> => {
        try {
            const actor =
                req.actor ??
                (await resolveRequestActor(req, options.repo, cookieName, kioskHeaderName));
            if (!actor) {
                res.status(401).json({ error: 'Authentication required' });
                return;
            }
            req.actor = actor;
            next();
        } catch (error) {
            next(error);
        }
    };

    const requireRole = (allowedRoles: readonly MemberRole[]): RequestHandler => {
        return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
            if (!req.actor) {
                res.status(401).json({ error: 'Authentication required' });
                return;
            }
            if (req.actor.kind !== 'user' || !req.actor.role || !allowedRoles.includes(req.actor.role)) {
                res.status(403).json({ error: 'Insufficient permissions for this action' });
                return;
            }
            next();
        };
    };

    const requireTenantScope = (resolveTarget: (req: AuthenticatedRequest) => TenantTarget): RequestHandler => {
        return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
            if (!req.actor) {
                res.status(401).json({ error: 'Authentication required' });
                return;
            }
            const target = resolveTarget(req);
            if (target.orgId && target.orgId !== req.actor.orgId) {
                res.status(403).json({ error: 'Cross-organization access denied' });
                return;
            }
            if (req.actor.siteId !== null && target.siteId && target.siteId !== req.actor.siteId) {
                res.status(403).json({ error: 'Cross-site access denied' });
                return;
            }
            next();
        };
    };

    return {
        attachActor,
        requireAuth,
        requireRole,
        requireTenantScope,
    };
}

/**
 * Helper to validate whether an authenticated actor may access a `(orgId, siteId)` pair.
 *
 * Args:
 *     actor (AuthenticatedActor): Verified request actor.
 *     orgId (string): Target organization ID.
 *     siteId (string | null | undefined): Optional target site ID.
 *
 * Returns:
 *     boolean: `true` if allowed within actor's tenant scope.
 */
export function isWithinTenantScope(
    actor: AuthenticatedActor,
    orgId: string,
    siteId?: string | null
): boolean {
    if (actor.orgId !== orgId) return false;
    if (actor.siteId !== null && siteId && actor.siteId !== siteId) return false;
    return true;
}

/**
 * Appends an audit log record containing zero raw IP, audio, image, or phone PII.
 *
 * Args:
 *     params.repo (EnterpriseRepository): Persistence repository.
 *     params.req (AuthenticatedRequest): Incoming Express request (for hashed IP only).
 *     params.orgId (string): Owning organization UUID.
 *     params.actorId (string): Actor identifier.
 *     params.actorKind (AuthenticatedActor['kind'] | 'system'): Actor kind.
 *     params.action (string): Action verb (e.g., `allowlist.revoke`).
 *     params.resourceType (string): Entity type (e.g., `worker_allowlist`).
 *     params.resourceId (string | null | undefined): Entity UUID.
 *     params.piiSecret (string): HMAC pepper for hashing `req.ip`.
 */
export async function recordAuditLog(params: {
    repo: EnterpriseRepository;
    req: AuthenticatedRequest;
    orgId: string;
    actorId: string;
    actorKind: AuthenticatedActor['kind'] | 'system';
    action: string;
    resourceType: string;
    resourceId?: string | null;
    piiSecret: string;
}): Promise<void> {
    const rawIp = params.req.ip || params.req.socket?.remoteAddress || '';
    const ipHash = rawIp ? hashPii(rawIp, params.piiSecret) : null;
    await params.repo.appendAuditLog({
        orgId: params.orgId,
        actorId: params.actorId,
        actorKind: params.actorKind,
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId ?? null,
        ipHash,
    });
}
