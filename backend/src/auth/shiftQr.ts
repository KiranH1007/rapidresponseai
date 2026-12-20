/**
 * Signed Rotating Shift QR & Haversine Geofence Verification
 *
 * Replaces static unauthenticated QR codes with short-lived HMAC-SHA256 tokens
 * bound to `(orgId, siteId, qrSecretVersion)`. Rotating `qrSecretVersion` on
 * the site immediately invalidates every previously printed or forwarded QR.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
    GeofenceCheckResult,
    ShiftQrMintResult,
    ShiftQrTokenPayload,
} from '../types/enterprise.js';

const EARTH_RADIUS_M = 6_371_000;
export const DEFAULT_SHIFT_QR_TTL_MINUTES = 480; // 8 hours
export const MIN_SHIFT_QR_TTL_MINUTES = 5;
export const MAX_SHIFT_QR_TTL_MINUTES = 1_440; // 24 hours

export type ShiftQrVerifyErrorCode =
    | 'invalid_format'
    | 'invalid_signature'
    | 'expired'
    | 'rotated'
    | 'site_mismatch';

export type ShiftQrVerifyOutcome =
    | { valid: true; payload: ShiftQrTokenPayload }
    | { valid: false; code: ShiftQrVerifyErrorCode; message: string };

/**
 * Derives a version-scoped HMAC key so incrementing `qrSecretVersion`
 * instantaneously invalidates all prior tokens for that site.
 */
function deriveSiteSigningKey(
    masterSecret: string,
    orgId: string,
    siteId: string,
    secretVersion: number
): Buffer {
    return createHmac('sha256', masterSecret)
        .update(`shift-qr:v1:${orgId}:${siteId}:${secretVersion}`, 'utf8')
        .digest();
}

function signPayloadSegment(encodedPayload: string, key: Buffer): string {
    return createHmac('sha256', key).update(encodedPayload, 'utf8').digest('base64url');
}

/**
 * Mints a signed rotating Shift QR token bound to a specific site and secret version.
 *
 * Args:
 *     params.masterSecret (string): Server-side Shift QR HMAC master secret.
 *     params.orgId (string): Owning organization UUID.
 *     params.siteId (string): Target site UUID.
 *     params.secretVersion (number): Current `sites.qrSecretVersion`.
 *     params.shiftLabel (string): Human-readable shift label (e.g., `Shift A`).
 *     params.ttlMinutes (number | undefined): Token validity duration (clamped 5–1440 min).
 *     params.baseUrl (string | undefined): Base web app URL for building `intakeUrl`.
 *     params.nowMs (number | undefined): Clock override for deterministic tests.
 *
 * Returns:
 *     ShiftQrMintResult: Signed compact token, decoded payload, intake URL, and expiry ISO string.
 */
export function mintShiftQrToken(params: {
    masterSecret: string;
    orgId: string;
    siteId: string;
    secretVersion: number;
    shiftLabel: string;
    ttlMinutes?: number;
    baseUrl?: string;
    nowMs?: number;
}): ShiftQrMintResult {
    const nowMs = params.nowMs ?? Date.now();
    const ttlMinutes = Math.min(
        Math.max(params.ttlMinutes ?? DEFAULT_SHIFT_QR_TTL_MINUTES, MIN_SHIFT_QR_TTL_MINUTES),
        MAX_SHIFT_QR_TTL_MINUTES
    );
    const expiresAtMs = nowMs + ttlMinutes * 60 * 1000;

    const payload: ShiftQrTokenPayload = {
        orgId: params.orgId,
        siteId: params.siteId,
        secretVersion: params.secretVersion,
        shiftLabel: params.shiftLabel.trim(),
        issuedAt: nowMs,
        expiresAt: expiresAtMs,
        nonce: randomBytes(12).toString('base64url'),
    };

    const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signingKey = deriveSiteSigningKey(
        params.masterSecret,
        payload.orgId,
        payload.siteId,
        payload.secretVersion
    );
    const signature = signPayloadSegment(encodedPayload, signingKey);
    const token = `${encodedPayload}.${signature}`;

    const base = (params.baseUrl ?? '').replace(/\/+$/, '');
    const intakeUrl = `${base}/intake?shiftToken=${encodeURIComponent(token)}`;

    return {
        token,
        payload,
        intakeUrl,
        expiresAt: new Date(expiresAtMs).toISOString(),
    };
}

/**
 * Decodes the unsigned payload segment of a Shift QR token strictly for looking up
 * the referenced site before cryptographic verification.
 *
 * Args:
 *     token (string): Compact `<payload>.<signature>` token.
 *
 * Returns:
 *     ShiftQrTokenPayload | null: Structurally valid payload or `null`.
 */
