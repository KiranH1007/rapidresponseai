/**
 * Unit Tests — Crypto, scrypt Hashing, Rotating Shift QR & Haversine Geofence
 */

import { describe, expect, it } from 'vitest';
import {
    calculateHaversineDistanceM,
    checkSiteGeofence,
    constantTimeEqualHex,
    generateNumericOtp,
    hashOpaqueToken,
    hashPii,
    hashSecret,
    maskPhone,
    mintShiftQrToken,
    normalizePhone,
    verifySecret,
    verifyShiftQrToken,
} from '../../backend/src/auth/index.js';

describe('password & PIN hashing (scrypt)', () => {
    it('hashes and verifies matching secrets with unique random salts', async () => {
        const hashA = await hashSecret('S3cure!Pass#2026');
        const hashB = await hashSecret('S3cure!Pass#2026');

        expect(hashA).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]+\$[0-9a-f]+$/);
        expect(hashA).not.toBe(hashB);
        expect(await verifySecret('S3cure!Pass#2026', hashA)).toBe(true);
        expect(await verifySecret('wrong-password', hashA)).toBe(false);
        expect(await verifySecret('S3cure!Pass#2026', 'malformed')).toBe(false);
        expect(await verifySecret('', hashA)).toBe(false);
    });

    it('hashes and verifies 4-digit Shift PINs', async () => {
        const pinHash = await hashSecret('4829');
        expect(await verifySecret('4829', pinHash)).toBe(true);
        expect(await verifySecret('4820', pinHash)).toBe(false);
    });
});

describe('opaque token, PII hashing & phone utilities', () => {
    it('produces deterministic SHA-256 digests and constant-time comparisons', () => {
        const d1 = hashOpaqueToken('token-alpha');
        const d2 = hashOpaqueToken('token-alpha');
        const d3 = hashOpaqueToken('token-beta');

        expect(d1).toHaveLength(64);
        expect(constantTimeEqualHex(d1, d2)).toBe(true);
        expect(constantTimeEqualHex(d1, d3)).toBe(false);
        expect(constantTimeEqualHex(d1, '')).toBe(false);
    });

    it('normalizes and masks phone numbers without exposing raw digits', () => {
        const normalized = normalizePhone('+91 (987) 654-3210');
        expect(normalized).toBe('+919876543210');
        expect(maskPhone(normalized)).toBe('********3210');
        expect(hashPii(normalized, 'secret-a')).not.toBe(hashPii(normalized, 'secret-b'));
    });

    it('generates zero-padded numeric OTPs of requested length', () => {
        const otp = generateNumericOtp(6);
        expect(otp).toMatch(/^\d{6}$/);
    });
});

describe('rotating Shift QR token signing & verification', () => {
    const baseParams = {
        masterSecret: 'test-shift-qr-master-secret-32chars!',
        orgId: '11111111-1111-4111-8111-111111111111',
        siteId: '22222222-2222-4222-8222-222222222222',
        secretVersion: 1,
        shiftLabel: 'Shift A',
    };

    it('accepts a valid unexpired signed token matching org, site, and version', () => {
        const nowMs = Date.UTC(2026, 5, 1, 8, 0, 0);
        const minted = mintShiftQrToken({ ...baseParams, ttlMinutes: 60, nowMs });

        expect(minted.intakeUrl).toContain('/intake?shiftToken=');

        const result = verifyShiftQrToken({
            token: minted.token,
            masterSecret: baseParams.masterSecret,
            expectedOrgId: baseParams.orgId,
            expectedSiteId: baseParams.siteId,
            currentSecretVersion: 1,
            nowMs: nowMs + 30 * 60 * 1000,
        });

        expect(result.valid).toBe(true);
        if (result.valid) {
            expect(result.payload.shiftLabel).toBe('Shift A');
            expect(result.payload.secretVersion).toBe(1);
        }
    });

    it('rejects expired Shift QR tokens', () => {
        const nowMs = Date.UTC(2026, 5, 1, 8, 0, 0);
        const minted = mintShiftQrToken({ ...baseParams, ttlMinutes: 5, nowMs });

        const result = verifyShiftQrToken({
            token: minted.token,
            masterSecret: baseParams.masterSecret,
            expectedOrgId: baseParams.orgId,
            expectedSiteId: baseParams.siteId,
            currentSecretVersion: 1,
            nowMs: nowMs + 6 * 60 * 1000,
        });

        expect(result).toMatchObject({ valid: false, code: 'expired' });
    });

    it('rejects rotated Shift QR tokens immediately when qrSecretVersion advances', () => {
        const minted = mintShiftQrToken({ ...baseParams, secretVersion: 1 });
        const result = verifyShiftQrToken({
            token: minted.token,
            masterSecret: baseParams.masterSecret,
            expectedOrgId: baseParams.orgId,
            expectedSiteId: baseParams.siteId,
            currentSecretVersion: 2,
        });

        expect(result).toMatchObject({ valid: false, code: 'rotated' });
    });

    it('rejects tampered payloads or wrong site bindings', () => {
        const minted = mintShiftQrToken(baseParams);
        const [payloadSeg, sigSeg] = minted.token.split('.');
        const decoded = JSON.parse(Buffer.from(payloadSeg, 'base64url').toString('utf8')) as {
            shiftLabel: string;
        };
        decoded.shiftLabel = 'Tampered';
        const tampered = `${Buffer.from(JSON.stringify(decoded)).toString('base64url')}.${sigSeg}`;

        expect(
            verifyShiftQrToken({
                token: tampered,
                masterSecret: baseParams.masterSecret,
                expectedOrgId: baseParams.orgId,
                expectedSiteId: baseParams.siteId,
                currentSecretVersion: 1,
            })
        ).toMatchObject({ valid: false, code: 'invalid_signature' });

        expect(
            verifyShiftQrToken({
                token: minted.token,
                masterSecret: baseParams.masterSecret,
                expectedOrgId: baseParams.orgId,
                expectedSiteId: '33333333-3333-4333-8333-333333333333',
                currentSecretVersion: 1,
            })
        ).toMatchObject({ valid: false, code: 'site_mismatch' });

        expect(
            verifyShiftQrToken({
                token: 'not-a-valid-token',
                masterSecret: baseParams.masterSecret,
                expectedOrgId: baseParams.orgId,
                expectedSiteId: baseParams.siteId,
                currentSecretVersion: 1,
            })
        ).toMatchObject({ valid: false, code: 'invalid_format' });
    });
});

describe('Haversine site geofence check', () => {
    const siteLat = 12.9716;
    const siteLng = 77.5946;

    it('accepts coordinates inside radius and rejects outside or missing coordinates', () => {
        expect(calculateHaversineDistanceM(siteLat, siteLng, siteLat, siteLng)).toBeCloseTo(0, 1);

        const inside = checkSiteGeofence({
            siteLat,
            siteLng,
            radiusM: 500,
            userLat: 12.9725,
            userLng: 77.5952,
        });
        expect(inside.inside).toBe(true);
        expect(inside.distanceM).not.toBeNull();
        expect(inside.distanceM!).toBeLessThan(500);

        const outside = checkSiteGeofence({
            siteLat,
            siteLng,
            radiusM: 500,
            userLat: 12.99,
            userLng: 77.62,
        });
        expect(outside.inside).toBe(false);
        expect(outside.distanceM!).toBeGreaterThan(500);

        const missing = checkSiteGeofence({ siteLat, siteLng, radiusM: 500 });
        expect(missing).toEqual({ inside: false, distanceM: null, radiusM: 500 });
    });
});
