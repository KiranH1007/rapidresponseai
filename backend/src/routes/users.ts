/**
 * Organization Members & RBAC Management Router (`/api/users`)
 *
 * Allows `org_admin` and `ehs_officer` to inspect organization members, and
 * restricts invitations, role updates, and status changes to `org_admin`.
 */

import express, { type Response, type Router } from 'express';
import { z } from 'zod';
import {
    ADMIN_ROLES,
    createAuthGuards,
    createConsoleEmailProvider,
    hashSecret,
    MANAGEMENT_ROLES,
    recordAuditLog,
    type AuthenticatedRequest,
} from '../auth/index.js';
import { toPublicUser, type EnterpriseRepository } from '../db/repository.js';
import { validateRequest } from '../schemas/validation.js';
import type { EmailProviderPort } from '../types/enterprise.js';

const roleSchema = z.enum(['org_admin', 'ehs_officer', 'shift_supervisor', 'viewer']);

const inviteUserSchema = z.object({
    email: z.string().trim().email().max(254),
    displayName: z.string().trim().min(1).max(100).optional(),
    role: roleSchema,
    siteId: z.string().uuid().nullable().optional(),
    temporaryPassword: z.string().min(10).max(128).optional(),
});

const updateRoleSchema = z.object({
    role: roleSchema.optional(),
    siteId: z.string().uuid().nullable().optional(),
});

const updateStatusSchema = z.object({
    status: z.enum(['active', 'disabled']),
});

export interface UsersRouterOptions {
    repo: EnterpriseRepository;
    piiHashSecret: string;
    emailProvider?: EmailProviderPort;
    cookieName?: string;
}

/**
 * Creates the `/api/users` Express router.
 *
 * Args:
 *     options (UsersRouterOptions): Persistence repository, PII pepper, and email port.
 *
 * Returns:
 *     Router: Configured Express router.
 */
export function createUsersRouter(options: UsersRouterOptions): Router {
    const router = express.Router();
    const { repo, piiHashSecret } = options;
    const emailProvider = options.emailProvider ?? createConsoleEmailProvider();
    const { requireAuth, requireRole } = createAuthGuards({
        repo,
        cookieName: options.cookieName,
    });

    router.get('/', requireAuth, requireRole(MANAGEMENT_ROLES), async (req: AuthenticatedRequest, res: Response, next) => {
        try {
            const members = await repo.listOrgMembers(req.actor!.orgId);
            res.json({ members });
        } catch (error) {
            next(error);
        }
    });

    router.post(
        '/invite',
        requireAuth,
        requireRole(ADMIN_ROLES),
        validateRequest(inviteUserSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const body = req.body as z.infer<typeof inviteUserSchema>;

                if (body.siteId) {
                    const site = await repo.getSiteById(actor.orgId, body.siteId);
                    if (!site) {
                        res.status(404).json({ error: 'Site not found in this organization' });
                        return;
                    }
                }

                let user = await repo.getUserByEmail(body.email);
                if (!user) {
                    user = await repo.createUser({
                        email: body.email,
                        displayName: body.displayName ?? null,
                        passwordHash: body.temporaryPassword
                            ? await hashSecret(body.temporaryPassword)
                            : null,
                        status: body.temporaryPassword ? 'active' : 'invited',
                    });
                }

                const existingMembership = await repo.getMembership(user.id, actor.orgId);
                if (existingMembership) {
                    res.status(409).json({ error: 'User is already a member of this organization' });
                    return;
                }

                const membership = await repo.createMembership({
                    userId: user.id,
                    orgId: actor.orgId,
                    siteId: body.siteId ?? null,
                    role: body.role,
                });

                await emailProvider.sendEmail({
                    to: user.email,
                    subject: 'You have been invited to Rapid Response AI',
                    text: `You were invited as ${body.role}. Sign in via magic link or your configured SSO provider.`,
                    purpose: 'invite',
                });

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'user.invite',
                    resourceType: 'membership',
                    resourceId: membership.id,
                    piiSecret: piiHashSecret,
                });

                res.status(201).json({
                    user: toPublicUser(user),
                    membership,
                });
            } catch (error) {
                next(error);
            }
        }
    );

    router.patch(
        '/:userId/role',
        requireAuth,
        requireRole(ADMIN_ROLES),
        validateRequest(updateRoleSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const targetUserId = String(req.params.userId);
                const body = req.body as z.infer<typeof updateRoleSchema>;

                if (body.siteId) {
                    const site = await repo.getSiteById(actor.orgId, body.siteId);
                    if (!site) {
                        res.status(404).json({ error: 'Site not found in this organization' });
                        return;
                    }
                }

                const updated = await repo.updateMembership(actor.orgId, targetUserId, body);
                if (!updated) {
                    res.status(404).json({ error: 'Member not found in this organization' });
                    return;
                }

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: 'user.role_update',
                    resourceType: 'membership',
                    resourceId: updated.id,
                    piiSecret: piiHashSecret,
                });

                res.json({ membership: updated });
            } catch (error) {
                next(error);
            }
        }
    );

    router.patch(
        '/:userId/status',
        requireAuth,
        requireRole(ADMIN_ROLES),
        validateRequest(updateStatusSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const actor = req.actor!;
                const targetUserId = String(req.params.userId);
                const { status } = req.body as z.infer<typeof updateStatusSchema>;

                // Verify target user belongs to actor's org before mutating status.
                const membership = await repo.getMembership(targetUserId, actor.orgId);
                if (!membership) {
                    res.status(404).json({ error: 'Member not found in this organization' });
                    return;
                }

                const updated = await repo.updateUserStatus(targetUserId, status);
                if (!updated) {
                    res.status(404).json({ error: 'User not found' });
                    return;
                }

                if (status === 'disabled') {
                    await repo.revokeSessionsForActor(actor.orgId, 'user', targetUserId);
                }

                await recordAuditLog({
                    repo,
                    req,
                    orgId: actor.orgId,
                    actorId: actor.actorId,
                    actorKind: actor.kind,
                    action: status === 'disabled' ? 'user.disable' : 'user.enable',
                    resourceType: 'user',
                    resourceId: targetUserId,
                    piiSecret: piiHashSecret,
                });

                res.json({ user: toPublicUser(updated) });
            } catch (error) {
                next(error);
            }
        }
    );

    return router;
}
