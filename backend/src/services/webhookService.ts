/**
 * Signed Outbound Webhook Service (Slack, Microsoft Teams & Generic JSON)
 *
 * Implements `WebhookDispatcherPort` with:
 * - AES-256-GCM encryption at rest for target URLs and signing secrets
 * - SHA-256 hashed signing secrets (raw secrets & full URLs never leave service APIs)
 * - Strict SSRF protection blocking loopback, private, link-local, metadata, and non-HTTPS targets
 * - HMAC-SHA256 request signing (`X-RapidResponse-Timestamp`, `X-RapidResponse-Signature-256`)
 * - Bounded timeouts + exponential backoff retry (5xx/network only, never 4xx)
 * - Pluggable `http` / `console` delivery modes for zero-key CI and dev testing
 */

import {
    createCipheriv,
    createDecipheriv,
    createHash,
    createHmac,
    randomBytes,
    randomUUID,
    timingSafeEqual,
} from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { z } from 'zod';
import type {
    WebhookChannel,
    WebhookDeliveryResult,
    WebhookDispatchPayload,
    WebhookDispatcherPort,
    WebhookEndpointRecord,
} from '../types/enterprise.js';
import type { AppLogger } from '../types/triage.js';

export const DEFAULT_WEBHOOK_TIMEOUT_MS = 5000;
export const DEFAULT_WEBHOOK_MAX_ATTEMPTS = 3;
export const DEFAULT_WEBHOOK_BACKOFF_MS = 200;

export const WEBHOOK_CHANNEL_ENUM = z.enum(['slack', 'teams', 'webhook']);

export const createWebhookEndpointSchema = z.object({
    siteId: z.string().trim().min(1).max(128).nullable().optional().default(null),
    channel: WEBHOOK_CHANNEL_ENUM,
    targetUrl: z.string().trim().min(8).max(2048),
    signingSecret: z.string().min(16, 'Signing secret must be at least 16 characters').max(256).optional(),
    active: z.boolean().optional().default(true),
});

export const updateWebhookEndpointSchema = z
    .object({
        siteId: z.string().trim().min(1).max(128).nullable().optional(),
        channel: WEBHOOK_CHANNEL_ENUM.optional(),
        targetUrl: z.string().trim().min(8).max(2048).optional(),
        signingSecret: z.string().min(16, 'Signing secret must be at least 16 characters').max(256).optional(),
        active: z.boolean().optional(),
    })
    .refine(
        (data) =>
            data.siteId !== undefined ||
            data.channel !== undefined ||
            data.targetUrl !== undefined ||
            data.signingSecret !== undefined ||
            data.active !== undefined,
        { message: 'At least one field must be provided for update' }
    );

export type CreateWebhookEndpointInput = z.input<typeof createWebhookEndpointSchema>;
export type UpdateWebhookEndpointInput = z.infer<typeof updateWebhookEndpointSchema>;

// ─── Domain Errors ───────────────────────────────────────────────────────────

export class WebhookServiceError extends Error {
    public readonly statusCode: number;

    constructor(message: string, statusCode: number) {
        super(message);
        this.name = this.constructor.name;
        this.statusCode = statusCode;
    }
}

export class WebhookNotFoundError extends WebhookServiceError {
    constructor(message = 'Webhook endpoint not found') {
        super(message, 404);
    }
}

export class WebhookValidationError extends WebhookServiceError {
    constructor(message: string) {
        super(message, 400);
    }
}

// ─── Encryption & Signing Helpers ────────────────────────────────────────────

let cachedDevEncryptionKey: Buffer | null = null;

/**
 * Resolves the 32-byte AES-256-GCM key from `WEBHOOK_ENCRYPTION_KEY`.
 * In non-production environments without an explicit key, generates a process-ephemeral
 * random key so local dev and tests never fall back to a hardcoded static secret.
 *
 * Args:
 *     explicitKey (string | undefined): Optional key override for isolated tests.
 *
 * Returns:
 *     Buffer: Exactly 32 key bytes for AES-256-GCM.
 *
 * Raises:
 *     Error: In production when `WEBHOOK_ENCRYPTION_KEY` is missing.
 */
