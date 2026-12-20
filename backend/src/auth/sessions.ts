/**
 * HTTP-Only Hashed Session & Kiosk Token Lifecycle
 *
 * Raw session tokens exist only in transit (HTTP-only `SameSite=Lax` cookie or
 * Bearer header); PostgreSQL stores solely the SHA-256 hash. Revoking a kiosk
 * device, disabled user, or allowlisted contractor phone invalidates existing
 * sessions immediately on the next request.
 */

import type { Request, Response } from 'express';
import type { EnterpriseRepository, StoredSession } from '../db/repository.js';
import type { AuthenticatedActor, MemberRole, SessionActorKind } from '../types/enterprise.js';
import { generateSecureToken, hashOpaqueToken } from './password.js';

export const SESSION_COOKIE_NAME = 'rr_session';
export const KIOSK_TOKEN_HEADER = 'x-kiosk-token';

export const ADMIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const WORKER_OTP_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const SHIFT_QR_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
export const KIOSK_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface CookieSecurityOptions {
    cookieName?: string;
    secure?: boolean;
}

export interface IssueSessionInput {
    actorKind: SessionActorKind;
    actorId: string;
    orgId: string;
    siteId?: string | null;
    role?: MemberRole | null;
    email?: string | null;
    displayName?: string | null;
    contractorOrg?: string | null;
    ttlMs?: number;
}

export interface IssuedSession {
    rawToken: string;
    session: StoredSession;
    actor: AuthenticatedActor;
}

/**
 * Determines whether the `Secure` cookie attribute should be enforced.
 *
 * Args:
 *     explicit (boolean | undefined): Caller override.
 *
 * Returns:
 *     boolean: `true` in production or when explicitly enabled.
 */
export function resolveCookieSecure(explicit?: boolean): boolean {
    if (explicit !== undefined) return explicit;
    return process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
}

/**
 * Maps a persisted session row to the public `AuthenticatedActor` contract.
 *
 * Args:
 *     session (StoredSession): Active persisted session record.
 *
 * Returns:
 *     AuthenticatedActor: Actor descriptor attached to Express requests.
 */
export function toAuthenticatedActor(session: StoredSession): AuthenticatedActor {
    return {
        sessionId: session.id,
        kind: session.actorKind,
        actorId: session.actorId,
        orgId: session.orgId,
        siteId: session.siteId,
        role: session.role,
        ...(session.email ? { email: session.email } : {}),
        ...(session.displayName ? { displayName: session.displayName } : {}),
        ...(session.contractorOrg !== null ? { contractorOrg: session.contractorOrg } : {}),
        expiresAt: session.expiresAt,
    };
}

/**
 * Writes the HTTP-only, `SameSite=Lax` session cookie onto the HTTP response.
 *
 * Args:
 *     res (Response): Express response.
 *     rawToken (string): Plaintext opaque session token.
 *     maxAgeMs (number): Cookie lifetime in milliseconds.
 *     options (CookieSecurityOptions): Optional cookie name / `Secure` override.
 */
export function setSessionCookie(
    res: Response,
    rawToken: string,
    maxAgeMs: number,
    options: CookieSecurityOptions = {}
): void {
    res.cookie(options.cookieName ?? SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: resolveCookieSecure(options.secure),
        path: '/',
        maxAge: maxAgeMs,
    });
}

/**
 * Clears the HTTP-only session cookie using matching security flags.
 *
 * Args:
 *     res (Response): Express response.
 *     options (CookieSecurityOptions): Optional cookie name / `Secure` override.
 */
export function clearSessionCookie(res: Response, options: CookieSecurityOptions = {}): void {
    res.clearCookie(options.cookieName ?? SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: 'lax',
        secure: resolveCookieSecure(options.secure),
        path: '/',
    });
}

/**
 * Extracts a raw session token from the HTTP-only cookie or `Authorization: Bearer` header.
 *
 * Args:
 *     req (Request): Incoming Express request.
 *     cookieName (string): Cookie name to inspect (default `rr_session`).
 *
 * Returns:
 *     string | null: Extracted raw token or `null` when absent.
 */
