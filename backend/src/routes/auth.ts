/**
 * Enterprise Authentication & Frontline Access Router (`/api/auth`)
 *
 * Implements:
 * - Email/Password signup, login, logout, and session hydration (`/me`)
 * - Magic-link email authentication via pluggable `EmailProviderPort`
 * - Pre-approved BYOD worker phone OTP (`worker_allowlist`, 30-day session)
 * - Signed Rotating Shift QR + 4-digit PIN + GPS geofence verification (8-hour session)
 * - Shared wall-mounted bay tablet kiosk activation
 * - Pluggable OIDC/SAML SSO redirect/callback hooks
 */

import express, { type Response, type Router } from 'express';
import { z } from 'zod';
import {
    ADMIN_SESSION_TTL_MS,
    clearSessionCookie,
    constantTimeEqualHex,
    createAuthGuards,
    createConsoleEmailProvider,
    createConsoleOtpProvider,
    extractSessionToken,
    generateNumericOtp,
    generateSecureToken,
    hashOpaqueToken,
    hashPii,
    hashSecret,
    issueSession,
    KIOSK_SESSION_TTL_MS,
    maskPhone,
    normalizePhone,
    peekShiftQrPayload,
    recordAuditLog,
    setSessionCookie,
    SHIFT_QR_SESSION_TTL_MS,
    verifySecret,
    verifyShiftQrToken,
    WORKER_OTP_SESSION_TTL_MS,
    type AuthenticatedRequest,
    type CookieSecurityOptions,
} from '../auth/index.js';
import {
    toPublicSite,
    toPublicUser,
    type EnterpriseRepository,
} from '../db/repository.js';
import { validateRequest } from '../schemas/validation.js';
import type {
    AuthSessionResponse,
    EmailProviderPort,
    OrganizationRecord,
    OtpProviderPort,
    SsoProviderPort,
} from '../types/enterprise.js';

const OTP_TTL_SECONDS = 300; // 5 minutes
const MAGIC_LINK_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_OTP_ATTEMPTS = 5;
const PIN_LOCKOUT_THRESHOLD = 10;
const PIN_LOCKOUT_MS = 5 * 60 * 1000; // 5-minute per-site cooldown after 10 wrong PINs
const MAX_LOCKOUT_TRACKED_SITES = 10_000;
const SSO_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_SSO_STATES = 1_000;

const signupSchema = z.object({
    orgName: z.string().trim().min(2).max(120),
    industry: z.string().trim().min(2).max(80).optional().default('manufacturing'),
    email: z.string().trim().email().max(254),
    password: z.string().min(10, 'Password must be at least 10 characters').max(128),
    displayName: z.string().trim().min(1).max(100).optional(),
    site: z
        .object({
            name: z.string().trim().min(2).max(120),
            lat: z.number().min(-90).max(90),
            lng: z.number().min(-180).max(180),
            geofenceRadiusM: z.number().int().min(50).max(50_000).optional().default(500),
            emergencyNumber: z.string().trim().min(2).max(16).optional().default('112'),
            shiftPin: z.string().regex(/^\d{4}$/, 'Shift PIN must be exactly 4 digits'),
        })
        .optional(),
});

const loginSchema = z.object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(128),
});

const magicLinkRequestSchema = z.object({
    orgId: z.string().uuid(),
    email: z.string().trim().email().max(254),
    appBaseUrl: z.string().url().optional(),
});

const magicLinkVerifySchema = z.object({
    orgId: z.string().uuid(),
    email: z.string().trim().email().max(254),
    token: z.string().trim().min(16).max(256),
});

const otpRequestSchema = z.object({
    orgId: z.string().uuid(),
    siteId: z.string().uuid(),
    phone: z.string().trim().min(7).max(24),
});

const otpVerifySchema = z.object({
    orgId: z.string().uuid(),
    siteId: z.string().uuid(),
    phone: z.string().trim().min(7).max(24),
    code: z.string().regex(/^\d{6}$/, 'OTP code must be 6 digits'),
});