export function resolveWebhookEncryptionKey(explicitKey?: string): Buffer {
    const raw = explicitKey ?? process.env.WEBHOOK_ENCRYPTION_KEY;
    if (raw && raw.trim().length > 0) {
        const trimmed = raw.trim();
        if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
            return Buffer.from(trimmed, 'hex');
        }
        const maybeBase64 = Buffer.from(trimmed, 'base64');
        if (maybeBase64.length === 32 && trimmed.length >= 43) {
            return maybeBase64;
        }
        return createHash('sha256').update(trimmed, 'utf8').digest();
    }

    if (process.env.NODE_ENV === 'production') {
        throw new Error('WEBHOOK_ENCRYPTION_KEY is required in production');
    }

    if (!cachedDevEncryptionKey) {
        cachedDevEncryptionKey = randomBytes(32);
    }
    return cachedDevEncryptionKey;
}

/**
 * Encrypts a UTF-8 secret or target URL using AES-256-GCM.
 *
 * Args:
 *     plaintext (string): Sensitive value to encrypt at rest.
 *     key (Buffer): 32-byte AES-256 key.
 *
 * Returns:
 *     string: Versioned ciphertext envelope `v1:<iv>:<tag>:<ciphertext>`.
 */
export function encryptAtRest(plaintext: string, key: Buffer): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `v1:${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

/**
 * Decrypts a versioned AES-256-GCM envelope.
 *
 * Args:
 *     envelope (string): Value produced by `encryptAtRest`.
 *     key (Buffer): 32-byte AES-256 key matching encryption.
 *
 * Returns:
 *     string: Decrypted plaintext string.
 */
export function decryptAtRest(envelope: string, key: Buffer): string {
    const parts = envelope.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') {
        throw new Error('Invalid encrypted webhook envelope format');
    }
    const iv = Buffer.from(parts[1]!, 'base64url');
    const authTag = Buffer.from(parts[2]!, 'base64url');
    const ciphertext = Buffer.from(parts[3]!, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/**
 * Computes a one-way SHA-256 hex hash of a webhook signing secret for safe storage.
 */
export function hashSigningSecret(secret: string): string {
    return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/**
 * Computes the HMAC-SHA256 webhook signature header value (`t=<ts>,v1=<hex>`).
 *
 * Args:
 *     params ({ secret, rawBody, timestampSeconds }): Signing inputs.
 *
 * Returns:
 *     { timestamp: string; signatureHeader: string; signatureHex: string }
 */
export function signWebhookPayload({
    secret,
    rawBody,
    timestampSeconds = Math.floor(Date.now() / 1000),
}: {
    secret: string;
    rawBody: string;
    timestampSeconds?: number;
}): { timestamp: string; signatureHeader: string; signatureHex: string } {
    const timestamp = String(timestampSeconds);
    const signedContent = `${timestamp}.${rawBody}`;
    const signatureHex = createHmac('sha256', secret).update(signedContent, 'utf8').digest('hex');
    return {
        timestamp,
        signatureHex,
        signatureHeader: `t=${timestamp},v1=${signatureHex}`,
    };
}

/**
 * Constant-time verification helper for inbound receivers and automated tests.
 */
export function verifyWebhookSignature({
    secret,
    rawBody,
    timestampHeader,
    signatureHeader,
    toleranceSeconds = 300,
    nowSeconds = Math.floor(Date.now() / 1000),
}: {
    secret: string;
    rawBody: string;
    timestampHeader: string;
    signatureHeader: string;
    toleranceSeconds?: number;
    nowSeconds?: number;
}): boolean {
    const ts = Number(timestampHeader);
    if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) {
        return false;
    }
    const match = signatureHeader.match(/^t=(\d+),v1=([0-9a-f]{64})$/i);
    if (!match || match[1] !== timestampHeader) {
        return false;
    }
    const expected = signWebhookPayload({ secret, rawBody, timestampSeconds: ts }).signatureHex;
    const providedBuf = Buffer.from(match[2]!.toLowerCase(), 'hex');
    const expectedBuf = Buffer.from(expected, 'hex');
    if (providedBuf.length !== expectedBuf.length) {
        return false;
    }
    return timingSafeEqual(providedBuf, expectedBuf);
}

// ─── SSRF Validation ─────────────────────────────────────────────────────────

function isPrivateOrReservedIpv4(ip: string): boolean {
    const octets = ip.split('.').map(Number);
    if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
        return true;
    }
    const [a, b] = octets as [number, number, number, number];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
}

function isPrivateOrReservedIpv6(rawIp: string): boolean {
    const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, '');
    if (ip === '::1' || ip === '::' || ip === '0:0:0:0:0:0:0:1' || ip === '0:0:0:0:0:0:0:0') {
        return true;
    }
    // Check IPv4-mapped IPv6 addresses such as ::ffff:127.0.0.1 or ::ffff:7f00:1.
    const mappedDotted = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mappedDotted) {
        return isPrivateOrReservedIpv4(mappedDotted[1]!);
    }
    const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
        const hi = parseInt(mappedHex[1]!, 16);
        const lo = parseInt(mappedHex[2]!, 16);
        const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIpv4(dotted);
    }
    // Unique local (fc00::/7) and link-local (fe80::/10) prefixes.
    const firstHextet = ip.split(':')[0] ?? '';
    if (/^f[cd][0-9a-f]{2}$/.test(firstHextet) || /^fe[89ab][0-9a-f]$/.test(firstHextet)) {
        return true;
    }
    return false;
}

/**
 * Validates an outbound webhook target URL against protocol and SSRF rules.
 *
 * Args:
 *     rawUrl (string): Candidate webhook URL.
 *     options ({ allowPrivateUrls?: boolean }): Allow HTTP/private addresses only in explicit local tests.
 *
 * Returns:
 *     { normalizedUrl: string; targetHost: string }: Safe normalized URL and redacted host-only label.
 *
 * Raises:
 *     WebhookValidationError: On malformed URL, disallowed protocol, embedded credentials, or private/loopback target.
 */
export function validateWebhookTargetUrl(
    rawUrl: string,
    options: { allowPrivateUrls?: boolean } = {}
): { normalizedUrl: string; targetHost: string } {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        throw new WebhookValidationError('Invalid webhook target URL');
    }

    if (parsed.username || parsed.password) {
        throw new WebhookValidationError('Webhook target URL must not include embedded credentials');
    }

    const allowPrivate = Boolean(options.allowPrivateUrls);
    if (parsed.protocol !== 'https:' && !(allowPrivate && parsed.protocol === 'http:')) {
        throw new WebhookValidationError('Webhook target URL must use HTTPS');
    }

    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!hostname) {
        throw new WebhookValidationError('Webhook target URL must include a hostname');
    }

    if (!allowPrivate) {
        if (
            hostname === 'localhost' ||
            hostname.endsWith('.localhost') ||
            hostname.endsWith('.local') ||
            hostname.endsWith('.internal')
        ) {
            throw new WebhookValidationError('Webhook target host is not allowed (SSRF protection)');
        }

        const ipVersion = isIP(hostname);
        if (ipVersion === 4 && isPrivateOrReservedIpv4(hostname)) {
            throw new WebhookValidationError('Webhook target IP address is not allowed (SSRF protection)');
        }
        if (ipVersion === 6 && isPrivateOrReservedIpv6(hostname)) {
            throw new WebhookValidationError('Webhook target IPv6 address is not allowed (SSRF protection)');
        }
    }

    return {
        normalizedUrl: parsed.toString(),
        targetHost: parsed.host.toLowerCase(),
    };
}

/**
 * Resolves a hostname via DNS and verifies every returned IP is public/non-reserved
 * to defend against DNS rebinding attacks pointing public domains at internal IPs.
 *
 * Args:
 *     rawUrl (string): Validated destination URL.
 *     resolver (typeof dnsLookup): DNS lookup function (injectable for deterministic tests).
 *
 * Raises:
 *     WebhookValidationError: If any resolved address is private, loopback, or link-local.
 */
export async function assertHostnameResolvesPublic(
    rawUrl: string,
    resolver: typeof dnsLookup = dnsLookup
): Promise<void> {
    const parsed = new URL(rawUrl);
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!hostname || isIP(hostname) !== 0) {
        return;
    }
    const records = await resolver(hostname, { all: true });
    for (const record of records) {
        if (record.family === 4 && isPrivateOrReservedIpv4(record.address)) {
            throw new WebhookValidationError('Webhook host resolves to a disallowed private IPv4 address');
        }
        if (record.family === 6 && isPrivateOrReservedIpv6(record.address)) {
            throw new WebhookValidationError('Webhook host resolves to a disallowed private IPv6 address');
        }
    }
}

// ─── Channel Payload Formatters ──────────────────────────────────────────────

/**
 * Formats an event payload for Slack, Microsoft Teams, or generic JSON webhooks.
 *
 * Args:
 *     channel (WebhookChannel): Destination channel format.
 *     payload (WebhookDispatchPayload): Normalized incident/test event payload.
 *
 * Returns:
 *     Record<string, unknown>: Serialized JSON payload matching destination expectations.
 */
export function formatWebhookPayload(
    channel: WebhookChannel,
    payload: WebhookDispatchPayload
): Record<string, unknown> {
    const { incident } = payload;
    const headline = `[${incident.severity}] ${payload.event} — ${incident.hazardCategory}`;

    if (channel === 'slack') {
        return {
            text: `${headline}: ${incident.summary}`,
            blocks: [
                {
                    type: 'header',
                    text: { type: 'plain_text', text: headline.slice(0, 150) },
                },
                {
                    type: 'section',
                    fields: [
                        { type: 'mrkdwn', text: `*Severity:*\n${incident.severity}` },
                        { type: 'mrkdwn', text: `*Hazard:*\n${incident.hazardCategory}` },
                        { type: 'mrkdwn', text: `*Status:*\n${incident.status}` },
                        { type: 'mrkdwn', text: `*SOP:*\n${incident.sopCode ?? 'N/A'}` },
                    ],
                },
                {
                    type: 'section',
                    text: { type: 'mrkdwn', text: incident.summary },
                },
                {
                    type: 'context',
                    elements: [
                        {
                            type: 'mrkdwn',
                            text: `Org: \`${payload.orgId}\` | Site: \`${payload.siteId}\` | Incident: \`${incident.id}\` | Event: \`${payload.eventId}\``,
                        },
                    ],
                },
            ],
        };
    }

    if (channel === 'teams') {
        return {
            type: 'message',
            attachments: [
                {
                    contentType: 'application/vnd.microsoft.card.adaptive',
                    content: {
                        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
                        type: 'AdaptiveCard',
                        version: '1.4',
                        body: [
                            { type: 'TextBlock', size: 'Medium', weight: 'Bolder', text: headline, wrap: true },
                            { type: 'TextBlock', text: incident.summary, wrap: true },
                            {
                                type: 'FactSet',
                                facts: [
                                    { title: 'Severity', value: incident.severity },
                                    { title: 'Hazard', value: incident.hazardCategory },
                                    { title: 'Status', value: incident.status },
                                    { title: 'SOP', value: incident.sopCode ?? 'N/A' },
                                    { title: 'Site', value: payload.siteId },
                                    { title: 'Incident ID', value: incident.id },
                                ],
                            },
                        ],
                    },
                },
            ],
        };
    }

    return {
        event: payload.event,
        eventId: payload.eventId,
        occurredAt: payload.occurredAt,
        orgId: payload.orgId,
        siteId: payload.siteId,
        incident: payload.incident,
    };
}