export function extractSessionToken(
    req: Request,
    cookieName: string = SESSION_COOKIE_NAME
): string | null {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const cookieVal = cookies?.[cookieName];
    if (typeof cookieVal === 'string' && cookieVal.trim().length > 0) {
        return cookieVal.trim();
    }

    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
        const bearer = authHeader.slice(7).trim();
        if (bearer.length > 0) return bearer;
    }

    return null;
}

/**
 * Mints a new opaque session token, persists only its SHA-256 hash, and returns
 * the raw token for delivery in an HTTP-only cookie.
 *
 * Args:
 *     repo (EnterpriseRepository): Persistence repository.
 *     input (IssueSessionInput): Session actor metadata and TTL.
 *
 * Returns:
 *     Promise<IssuedSession>: Raw token, persisted session row, and `AuthenticatedActor`.
 */
export async function issueSession(
    repo: EnterpriseRepository,
    input: IssueSessionInput
): Promise<IssuedSession> {
    const ttlMs = input.ttlMs ?? ADMIN_SESSION_TTL_MS;
    const rawToken = generateSecureToken(32);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlMs);

    const session = await repo.createSession({
        tokenHash,
        actorKind: input.actorKind,
        actorId: input.actorId,
        orgId: input.orgId,
        siteId: input.siteId ?? null,
        role: input.role ?? null,
        email: input.email ?? null,
        displayName: input.displayName ?? null,
        contractorOrg: input.contractorOrg ?? null,
        expiresAt,
    });

    return {
        rawToken,
        session,
        actor: toAuthenticatedActor(session),
    };
}

/**
 * Resolves and validates an `AuthenticatedActor` from a raw session token.
 * Performs live revocation checks for `kiosk`, `otp_worker`, and `user` actors
 * so revoking access takes effect immediately—even on 30-day worker sessions.
 *
 * Args:
 *     repo (EnterpriseRepository): Persistence repository.
 *     rawToken (string): Raw session cookie or bearer token.
 *
 * Returns:
 *     Promise<AuthenticatedActor | null>: Valid actor or `null` if invalid/expired/revoked.
 */
export async function resolveActorFromToken(
    repo: EnterpriseRepository,
    rawToken: string
): Promise<AuthenticatedActor | null> {
    const tokenHash = hashOpaqueToken(rawToken);
    const session = await repo.getSessionByTokenHash(tokenHash);
    if (!session) return null;
    if (session.revokedAt) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) return null;

    if (session.actorKind === 'kiosk') {
        const kiosk = await repo.getKioskById(session.orgId, session.actorId);
        if (!kiosk || kiosk.revokedAt) return null;
    } else if (session.actorKind === 'otp_worker') {
        const entry = await repo.getAllowlistEntryById(session.orgId, session.actorId);
        if (!entry || !entry.active || entry.revokedAt) return null;
    } else if (session.actorKind === 'user') {
        const user = await repo.getUserById(session.actorId);
        if (!user || user.status === 'disabled') return null;
    }

    return toAuthenticatedActor(session);
}

/**
 * Resolves an active shared bay kiosk directly from its device token header.
 *
 * Args:
 *     repo (EnterpriseRepository): Persistence repository.
 *     rawKioskToken (string): Device token sent via `X-Kiosk-Token`.
 *
 * Returns:
 *     Promise<AuthenticatedActor | null>: Kiosk actor or `null` if unknown/revoked.
 */
export async function resolveActorFromKioskToken(
    repo: EnterpriseRepository,
    rawKioskToken: string
): Promise<AuthenticatedActor | null> {
    const tokenHash = hashOpaqueToken(rawKioskToken);
    const kiosk = await repo.getKioskByTokenHash(tokenHash);
    if (!kiosk || kiosk.revokedAt) return null;

    await repo.touchKioskLastSeen(kiosk.id);

    return {
        sessionId: `kiosk:${kiosk.id}`,
        kind: 'kiosk',
        actorId: kiosk.id,
        orgId: kiosk.orgId,
        siteId: kiosk.siteId,
        role: null,
        displayName: kiosk.label,
        expiresAt: new Date(Date.now() + KIOSK_SESSION_TTL_MS).toISOString(),
    };
}
