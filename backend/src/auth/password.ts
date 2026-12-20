/**
 * Cryptographic Secret, PIN, Token & PII Hashing Utilities
 *
 * Uses Node built-in `node:crypto` (`scrypt`, `timingSafeEqual`, SHA-256,
 * HMAC-SHA256) with zero external dependencies so password/PIN hashing and
 * opaque token digests remain portable and constant-time verified.
 */

import {
    createHash,
    createHmac,
    randomBytes,
    randomInt,
    scrypt as scryptCallback,
    timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scryptCallback) as (
    password: string,
    salt: string | Buffer,
    keylen: number,
    options: { N: number; r: number; p: number; maxmem?: number }
) => Promise<Buffer>;

const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;

/**
 * Hashes a user password or 4-digit Shift PIN with `scrypt` and a random salt.
 *
 * Args:
 *     plain (string): Raw password or Shift PIN.
 *
 * Returns:
 *     Promise<string>: Self-describing `scrypt$N$r$p$saltHex$hashHex` string.
 */
export async function hashSecret(plain: string): Promise<string> {
    const salt = randomBytes(SCRYPT_SALT_BYTES);
    const derived = await scryptAsync(plain, salt, SCRYPT_KEYLEN, {
        N: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
    });
    return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/**
 * Verifies a plaintext password or Shift PIN against a stored `scrypt` hash in constant time.
 *
 * Args:
 *     plain (string): Candidate plaintext password or Shift PIN.
 *     stored (string | null | undefined): Stored `scrypt$...` digest.
 *
 * Returns:
 *     Promise<boolean>: `true` when the secret matches; `false` otherwise.
 */
export async function verifySecret(
    plain: string,
    stored: string | null | undefined
): Promise<boolean> {
    if (!stored || !plain) return false;
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const saltHex = parts[4];
    const expectedHex = parts[5];

    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
    if (!saltHex || !expectedHex) return false;

    try {
        const salt = Buffer.from(saltHex, 'hex');
        const expected = Buffer.from(expectedHex, 'hex');
        const derived = await scryptAsync(plain, salt, expected.length, { N, r, p });
        if (derived.length !== expected.length) return false;
        return timingSafeEqual(derived, expected);
    } catch {
        return false;
    }
}

/**
 * Computes a deterministic SHA-256 hex digest for high-entropy opaque tokens
 * (session cookies, kiosk device tokens, OTP/magic-link codes).
 *
 * Args:
 *     token (string): Raw opaque token.
 *
 * Returns:
 *     string: 64-character lowercase hexadecimal SHA-256 digest.
 */
export function hashOpaqueToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Compares two hex digest strings in constant time to prevent timing oracles.
 *
 * Args:
 *     a (string): First hex string.
 *     b (string): Second hex string.
 *
 * Returns:
 *     boolean: `true` if buffers are equal length and identical bytes.
 */
export function constantTimeEqualHex(a: string, b: string): boolean {
    if (a.length !== b.length || a.length === 0) return false;
    try {
        const bufA = Buffer.from(a, 'hex');
        const bufB = Buffer.from(b, 'hex');
        if (bufA.length !== bufB.length || bufA.length === 0) return false;
        return timingSafeEqual(bufA, bufB);
    } catch {
        return false;
    }
}

/**
 * Computes a keyed HMAC-SHA256 hash for PII fields (client IPs, phone numbers)
 * so raw identifiers are never persisted in `audit_logs` or `worker_allowlist`.
 *
 * Args:
 *     value (string): Normalized raw identifier.
 *     secret (string): Server-side pepper/HMAC secret.
 *
 * Returns:
 *     string: Hexadecimal HMAC-SHA256 digest.
 */
export function hashPii(value: string, secret: string): string {
    return createHmac('sha256', secret).update(value, 'utf8').digest('hex');
}

/**
 * Generates a cryptographically strong URL-safe opaque token.
 *
 * Args:
 *     bytes (number): Random entropy size in bytes (default `32`).
 *
 * Returns:
 *     string: Base64url-encoded random token.
 */
export function generateSecureToken(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
}

/**
 * Generates a numeric one-time passcode using `crypto.randomInt`.
 *
 * Args:
 *     digits (number): OTP length (default `6`, clamped 4–10).
 *
 * Returns:
 *     string: Zero-padded numeric OTP string.
 */
export function generateNumericOtp(digits = 6): string {
    const length = Math.min(Math.max(Math.trunc(digits), 4), 10);
    const max = 10 ** length;
    return randomInt(0, max).toString().padStart(length, '0');
}

/**
 * Normalizes a phone number by stripping spaces, dashes, and parentheses while
 * keeping a leading `+` when present.
 *
 * Args:
 *     raw (string): Raw phone number input.
 *
 * Returns:
 *     string: Normalized phone identifier suitable for hashing.
 */
export function normalizePhone(raw: string): string {
    const trimmed = raw.trim();
    const hasPlus = trimmed.startsWith('+');
    const digits = trimmed.replace(/\D/g, '');
    return hasPlus ? `+${digits}` : digits;
}

/**
 * Masks a phone number to reveal only the last 4 digits in admin views.
 *
 * Args:
 *     phone (string): Normalized phone number.
 *
 * Returns:
 *     string: Masked representation (e.g., `******3210`).
 */
export function maskPhone(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    if (digits.length <= 4) return '*'.repeat(digits.length);
    return `${'*'.repeat(Math.max(digits.length - 4, 4))}${digits.slice(-4)}`;
}