// ─── Storage Port & In-Memory Store ──────────────────────────────────────────

export interface StoredWebhookEndpoint extends WebhookEndpointRecord {
    targetUrlEncrypted: string;
    signingSecretHash: string;
    signingSecretEncrypted: string;
}

export interface WebhookStore {
    list(params: { orgId: string; siteId?: string | null; activeOnly?: boolean }): Promise<StoredWebhookEndpoint[]>;
    findById(params: { orgId: string; id: string }): Promise<StoredWebhookEndpoint | null>;
    create(record: StoredWebhookEndpoint): Promise<StoredWebhookEndpoint>;
    update(params: {
        orgId: string;
        id: string;
        patch: Partial<
            Pick<
                StoredWebhookEndpoint,
                | 'siteId'
                | 'channel'
                | 'targetHost'
                | 'targetUrlEncrypted'
                | 'signingSecretHash'
                | 'signingSecretEncrypted'
                | 'active'
            >
        >;
    }): Promise<StoredWebhookEndpoint | null>;
    delete(params: { orgId: string; id: string }): Promise<boolean>;
}

/**
 * Strips encrypted target URLs and signing secret fields before returning records to callers.
 */
export function toPublicWebhookEndpoint(record: StoredWebhookEndpoint): WebhookEndpointRecord {
    return {
        id: record.id,
        orgId: record.orgId,
        siteId: record.siteId,
        channel: record.channel,
        targetHost: record.targetHost,
        active: record.active,
        createdAt: record.createdAt,
    };
}