export function peekShiftQrPayload(token: string): ShiftQrTokenPayload | null {
    const segments = token.split('.');
    if (segments.length !== 2 || !segments[0] || !segments[1]) return null;

    try {
        const parsed = JSON.parse(
            Buffer.from(segments[0], 'base64url').toString('utf8')
        ) as Partial<ShiftQrTokenPayload>;

        if (
            typeof parsed.orgId !== 'string' ||
            typeof parsed.siteId !== 'string' ||
            typeof parsed.secretVersion !== 'number' ||
            !Number.isInteger(parsed.secretVersion) ||
            typeof parsed.shiftLabel !== 'string' ||
            typeof parsed.issuedAt !== 'number' ||
            typeof parsed.expiresAt !== 'number' ||
            typeof parsed.nonce !== 'string'
        ) {
            return null;
        }
        return parsed as ShiftQrTokenPayload;
    } catch {
        return null;
    }
}

/**
 * Verifies a Shift QR token's structure, HMAC-SHA256 signature, site binding,
 * active `qrSecretVersion`, and expiry timestamp.
 *
 * Args:
 *     params.token (string): Compact `<payload>.<signature>` token.
 *     params.masterSecret (string): Server-side Shift QR HMAC master secret.
 *     params.expectedOrgId (string): Authoritative `site.orgId`.
 *     params.expectedSiteId (string): Authoritative `site.id`.
 *     params.currentSecretVersion (number): Live `site.qrSecretVersion`.
 *     params.nowMs (number | undefined): Clock override for deterministic tests.
 *
 * Returns:
 *     ShiftQrVerifyOutcome: Valid payload or structured rejection code.
 */
export function verifyShiftQrToken(params: {
    token: string;
    masterSecret: string;
    expectedOrgId: string;
    expectedSiteId: string;
    currentSecretVersion: number;
    nowMs?: number;
}): ShiftQrVerifyOutcome {
    const segments = params.token.split('.');
    if (segments.length !== 2 || !segments[0] || !segments[1]) {
        return {
            valid: false,
            code: 'invalid_format',
            message: 'Shift QR token is malformed.',
        };
    }

    const payload = peekShiftQrPayload(params.token);
    if (!payload) {
        return {
            valid: false,
            code: 'invalid_format',
            message: 'Shift QR payload is invalid.',
        };
    }

    if (payload.orgId !== params.expectedOrgId || payload.siteId !== params.expectedSiteId) {
        return {
            valid: false,
            code: 'site_mismatch',
            message: 'Shift QR token does not match the requested site.',
        };
    }

    if (payload.secretVersion !== params.currentSecretVersion) {
        return {
            valid: false,
            code: 'rotated',
            message: 'Shift QR code has been rotated. Scan the latest shift QR code.',
        };
    }

    const key = deriveSiteSigningKey(
        params.masterSecret,
        payload.orgId,
        payload.siteId,
        payload.secretVersion
    );
    const expectedSig = signPayloadSegment(segments[0], key);
    const providedBuf = Buffer.from(segments[1], 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');

    if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
        return {
            valid: false,
            code: 'invalid_signature',
            message: 'Shift QR token signature is invalid.',
        };
    }

    const nowMs = params.nowMs ?? Date.now();
    if (payload.expiresAt <= nowMs) {
        return {
            valid: false,
            code: 'expired',
            message: 'Shift QR code has expired. Scan the current shift QR code.',
        };
    }

    return { valid: true, payload };
}

/**
 * Calculates great-circle distance in meters between two WGS-84 coordinates
 * using the Haversine formula.
 *
 * Args:
 *     lat1 (number): First latitude in degrees.
 *     lng1 (number): First longitude in degrees.
 *     lat2 (number): Second latitude in degrees.
 *     lng2 (number): Second longitude in degrees.
 *
 * Returns:
 *     number: Distance in meters.
 */
export function calculateHaversineDistanceM(
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number
): number {
    const toRad = (deg: number): number => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const a =
        sinLat * sinLat + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * sinLng * sinLng;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return EARTH_RADIUS_M * c;
}

/**
 * Evaluates whether a worker's GPS fix lies within the site's geofence radius.
 *
 * Args:
 *     params.siteLat (number): Site center latitude.
 *     params.siteLng (number): Site center longitude.
 *     params.radiusM (number): Allowed radius in meters.
 *     params.userLat (number | undefined): Reporter latitude.
 *     params.userLng (number | undefined): Reporter longitude.
 *
 * Returns:
 *     GeofenceCheckResult: Inside flag, rounded distance in meters (or `null`), and radius.
 */
export function checkSiteGeofence(params: {
    siteLat: number;
    siteLng: number;
    radiusM: number;
    userLat?: number;
    userLng?: number;
}): GeofenceCheckResult {
    if (
        typeof params.userLat !== 'number' ||
        typeof params.userLng !== 'number' ||
        !Number.isFinite(params.userLat) ||
        !Number.isFinite(params.userLng)
    ) {
        return {
            inside: false,
            distanceM: null,
            radiusM: params.radiusM,
        };
    }

    const distanceM = Math.round(
        calculateHaversineDistanceM(params.siteLat, params.siteLng, params.userLat, params.userLng)
    );

    return {
        inside: distanceM <= params.radiusM,
        distanceM,
        radiusM: params.radiusM,
    };
}