const shiftQrVerifySchema = z.object({
    token: z.string().trim().min(20).max(4096),
    pin: z.string().regex(/^\d{4}$/, 'Shift PIN must be exactly 4 digits'),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
});

const kioskActivateSchema = z.object({
    deviceToken: z.string().trim().min(16).max(256),
});

const ssoCallbackSchema = z.object({
    code: z.string().trim().min(1).optional(),
    samlResponse: z.string().trim().min(1).optional(),
    state: z.string().trim().min(1),
    orgId: z.string().uuid(),
});

export interface AuthRouterOptions {
    repo: EnterpriseRepository;
    shiftQrSecret: string;
    piiHashSecret: string;
    otpProvider?: OtpProviderPort;
    emailProvider?: EmailProviderPort;
    ssoProvider?: SsoProviderPort;
    cookieOptions?: CookieSecurityOptions;
    enforceGeofence?: boolean;
    /** When true, outside-geofence / missing-GPS Shift QR scans warn & flag instead of returning 403. */
    softGeofence?: boolean;
}

/**
 * Helper checking PostgreSQL unique-constraint violation (`23505`).
 */
function isUniqueViolation(error: unknown): boolean {
    return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

/**
 * Creates the `/api/auth` Express router.
 *
 * Args:
 *     options (AuthRouterOptions): Persistence repository, signing secrets, and pluggable ports.
 *
 * Returns:
 *     Router: Configured Express router.
 */
export function createAuthRouter(options: AuthRouterOptions): Router {
    const router = express.Router();
    const {
        repo,
        shiftQrSecret,
        piiHashSecret,
        cookieOptions,
        enforceGeofence = true,
        softGeofence = false,
    } = options;
    const otpProvider = options.otpProvider ?? createConsoleOtpProvider();
    const emailProvider = options.emailProvider ?? createConsoleEmailProvider();
    const { requireAuth } = createAuthGuards({
        repo,
        cookieName: cookieOptions?.cookieName,
    });

    // Bounded in-memory per-site failed-PIN tracker to block distributed 4-digit PIN brute force.
    const failedPinAttempts = new Map<string, { count: number; lockedUntil: number }>();
    // Bounded single-use SSO CSRF state cache linking /sso/:orgId/start to /sso/callback.
    const pendingSsoStates = new Map<string, { orgId: string; expiresAt: number }>();

    const pruneExpiredMap = <V>(map: Map<string, V>, maxEntries: number, isExpired: (v: V) => boolean): void => {
        for (const [key, val] of map) {
            if (isExpired(val)) map.delete(key);
        }
        while (map.size >= maxEntries) {
            const oldestKey = map.keys().next().value;
            if (!oldestKey) break;
            map.delete(oldestKey);
        }
    };

    // ─── POST /signup — Create Org + Admin User (+ Optional Initial Site) ───
    router.post('/signup', validateRequest(signupSchema), async (req: AuthenticatedRequest, res: Response, next) => {
        try {
            const body = req.body as z.infer<typeof signupSchema>;
            const existing = await repo.getUserByEmail(body.email);
            if (existing) {
                res.status(409).json({ error: 'An account with this email already exists' });
                return;
            }

            const org = await repo.createOrg({
                name: body.orgName,
                industry: body.industry,
                planTier: 'trial',
            });

            let activeSite = null;
            if (body.site) {
                const pinHash = await hashSecret(body.site.shiftPin);
                const createdSite = await repo.createSite({
                    orgId: org.id,
                    name: body.site.name,
                    lat: body.site.lat,
                    lng: body.site.lng,
                    geofenceRadiusM: body.site.geofenceRadiusM,
                    emergencyNumber: body.site.emergencyNumber,
                    shiftPinHash: pinHash,
                });
                activeSite = toPublicSite(createdSite);
            }

            const passwordHash = await hashSecret(body.password);
            const user = await repo.createUser({
                email: body.email,
                passwordHash,
                displayName: body.displayName ?? null,
                status: 'active',
            });

            const membership = await repo.createMembership({
                userId: user.id,
                orgId: org.id,
                siteId: null,
                role: 'org_admin',
            });

            const issued = await issueSession(repo, {
                actorKind: 'user',
                actorId: user.id,
                orgId: org.id,
                siteId: null,
                role: 'org_admin',
                email: user.email,
                displayName: user.displayName,
                ttlMs: ADMIN_SESSION_TTL_MS,
            });

            setSessionCookie(res, issued.rawToken, ADMIN_SESSION_TTL_MS, cookieOptions);

            await recordAuditLog({
                repo,
                req,
                orgId: org.id,
                actorId: user.id,
                actorKind: 'user',
                action: 'auth.signup',
                resourceType: 'organization',
                resourceId: org.id,
                piiSecret: piiHashSecret,
            });

            const payload: AuthSessionResponse = {
                actor: issued.actor,
                user: toPublicUser(user),
                organizations: [org],
                memberships: [membership],
                activeSite,
            };
            res.status(201).json(payload);
        } catch (error) {
            if (isUniqueViolation(error)) {
                res.status(409).json({ error: 'An account with this email already exists' });
                return;
            }
            next(error);
        }
    });

    // ─── POST /login — Email + Password Login ────────────────────────────────
    router.post('/login', validateRequest(loginSchema), async (req: AuthenticatedRequest, res: Response, next) => {
        try {
            const { email, password } = req.body as z.infer<typeof loginSchema>;
            const user = await repo.getUserByEmail(email);
            if (!user || user.status === 'disabled' || !user.passwordHash) {
                res.status(401).json({ error: 'Invalid email or password' });
                return;
            }

            const valid = await verifySecret(password, user.passwordHash);
            if (!valid) {
                res.status(401).json({ error: 'Invalid email or password' });
                return;
            }

            const memberships = await repo.listMembershipsByUser(user.id);
            const primary = memberships[0];
            if (!primary) {
                res.status(403).json({ error: 'Account has no active organization membership' });
                return;
            }

            const orgs: OrganizationRecord[] = [];
            for (const m of memberships) {
                const org = await repo.getOrgById(m.orgId);
                if (org) orgs.push(org);
            }

            const issued = await issueSession(repo, {
                actorKind: 'user',
                actorId: user.id,
                orgId: primary.orgId,
                siteId: primary.siteId,
                role: primary.role,
                email: user.email,
                displayName: user.displayName,
                ttlMs: ADMIN_SESSION_TTL_MS,
            });

            setSessionCookie(res, issued.rawToken, ADMIN_SESSION_TTL_MS, cookieOptions);

            await recordAuditLog({
                repo,
                req,
                orgId: primary.orgId,
                actorId: user.id,
                actorKind: 'user',
                action: 'auth.login',
                resourceType: 'session',
                resourceId: issued.session.id,
                piiSecret: piiHashSecret,
            });

            const activeSite = primary.siteId
                ? await repo.getSiteById(primary.orgId, primary.siteId)
                : null;

            const payload: AuthSessionResponse = {
                actor: issued.actor,
                user: toPublicUser(user),
                organizations: orgs,
                memberships,
                activeSite: activeSite ? toPublicSite(activeSite) : null,
            };
            res.json(payload);
        } catch (error) {
            next(error);
        }
    });

    // ─── POST /logout — Revoke Session & Clear Cookie ────────────────────────
    router.post('/logout', async (req: AuthenticatedRequest, res: Response, next) => {
        try {
            const rawToken = extractSessionToken(req, cookieOptions?.cookieName);
            if (rawToken) {
                const existing = await repo.getSessionByTokenHash(hashOpaqueToken(rawToken));
                if (existing) {
                    await repo.revokeSessionById(existing.id);
                    await recordAuditLog({
                        repo,
                        req,
                        orgId: existing.orgId,
                        actorId: existing.actorId,
                        actorKind: existing.actorKind,
                        action: 'auth.logout',
                        resourceType: 'session',
                        resourceId: existing.id,
                        piiSecret: piiHashSecret,
                    });
                }
            }
            clearSessionCookie(res, cookieOptions);
            res.json({ loggedOut: true });
        } catch (error) {
            next(error);
        }
    });

    // ─── GET /me — Hydrate Current Authenticated Session ─────────────────────
    router.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
        try {
            const actor = req.actor!;
            const response: AuthSessionResponse = { actor };

            if (actor.kind === 'user') {
                const user = await repo.getUserById(actor.actorId);
                if (user) response.user = toPublicUser(user);
                const memberships = await repo.listMembershipsByUser(actor.actorId);
                response.memberships = memberships;
                const orgs: OrganizationRecord[] = [];
                for (const m of memberships) {
                    const org = await repo.getOrgById(m.orgId);
                    if (org) orgs.push(org);
                }
                response.organizations = orgs;
            } else {
                const org = await repo.getOrgById(actor.orgId);
                if (org) response.organizations = [org];
            }

            if (actor.siteId) {
                const site = await repo.getSiteById(actor.orgId, actor.siteId);
                response.activeSite = site ? toPublicSite(site) : null;
            }

            res.json(response);
        } catch (error) {
            next(error);
        }
    });

    // ─── POST /magic-link/request — Email Magic-Link Request ─────────────────
    router.post(
        '/magic-link/request',
        validateRequest(magicLinkRequestSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const { orgId, email, appBaseUrl } = req.body as z.infer<typeof magicLinkRequestSchema>;
                const user = await repo.getUserByEmail(email);
                const membership = user ? await repo.getMembership(user.id, orgId) : null;

                if (user && membership && user.status !== 'disabled') {
                    const rawToken = generateSecureToken(32);
                    const targetHash = hashPii(user.email.toLowerCase(), piiHashSecret);
                    await repo.createOtpChallenge({
                        orgId,
                        siteId: membership.siteId,
                        purpose: 'magic_link',
                        targetHash,
                        codeHash: hashOpaqueToken(rawToken),
                        expiresAt: new Date(Date.now() + MAGIC_LINK_TTL_MS),
                    });

                    const base = (appBaseUrl ?? '').replace(/\/+$/, '');
                    const actionUrl = `${base}/login?magicToken=${encodeURIComponent(rawToken)}&orgId=${encodeURIComponent(orgId)}`;
                    await emailProvider.sendEmail({
                        to: user.email,
                        subject: 'Your Rapid Response AI sign-in link',
                        text: `Sign in using this one-time link (expires in 15 minutes): ${actionUrl}`,
                        purpose: 'magic_link',
                        actionUrl,
                    });
                }

                // Always return identical 202 response to prevent email enumeration.
                res.status(202).json({
                    message: 'If an eligible account exists, a sign-in link has been sent.',
                });
            } catch (error) {
                next(error);
            }
        }
    );

    // ─── POST /magic-link/verify — Consume Email Magic-Link Token ────────────
    router.post(
        '/magic-link/verify',
        validateRequest(magicLinkVerifySchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const { orgId, email, token } = req.body as z.infer<typeof magicLinkVerifySchema>;
                const user = await repo.getUserByEmail(email);
                const membership = user ? await repo.getMembership(user.id, orgId) : null;
                if (!user || !membership || user.status === 'disabled') {
                    res.status(401).json({ error: 'Invalid or expired sign-in link' });
                    return;
                }

                const targetHash = hashPii(user.email.toLowerCase(), piiHashSecret);
                const challenge = await repo.getLatestActiveOtpChallenge(
                    orgId,
                    'magic_link',
                    targetHash
                );
                if (!challenge || new Date(challenge.expiresAt).getTime() <= Date.now()) {
                    res.status(401).json({ error: 'Invalid or expired sign-in link' });
                    return;
                }

                const matches = constantTimeEqualHex(hashOpaqueToken(token), challenge.codeHash);
                if (!matches) {
                    await repo.incrementOtpAttempts(challenge.id);
                    res.status(401).json({ error: 'Invalid or expired sign-in link' });
                    return;
                }

                await repo.consumeOtpChallenge(challenge.id);
                if (user.status === 'invited') {
                    await repo.updateUserStatus(user.id, 'active');
                }

                const issued = await issueSession(repo, {
                    actorKind: 'user',
                    actorId: user.id,
                    orgId,
                    siteId: membership.siteId,
                    role: membership.role,
                    email: user.email,
                    displayName: user.displayName,
                    ttlMs: ADMIN_SESSION_TTL_MS,
                });

                setSessionCookie(res, issued.rawToken, ADMIN_SESSION_TTL_MS, cookieOptions);
                res.json({
                    actor: issued.actor,
                    user: toPublicUser(user),
                    memberships: [membership],
                } satisfies AuthSessionResponse);
            } catch (error) {
                next(error);
            }
        }
    );

    // ─── POST /otp/request — Pre-Approved BYOD Worker Phone OTP ──────────────
    router.post(
        '/otp/request',
        validateRequest(otpRequestSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const { orgId, siteId, phone } = req.body as z.infer<typeof otpRequestSchema>;
                const normalized = normalizePhone(phone);
                const phoneHash = hashPii(normalized, piiHashSecret);

                const entry = await repo.getAllowlistByPhoneHash(orgId, siteId, phoneHash);
                if (!entry || !entry.active || entry.revokedAt) {
                    res.status(403).json({
                        error: 'Phone number is not pre-approved for this site.',
                    });
                    return;
                }

                const code = generateNumericOtp(6);
                await repo.createOtpChallenge({
                    orgId,
                    siteId,
                    purpose: 'worker_login',
                    targetHash: phoneHash,
                    codeHash: hashOpaqueToken(code),
                    expiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000),
                });

                await otpProvider.sendOtp({
                    phone: normalized,
                    code,
                    purpose: 'worker_login',
                    expiresInSeconds: OTP_TTL_SECONDS,
                    orgId,
                    siteId,
                });

                await recordAuditLog({
                    repo,
                    req,
                    orgId,
                    actorId: entry.id,
                    actorKind: 'otp_worker',
                    action: 'auth.otp_requested',
                    resourceType: 'worker_allowlist',
                    resourceId: entry.id,
                    piiSecret: piiHashSecret,
                });

                res.status(202).json({
                    sent: true,
                    phoneMasked: maskPhone(normalized),
                    expiresInSeconds: OTP_TTL_SECONDS,
                });
            } catch (error) {
                next(error);
            }
        }
    );

    // ─── POST /otp/verify — Verify Worker OTP & Issue 30-Day Session ─────────
    router.post(
        '/otp/verify',
        validateRequest(otpVerifySchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const { orgId, siteId, phone, code } = req.body as z.infer<typeof otpVerifySchema>;
                const normalized = normalizePhone(phone);
                const phoneHash = hashPii(normalized, piiHashSecret);

                const entry = await repo.getAllowlistByPhoneHash(orgId, siteId, phoneHash);
                if (!entry || !entry.active || entry.revokedAt) {
                    res.status(403).json({
                        error: 'Phone number is not pre-approved or has been revoked.',
                    });
                    return;
                }

                const challenge = await repo.getLatestActiveOtpChallenge(
                    orgId,
                    'worker_login',
                    phoneHash
                );
                if (!challenge || challenge.siteId !== siteId) {
                    res.status(401).json({ error: 'Invalid or expired verification code' });
                    return;
                }

                if (new Date(challenge.expiresAt).getTime() <= Date.now()) {
                    res.status(401).json({ error: 'Verification code has expired' });
                    return;
                }

                if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
                    res.status(429).json({ error: 'Too many invalid OTP attempts. Request a new code.' });
                    return;
                }

                const matches = constantTimeEqualHex(hashOpaqueToken(code), challenge.codeHash);
                if (!matches) {
                    await repo.incrementOtpAttempts(challenge.id);
                    res.status(401).json({ error: 'Invalid verification code' });
                    return;
                }

                await repo.consumeOtpChallenge(challenge.id);

                const issued = await issueSession(repo, {
                    actorKind: 'otp_worker',
                    actorId: entry.id,
                    orgId: entry.orgId,
                    siteId: entry.siteId,
                    role: null,
                    displayName: entry.displayName,
                    contractorOrg: entry.contractorOrg,
                    ttlMs: WORKER_OTP_SESSION_TTL_MS,
                });

                setSessionCookie(res, issued.rawToken, WORKER_OTP_SESSION_TTL_MS, cookieOptions);

                await recordAuditLog({
                    repo,
                    req,
                    orgId: entry.orgId,
                    actorId: entry.id,
                    actorKind: 'otp_worker',
                    action: 'auth.otp_verified',
                    resourceType: 'session',
                    resourceId: issued.session.id,
                    piiSecret: piiHashSecret,
                });

                const site = await repo.getSiteById(orgId, siteId);
                res.json({
                    actor: issued.actor,
                    activeSite: site ? toPublicSite(site) : null,
                } satisfies AuthSessionResponse);
            } catch (error) {
                next(error);
            }
        }
    );

    // ─── POST /shift-qr/verify — Signed Rotating Shift QR + PIN + Geofence ───
    router.post(
        '/shift-qr/verify',
        validateRequest(shiftQrVerifySchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const { token, pin, lat, lng } = req.body as z.infer<typeof shiftQrVerifySchema>;
                const peeked = peekShiftQrPayload(token);
                if (!peeked) {
                    res.status(401).json({ error: 'Shift QR token is malformed' });
                    return;
                }

                const site = await repo.getSiteById(peeked.orgId, peeked.siteId);
                if (!site) {
                    res.status(401).json({ error: 'Shift QR site is invalid' });
                    return;
                }

                const verification = verifyShiftQrToken({
                    token,
                    masterSecret: shiftQrSecret,
                    expectedOrgId: site.orgId,
                    expectedSiteId: site.id,
                    currentSecretVersion: site.qrSecretVersion,
                });
                if (!verification.valid) {
                    res.status(401).json({
                        error: verification.message,
                        code: verification.code,
                    });
                    return;
                }

                const nowMs = Date.now();
                const lockState = failedPinAttempts.get(site.id);
                if (lockState && lockState.lockedUntil > nowMs) {
                    const retryAfterSec = Math.ceil((lockState.lockedUntil - nowMs) / 1000);
                    res.setHeader('Retry-After', String(retryAfterSec));
                    res.status(429).json({
                        error: `Too many failed Shift PIN attempts for this site. Try again in ${retryAfterSec}s.`,
                        code: 'pin_locked',
                    });
                    return;
                }

                const pinValid = await verifySecret(pin, site.shiftPinHash);
                if (!pinValid) {
                    const previous = lockState && lockState.lockedUntil > 0 && lockState.lockedUntil <= nowMs ? 0 : (lockState?.count ?? 0);
                    const nextCount = previous + 1;
                    const lockedUntil = nextCount >= PIN_LOCKOUT_THRESHOLD ? nowMs + PIN_LOCKOUT_MS : 0;
                    if (failedPinAttempts.size >= MAX_LOCKOUT_TRACKED_SITES) {
                        pruneExpiredMap(failedPinAttempts, MAX_LOCKOUT_TRACKED_SITES, (v) => v.lockedUntil > 0 && v.lockedUntil <= nowMs);
                    }
                    failedPinAttempts.set(site.id, { count: nextCount, lockedUntil });

                    if (lockedUntil > 0) {
                        await recordAuditLog({
                            repo,
                            req,
                            orgId: site.orgId,
                            actorId: `site:${site.id}`,
                            actorKind: 'system',
                            action: 'auth.shift_qr_pin_lockout',
                            resourceType: 'site',
                            resourceId: site.id,
                            piiSecret: piiHashSecret,
                        });
                        res.setHeader('Retry-After', String(Math.ceil(PIN_LOCKOUT_MS / 1000)));
                        res.status(429).json({
                            error: 'Too many failed Shift PIN attempts. Site PIN verification temporarily locked.',
                            code: 'pin_locked',
                        });
                        return;
                    }

                    res.status(401).json({
                        error: 'Invalid 4-digit Shift PIN',
                        code: 'invalid_pin',
                    });
                    return;
                }

                failedPinAttempts.delete(site.id);

                let outsideGeofence = false;
                if (enforceGeofence) {
                    const { checkSiteGeofence } = await import('../auth/shiftQr.js');
                    const fence = checkSiteGeofence({
                        siteLat: site.lat,
                        siteLng: site.lng,
                        radiusM: site.geofenceRadiusM,
                        userLat: lat,
                        userLng: lng,
                    });
                    if (!fence.inside) {
                        if (!softGeofence) {
                            res.status(403).json({
                                error:
                                    fence.distanceM === null
                                        ? 'GPS location is required to verify you are on site.'
                                        : `Location is outside the site geofence (${fence.distanceM}m away, max ${fence.radiusM}m).`,
                                code: 'outside_geofence',
                                geofence: fence,
                            });
                            return;
                        }
                        // Allow indoor/basement emergencies through in soft mode, but flag for EHS review.
                        outsideGeofence = true;
                    }
                }

                const issued = await issueSession(repo, {
                    actorKind: 'shift_qr',
                    actorId: `${site.id}:${verification.payload.shiftLabel}`,
                    orgId: site.orgId,
                    siteId: site.id,
                    role: null,
                    displayName: `Shift Worker (${verification.payload.shiftLabel})`,
                    ttlMs: SHIFT_QR_SESSION_TTL_MS,
                });

                setSessionCookie(res, issued.rawToken, SHIFT_QR_SESSION_TTL_MS, cookieOptions);

                await recordAuditLog({
                    repo,
                    req,
                    orgId: site.orgId,
                    actorId: issued.actor.actorId,
                    actorKind: 'shift_qr',
                    action: outsideGeofence ? 'auth.shift_qr_verified_offsite' : 'auth.shift_qr_verified',
                    resourceType: 'site',
                    resourceId: site.id,
                    piiSecret: piiHashSecret,
                });

                res.json({
                    actor: issued.actor,
                    activeSite: toPublicSite(site),
                    ...(outsideGeofence ? { outsideGeofence: true } : {}),
                } satisfies AuthSessionResponse & { outsideGeofence?: boolean });
            } catch (error) {
                next(error);
            }
        }
    );

    // ─── POST /kiosk/activate — Shared Bay Tablet Device Token Exchange ──────
    router.post(
        '/kiosk/activate',
        validateRequest(kioskActivateSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                const { deviceToken } = req.body as z.infer<typeof kioskActivateSchema>;
                const kiosk = await repo.getKioskByTokenHash(hashOpaqueToken(deviceToken));
                if (!kiosk || kiosk.revokedAt) {
                    res.status(401).json({ error: 'Invalid or revoked kiosk device token' });
                    return;
                }

                await repo.touchKioskLastSeen(kiosk.id);

                const issued = await issueSession(repo, {
                    actorKind: 'kiosk',
                    actorId: kiosk.id,
                    orgId: kiosk.orgId,
                    siteId: kiosk.siteId,
                    role: null,
                    displayName: kiosk.label,
                    ttlMs: KIOSK_SESSION_TTL_MS,
                });

                setSessionCookie(res, issued.rawToken, KIOSK_SESSION_TTL_MS, cookieOptions);

                await recordAuditLog({
                    repo,
                    req,
                    orgId: kiosk.orgId,
                    actorId: kiosk.id,
                    actorKind: 'kiosk',
                    action: 'auth.kiosk_activated',
                    resourceType: 'kiosk_device',
                    resourceId: kiosk.id,
                    piiSecret: piiHashSecret,
                });

                const site = await repo.getSiteById(kiosk.orgId, kiosk.siteId);
                res.json({
                    actor: issued.actor,
                    activeSite: site ? toPublicSite(site) : null,
                } satisfies AuthSessionResponse);
            } catch (error) {
                next(error);
            }
        }
    );

    // ─── Pluggable SSO/OIDC/SAML Endpoints ───────────────────────────────────
    router.get('/sso/:orgId/start', (req: AuthenticatedRequest, res: Response) => {
        if (!options.ssoProvider) {
            res.status(501).json({ error: 'Enterprise SSO is not configured for this instance' });
            return;
        }
        const redirectUri = String(req.query.redirectUri || '');
        if (!redirectUri) {
            res.status(400).json({ error: 'redirectUri query parameter is required' });
            return;
        }
        const orgId = String(req.params.orgId);
        const state = generateSecureToken(16);
        const stateKey = hashOpaqueToken(state);
        pruneExpiredMap(pendingSsoStates, MAX_PENDING_SSO_STATES, (v) => v.expiresAt <= Date.now());
        pendingSsoStates.set(stateKey, { orgId, expiresAt: Date.now() + SSO_STATE_TTL_MS });
        const authorizationUrl = options.ssoProvider.buildAuthorizationUrl({
            state,
            redirectUri,
            orgId,
        });
        res.json({ authorizationUrl, state, protocol: options.ssoProvider.protocol });
    });

    router.post(
        '/sso/callback',
        validateRequest(ssoCallbackSchema),
        async (req: AuthenticatedRequest, res: Response, next) => {
            try {
                if (!options.ssoProvider) {
                    res.status(501).json({
                        error: 'Enterprise SSO is not configured for this instance',
                    });
                    return;
                }
                const body = req.body as z.infer<typeof ssoCallbackSchema>;
                const stateKey = hashOpaqueToken(body.state);
                const savedState = pendingSsoStates.get(stateKey);
                // Consume state immediately so SSO callbacks are strictly single-use against CSRF replay.
                pendingSsoStates.delete(stateKey);
                if (
                    !savedState ||
                    savedState.expiresAt <= Date.now() ||
                    !constantTimeEqualHex(
                        hashOpaqueToken(savedState.orgId),
                        hashOpaqueToken(body.orgId)
                    )
                ) {
                    res.status(403).json({
                        error: 'Invalid or expired SSO state',
                        code: 'invalid_sso_state',
                    });
                    return;
                }
                const profile = await options.ssoProvider.handleCallback({
                    code: body.code,
                    samlResponse: body.samlResponse,
                    state: body.state,
                });

                const user = await repo.getUserByEmail(profile.email);
                const membership = user ? await repo.getMembership(user.id, body.orgId) : null;
                if (!user || !membership || user.status === 'disabled') {
                    res.status(403).json({
                        error: 'SSO identity is not provisioned for this organization',
                    });
                    return;
                }

                const issued = await issueSession(repo, {
                    actorKind: 'user',
                    actorId: user.id,
                    orgId: membership.orgId,
                    siteId: membership.siteId,
                    role: membership.role,
                    email: user.email,
                    displayName: profile.displayName ?? user.displayName,
                    ttlMs: ADMIN_SESSION_TTL_MS,
                });

                setSessionCookie(res, issued.rawToken, ADMIN_SESSION_TTL_MS, cookieOptions);
                res.json({
                    actor: issued.actor,
                    user: toPublicUser(user),
                    memberships: [membership],
                } satisfies AuthSessionResponse);
            } catch (error) {
                next(error);
            }
        }
    );

    return router;
}