export class InMemoryWebhookStore implements WebhookStore {
    private readonly records = new Map<string, StoredWebhookEndpoint>();

    async list({
        orgId,
        siteId,
        activeOnly = false,
    }: {
        orgId: string;
        siteId?: string | null;
        activeOnly?: boolean;
    }): Promise<StoredWebhookEndpoint[]> {
        const results: StoredWebhookEndpoint[] = [];
        for (const record of this.records.values()) {
            if (record.orgId !== orgId) continue;
            if (activeOnly && !record.active) continue;
            if (siteId !== undefined) {
                if (siteId === null) {
                    if (record.siteId !== null) continue;
                } else if (record.siteId !== null && record.siteId !== siteId) {
                    continue;
                }
            }
            results.push({ ...record });
        }
        return results;
    }

    async findById({ orgId, id }: { orgId: string; id: string }): Promise<StoredWebhookEndpoint | null> {
        const found = this.records.get(id);
        if (!found || found.orgId !== orgId) return null;
        return { ...found };
    }

    async create(record: StoredWebhookEndpoint): Promise<StoredWebhookEndpoint> {
        const clone: StoredWebhookEndpoint = { ...record };
        this.records.set(clone.id, clone);
        return { ...clone };
    }

    async update({
        orgId,
        id,
        patch,
    }: {
        orgId: string;
        id: string;
        patch: Partial<
            Pick<
                StoredWebhookEndpoint,
                | 'siteId'
                | 'channel'
                | 'targetHost'
                | 'targetUrlEncrypted'
                | 'signingSecretHash'
                | 'signingSecretEncrypted'
                | 'active'
            >
        >;
    }): Promise<StoredWebhookEndpoint | null> {
        const existing = this.records.get(id);
        if (!existing || existing.orgId !== orgId) return null;
        const updated: StoredWebhookEndpoint = { ...existing, ...patch };
        this.records.set(id, updated);
        return { ...updated };
    }

    async delete({ orgId, id }: { orgId: string; id: string }): Promise<boolean> {
        const existing = this.records.get(id);
        if (!existing || existing.orgId !== orgId) return false;
        return this.records.delete(id);
    }
}

// ─── Webhook Service Implementation ──────────────────────────────────────────

export interface WebhookServiceOptions {
    store?: WebhookStore;
    encryptionKey?: string;
    allowPrivateUrls?: boolean;
    timeoutMs?: number;
    maxAttempts?: number;
    baseBackoffMs?: number;
    deliveryMode?: 'http' | 'console';
    fetchImpl?: typeof fetch;
    sleepImpl?: (ms: number) => Promise<void>;
    logger?: AppLogger;
    now?: () => Date;
}

const defaultLogger: AppLogger = {
    info: (obj, msg) => console.info(JSON.stringify({ level: 'info', msg, ...obj })),
    warn: (obj, msg) => console.warn(JSON.stringify({ level: 'warn', msg, ...obj })),
    error: (obj, msg) => console.error(JSON.stringify({ level: 'error', msg, ...obj })),
    fatal: (obj, msg) => console.error(JSON.stringify({ level: 'fatal', msg, ...obj })),
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Multi-tenant outbound webhook manager & dispatcher implementing `WebhookDispatcherPort`.
 */
export class WebhookService implements WebhookDispatcherPort {
    private readonly store: WebhookStore;
    private readonly encryptionKey: Buffer;
    private readonly allowPrivateUrls: boolean;
    private readonly timeoutMs: number;
    private readonly maxAttempts: number;
    private readonly baseBackoffMs: number;
    private readonly deliveryMode: 'http' | 'console';
    private readonly fetchImpl: typeof fetch;
    private readonly sleepImpl: (ms: number) => Promise<void>;
    private readonly logger: AppLogger;
    private readonly now: () => Date;

    constructor(options: WebhookServiceOptions = {}) {
        this.store = options.store ?? new InMemoryWebhookStore();
        this.encryptionKey = resolveWebhookEncryptionKey(options.encryptionKey);
        this.allowPrivateUrls = options.allowPrivateUrls ?? false;
        this.timeoutMs = options.timeoutMs ?? Number(process.env.WEBHOOK_TIMEOUT_MS || DEFAULT_WEBHOOK_TIMEOUT_MS);
        this.maxAttempts = options.maxAttempts ?? DEFAULT_WEBHOOK_MAX_ATTEMPTS;
        this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_WEBHOOK_BACKOFF_MS;
        this.deliveryMode =
            options.deliveryMode ??
            (process.env.WEBHOOK_DELIVERY_MODE === 'console' ? 'console' : 'http');
        this.fetchImpl = options.fetchImpl ?? fetch;
        this.sleepImpl = options.sleepImpl ?? defaultSleep;
        this.logger = options.logger ?? defaultLogger;
        this.now = options.now ?? (() => new Date());
    }

    /**
     * Lists public webhook endpoint projections scoped to `orgId` (never exposing URLs or secrets).
     */
    async listEndpoints(params: { orgId: string; siteId?: string | null }): Promise<WebhookEndpointRecord[]> {
        const records = await this.store.list({ orgId: params.orgId, siteId: params.siteId });
        return records.map(toPublicWebhookEndpoint);
    }

    /**
     * Retrieves a single public webhook endpoint projection scoped to `orgId`.
     */
    async getEndpoint(params: { orgId: string; id: string }): Promise<WebhookEndpointRecord> {
        const record = await this.store.findById(params);
        if (!record) {
            throw new WebhookNotFoundError();
        }
        return toPublicWebhookEndpoint(record);
    }

    /**
     * Registers a new webhook endpoint after SSRF validation, encrypting its URL and
     * signing secret at rest and storing a SHA-256 hash of the secret.
     */
    async createEndpoint(params: {
        orgId: string;
        input: CreateWebhookEndpointInput;
    }): Promise<WebhookEndpointRecord> {
        const parsed = createWebhookEndpointSchema.safeParse(params.input);
        if (!parsed.success) {
            const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
            throw new WebhookValidationError(msg);
        }

        const data = parsed.data;
        const { normalizedUrl, targetHost } = validateWebhookTargetUrl(data.targetUrl, {
            allowPrivateUrls: this.allowPrivateUrls,
        });
        const rawSecret = data.signingSecret ?? randomBytes(32).toString('hex');

        const record: StoredWebhookEndpoint = {
            id: randomUUID(),
            orgId: params.orgId,
            siteId: data.siteId ?? null,
            channel: data.channel,
            targetHost,
            targetUrlEncrypted: encryptAtRest(normalizedUrl, this.encryptionKey),
            signingSecretHash: hashSigningSecret(rawSecret),
            signingSecretEncrypted: encryptAtRest(rawSecret, this.encryptionKey),
            active: data.active,
            createdAt: this.now().toISOString(),
        };

        const saved = await this.store.create(record);
        return toPublicWebhookEndpoint(saved);
    }

    /**
     * Updates an existing webhook endpoint scoped to `orgId`.
     */
    async updateEndpoint(params: {
        orgId: string;
        id: string;
        input: UpdateWebhookEndpointInput;
    }): Promise<WebhookEndpointRecord> {
        const parsed = updateWebhookEndpointSchema.safeParse(params.input);
        if (!parsed.success) {
            const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
            throw new WebhookValidationError(msg);
        }

        const existing = await this.store.findById({ orgId: params.orgId, id: params.id });
        if (!existing) {
            throw new WebhookNotFoundError();
        }

        const patch: Parameters<WebhookStore['update']>[0]['patch'] = {};
        if (parsed.data.siteId !== undefined) patch.siteId = parsed.data.siteId;
        if (parsed.data.channel !== undefined) patch.channel = parsed.data.channel;
        if (parsed.data.active !== undefined) patch.active = parsed.data.active;

        if (parsed.data.targetUrl !== undefined) {
            const { normalizedUrl, targetHost } = validateWebhookTargetUrl(parsed.data.targetUrl, {
                allowPrivateUrls: this.allowPrivateUrls,
            });
            patch.targetHost = targetHost;
            patch.targetUrlEncrypted = encryptAtRest(normalizedUrl, this.encryptionKey);
        }

        if (parsed.data.signingSecret !== undefined) {
            patch.signingSecretHash = hashSigningSecret(parsed.data.signingSecret);
            patch.signingSecretEncrypted = encryptAtRest(parsed.data.signingSecret, this.encryptionKey);
        }

        const updated = await this.store.update({ orgId: params.orgId, id: params.id, patch });
        if (!updated) {
            throw new WebhookNotFoundError();
        }
        return toPublicWebhookEndpoint(updated);
    }

    /**
     * Deletes a webhook endpoint scoped to `orgId`.
     */
    async deleteEndpoint(params: { orgId: string; id: string }): Promise<void> {
        const deleted = await this.store.delete(params);
        if (!deleted) {
            throw new WebhookNotFoundError();
        }
    }

    /**
     * Dispatches an incident/test event to all active endpoints matching `orgId` and `siteId`
     * (including org-wide endpoints with `siteId === null`).
     */
    async dispatchEvent(params: {
        orgId: string;
        siteId: string;
        payload: WebhookDispatchPayload;
    }): Promise<WebhookDeliveryResult[]> {
        const endpoints = await this.store.list({
            orgId: params.orgId,
            siteId: params.siteId,
            activeOnly: true,
        });

        return Promise.all(endpoints.map((endpoint) => this.deliverToEndpoint(endpoint, params.payload)));
    }

    /**
     * Sends a signed synthetic `webhook.test` event to a single endpoint owned by `orgId`.
     */
    async sendTestEvent(params: {
        orgId: string;
        endpointId: string;
        siteId?: string;
    }): Promise<WebhookDeliveryResult> {
        const endpoint = await this.store.findById({ orgId: params.orgId, id: params.endpointId });
        if (!endpoint) {
            throw new WebhookNotFoundError();
        }

        const timestamp = this.now().toISOString();
        const payload: WebhookDispatchPayload = {
            event: 'webhook.test',
            eventId: randomUUID(),
            occurredAt: timestamp,
            orgId: endpoint.orgId,
            siteId: params.siteId ?? endpoint.siteId ?? 'org-wide',
            incident: {
                id: 'test-incident-0000',
                severity: 'Moderate',
                hazardCategory: 'General',
                reportMode: 'near_miss',
                status: 'open',
                summary: 'Synthetic Rapid Response AI webhook connectivity check.',
                sopCode: null,
                reporterType: 'user',
                createdAt: timestamp,
            },
        };

        return this.deliverToEndpoint(endpoint, payload);
    }

    private async deliverToEndpoint(
        endpoint: StoredWebhookEndpoint,
        payload: WebhookDispatchPayload
    ): Promise<WebhookDeliveryResult> {
        const startedAt = Date.now();
        const formatted = formatWebhookPayload(endpoint.channel, payload);
        const rawBody = JSON.stringify(formatted);

        let targetUrl: string;
        let signingSecret: string;
        try {
            targetUrl = decryptAtRest(endpoint.targetUrlEncrypted, this.encryptionKey);
            signingSecret = decryptAtRest(endpoint.signingSecretEncrypted, this.encryptionKey);
            // Re-validate before outbound delivery as defense in depth against tampered store records.
            validateWebhookTargetUrl(targetUrl, { allowPrivateUrls: this.allowPrivateUrls });
        } catch (err) {
            const errorMsg = err instanceof Error ? err.message : 'Failed to prepare webhook target';
            return {
                endpointId: endpoint.id,
                channel: endpoint.channel,
                delivered: false,
                statusCode: null,
                attempts: 0,
                latencyMs: Date.now() - startedAt,
                error: errorMsg,
            };
        }

        if (this.deliveryMode === 'console') {
            this.logger.info(
                {
                    action: 'webhook_console_delivery',
                    endpointId: endpoint.id,
                    orgId: endpoint.orgId,
                    channel: endpoint.channel,
                    targetHost: endpoint.targetHost,
                    event: payload.event,
                    eventId: payload.eventId,
                },
                'Webhook delivered in console mode'
            );
            return {
                endpointId: endpoint.id,
                channel: endpoint.channel,
                delivered: true,
                statusCode: 200,
                attempts: 1,
                latencyMs: Date.now() - startedAt,
            };
        }

        if (!this.allowPrivateUrls && this.fetchImpl === globalThis.fetch) {
            try {
                await assertHostnameResolvesPublic(targetUrl);
            } catch (err) {
                return {
                    endpointId: endpoint.id,
                    channel: endpoint.channel,
                    delivered: false,
                    statusCode: null,
                    attempts: 0,
                    latencyMs: Date.now() - startedAt,
                    error: err instanceof Error ? err.message : 'DNS SSRF check failed',
                };
            }
        }

        let lastStatus: number | null = null;
        let lastError: string | undefined;

        for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
            const { timestamp, signatureHeader } = signWebhookPayload({
                secret: signingSecret,
                rawBody,
                timestampSeconds: Math.floor(this.now().getTime() / 1000),
            });

            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), this.timeoutMs);

            try {
                const response = await this.fetchImpl(targetUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-RapidResponse-Event': payload.event,
                        'X-RapidResponse-Event-Id': payload.eventId,
                        'X-RapidResponse-Timestamp': timestamp,
                        'X-RapidResponse-Signature-256': signatureHeader,
                    },
                    body: rawBody,
                    // Block 3xx redirects so a remote host cannot bounce deliveries to internal metadata IPs.
                    redirect: 'manual',
                    signal: controller.signal,
                });

                lastStatus = response.status;

                if (response.status >= 200 && response.status < 300) {
                    return {
                        endpointId: endpoint.id,
                        channel: endpoint.channel,
                        delivered: true,
                        statusCode: response.status,
                        attempts: attempt,
                        latencyMs: Date.now() - startedAt,
                    };
                }

                // Never retry 3xx redirects or 4xx client errors — they are non-transient.
                if (response.status >= 300 && response.status < 500) {
                    return {
                        endpointId: endpoint.id,
                        channel: endpoint.channel,
                        delivered: false,
                        statusCode: response.status,
                        attempts: attempt,
                        latencyMs: Date.now() - startedAt,
                        error: `Webhook rejected with HTTP ${response.status}`,
                    };
                }

                lastError = `Webhook server error HTTP ${response.status}`;
            } catch (err) {
                const isAbort = err instanceof Error && err.name === 'AbortError';
                lastStatus = null;
                lastError = isAbort
                    ? `Webhook delivery timed out after ${this.timeoutMs}ms`
                    : (err instanceof Error ? err.message : 'Webhook network error');
            } finally {
                clearTimeout(timer);
            }

            if (attempt < this.maxAttempts && this.baseBackoffMs > 0) {
                const delayMs = this.baseBackoffMs * 2 ** (attempt - 1);
                await this.sleepImpl(delayMs);
            }
        }

        this.logger.warn(
            {
                action: 'webhook_delivery_failed',
                endpointId: endpoint.id,
                orgId: endpoint.orgId,
                channel: endpoint.channel,
                targetHost: endpoint.targetHost,
                event: payload.event,
                attempts: this.maxAttempts,
                statusCode: lastStatus,
            },
            'Webhook delivery failed after retries'
        );

        return {
            endpointId: endpoint.id,
            channel: endpoint.channel,
            delivered: false,
            statusCode: lastStatus,
            attempts: this.maxAttempts,
            latencyMs: Date.now() - startedAt,
            error: lastError ?? 'Webhook delivery failed',
        };
    }
}

/**
 * Factory creating a `WebhookService` instance with safe defaults.
 */
export function createWebhookService(options: WebhookServiceOptions = {}): WebhookService {
    return new WebhookService(options);
}
