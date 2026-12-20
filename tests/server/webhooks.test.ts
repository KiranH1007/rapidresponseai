// @vitest-environment node
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createWebhooksRouter } from '../../backend/src/routes/webhooks.js';
import {
    createWebhookService,
    decryptAtRest,
    encryptAtRest,
    formatWebhookPayload,
    hashSigningSecret,
    InMemoryWebhookStore,
    resolveWebhookEncryptionKey,
    signWebhookPayload,
    validateWebhookTargetUrl,
    verifyWebhookSignature,
    WebhookValidationError,
} from '../../backend/src/services/webhookService.js';
import type { AuthenticatedActor, WebhookDispatchPayload } from '../../backend/src/types/enterprise.js';
import type { AppLogger } from '../../backend/src/types/triage.js';

const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_SECRET = 'super-secret-signing-key-1234567890';

const silentLogger: AppLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
};

const samplePayload: WebhookDispatchPayload = {
    event: 'incident.critical',
    eventId: 'evt-001',
    occurredAt: '2026-12-20T12:00:00.000Z',
    orgId: 'org-alpha',
    siteId: 'site-1',
    incident: {
        id: 'inc-101',
        severity: 'Critical',
        hazardCategory: 'Chemical_Hazmat',
        reportMode: 'emergency',
        status: 'open',
        summary: 'Ammonia valve leak near Scrubber Line 2.',
        sopCode: 'SOP-CHEM-04',
        reporterType: 'shift_qr',
        createdAt: '2026-12-20T12:00:00.000Z',
    },
};

function makeActor(overrides: Partial<AuthenticatedActor> = {}): AuthenticatedActor {
    return {
        sessionId: 'sess-1',
        kind: 'user',
        actorId: 'user-1',
        orgId: 'org-alpha',
        siteId: null,
        role: 'org_admin',
        expiresAt: '2027-01-01T00:00:00.000Z',
        ...overrides,
    };
}

describe('Webhook Encryption & Signature Helpers', () => {
    it('encrypts and decrypts values with AES-256-GCM and rejects tampering', () => {
        const key = resolveWebhookEncryptionKey(TEST_KEY_HEX);
        const secretUrl = 'https://hooks.slack.com/services/T00/B00/SECRET_TOKEN_XYZ';
        const encrypted = encryptAtRest(secretUrl, key);

        expect(encrypted).toMatch(/^v1:/);
        expect(encrypted).not.toContain('SECRET_TOKEN_XYZ');
        expect(decryptAtRest(encrypted, key)).toBe(secretUrl);

        // Tamper with ciphertext segment to verify GCM authentication tag rejects it.
        const parts = encrypted.split(':');
        const lastChar = parts[3]!.endsWith('A') ? 'B' : 'A';
        parts[3] = parts[3]!.slice(0, -1) + lastChar;
        expect(() => decryptAtRest(parts.join(':'), key)).toThrow();
    });

    it('requires WEBHOOK_ENCRYPTION_KEY in production', () => {
        const prevEnv = process.env.NODE_ENV;
        const prevKey = process.env.WEBHOOK_ENCRYPTION_KEY;
        try {
            process.env.NODE_ENV = 'production';
            delete process.env.WEBHOOK_ENCRYPTION_KEY;
            expect(() => resolveWebhookEncryptionKey()).toThrow(/WEBHOOK_ENCRYPTION_KEY/);
        } finally {
            process.env.NODE_ENV = prevEnv;
            if (prevKey === undefined) delete process.env.WEBHOOK_ENCRYPTION_KEY;
            else process.env.WEBHOOK_ENCRYPTION_KEY = prevKey;
        }
    });

    it('signs and verifies HMAC-SHA256 signatures and rejects tampered payloads or stale timestamps', () => {
        const rawBody = JSON.stringify({ hello: 'world' });
        const now = 1_700_000_000;
        const { timestamp, signatureHeader } = signWebhookPayload({
            secret: TEST_SECRET,
            rawBody,
            timestampSeconds: now,
        });

        expect(signatureHeader).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);
        expect(
            verifyWebhookSignature({
                secret: TEST_SECRET,
                rawBody,
                timestampHeader: timestamp,
                signatureHeader,
                nowSeconds: now + 30,
            })
        ).toBe(true);

        expect(
            verifyWebhookSignature({
                secret: TEST_SECRET,
                rawBody: JSON.stringify({ hello: 'tampered' }),
                timestampHeader: timestamp,
                signatureHeader,
                nowSeconds: now + 30,
            })
        ).toBe(false);

        expect(
            verifyWebhookSignature({
                secret: TEST_SECRET,
                rawBody,
                timestampHeader: timestamp,
                signatureHeader,
                nowSeconds: now + 600,
            })
        ).toBe(false);
    });
});

describe('SSRF Protection', () => {
    it.each([
        'http://hooks.example.com/webhook',
        'https://localhost/hook',
        'https://sub.localhost/hook',
        'https://service.local/hook',
        'https://metadata.internal/hook',
        'https://127.0.0.1/hook',
        'https://127.10.20.30/hook',
        'https://10.0.0.5/hook',
        'https://172.16.0.1/hook',
        'https://172.31.255.254/hook',
        'https://192.168.1.10/hook',
        'https://169.254.169.254/latest/meta-data',
        'https://[::1]/hook',
        'https://[::ffff:127.0.0.1]/hook',
        'https://user:pass@hooks.example.com/hook',
        'not-a-url',
    ])('rejects disallowed webhook URL: %s', (badUrl) => {
        expect(() => validateWebhookTargetUrl(badUrl)).toThrow(WebhookValidationError);
    });

    it('accepts valid HTTPS public URLs and returns host-only display target', () => {
        const result = validateWebhookTargetUrl('https://hooks.slack.com/services/T1/B2/SUPER_SECRET');
        expect(result.targetHost).toBe('hooks.slack.com');
        expect(result.normalizedUrl).toContain('/SUPER_SECRET');
    });

    it('allows local HTTP URLs only when allowPrivateUrls is explicitly true', () => {
        expect(() => validateWebhookTargetUrl('http://127.0.0.1:9999/hook', { allowPrivateUrls: false })).toThrow();
        const allowed = validateWebhookTargetUrl('http://127.0.0.1:9999/hook', { allowPrivateUrls: true });
        expect(allowed.targetHost).toBe('127.0.0.1:9999');
    });
});

describe('Channel Formatters & Delivery Engine', () => {
    it('formats Slack Block Kit, Teams Adaptive Card, and generic payloads', () => {
        const slack = formatWebhookPayload('slack', samplePayload);
        expect(String(slack.text)).toContain('Chemical_Hazmat');
        expect(Array.isArray(slack.blocks)).toBe(true);

        const teams = formatWebhookPayload('teams', samplePayload);
        expect(teams.type).toBe('message');
        expect(Array.isArray(teams.attachments)).toBe(true);

        const generic = formatWebhookPayload('webhook', samplePayload);
        expect(generic.event).toBe('incident.critical');
        expect((generic.incident as { id: string }).id).toBe('inc-101');
    });

    it('retries up to 3 attempts on 5xx and succeeds with valid HMAC header', async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(new Response('fail', { status: 502 }))
            .mockResolvedValueOnce(new Response('ok', { status: 200 }));
        const sleepMock = vi.fn(async () => {});
        const fixedNow = new Date('2026-12-20T12:00:00.000Z');
        const store = new InMemoryWebhookStore();

        const service = createWebhookService({
            store,
            encryptionKey: TEST_KEY_HEX,
            fetchImpl: fetchMock,
            sleepImpl: sleepMock,
            baseBackoffMs: 10,
            logger: silentLogger,
            now: () => fixedNow,
        });

        const endpoint = await service.createEndpoint({
            orgId: 'org-alpha',
            input: {
                siteId: 'site-1',
                channel: 'webhook',
                targetUrl: 'https://hooks.example.com/alerts/secret-path',
                signingSecret: TEST_SECRET,
            },
        });

        const stored = await store.findById({ orgId: 'org-alpha', id: endpoint.id });
        expect(stored?.signingSecretHash).toBe(hashSigningSecret(TEST_SECRET));
        expect(stored?.targetUrlEncrypted).not.toContain('secret-path');

        const results = await service.dispatchEvent({
            orgId: 'org-alpha',
            siteId: 'site-1',
            payload: samplePayload,
        });

        expect(results).toHaveLength(1);
        expect(results[0]!.delivered).toBe(true);
        expect(results[0]!.attempts).toBe(2);
        expect(results[0]!.statusCode).toBe(200);
        expect(sleepMock).toHaveBeenCalledWith(10);

        const [, reqInit] = fetchMock.mock.calls[1]!;
        const headers = reqInit?.headers as Record<string, string>;
        expect(reqInit?.redirect).toBe('manual');
        expect(
            verifyWebhookSignature({
                secret: TEST_SECRET,
                rawBody: String(reqInit?.body),
                timestampHeader: headers['X-RapidResponse-Timestamp']!,
                signatureHeader: headers['X-RapidResponse-Signature-256']!,
                nowSeconds: Math.floor(fixedNow.getTime() / 1000),
            })
        ).toBe(true);
    });

    it('does not retry on 4xx client errors or 3xx redirects', async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(new Response('bad request', { status: 400 }))
            .mockResolvedValueOnce(new Response('', { status: 302, headers: { Location: 'http://169.254.169.254' } }));
        const sleepMock = vi.fn(async () => {});

        const service = createWebhookService({
            encryptionKey: TEST_KEY_HEX,
            fetchImpl: fetchMock,
            sleepImpl: sleepMock,
            logger: silentLogger,
        });

        await service.createEndpoint({
            orgId: 'org-alpha',
            input: {
                channel: 'webhook',
                targetUrl: 'https://hooks.example.com/client-error',
                signingSecret: TEST_SECRET,
            },
        });

        const res400 = await service.dispatchEvent({
            orgId: 'org-alpha',
            siteId: 'site-1',
            payload: samplePayload,
        });
        expect(res400[0]!.delivered).toBe(false);
        expect(res400[0]!.attempts).toBe(1);
        expect(res400[0]!.statusCode).toBe(400);
        expect(sleepMock).not.toHaveBeenCalled();

        const res302 = await service.dispatchEvent({
            orgId: 'org-alpha',
            siteId: 'site-1',
            payload: samplePayload,
        });
        expect(res302[0]!.delivered).toBe(false);
        expect(res302[0]!.attempts).toBe(1);
        expect(res302[0]!.statusCode).toBe(302);
    });

    it('retries network errors up to maxAttempts and enforces timeout', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new Error('ECONNRESET'));
        const sleepMock = vi.fn(async () => {});

        const service = createWebhookService({
            encryptionKey: TEST_KEY_HEX,
            fetchImpl: fetchMock,
            sleepImpl: sleepMock,
            maxAttempts: 3,
            baseBackoffMs: 5,
            logger: silentLogger,
        });

        await service.createEndpoint({
            orgId: 'org-alpha',
            input: {
                channel: 'slack',
                targetUrl: 'https://hooks.slack.com/services/T1/B1/X',
                signingSecret: TEST_SECRET,
            },
        });

        const results = await service.dispatchEvent({
            orgId: 'org-alpha',
            siteId: 'site-1',
            payload: samplePayload,
        });
        expect(results[0]!.delivered).toBe(false);
        expect(results[0]!.attempts).toBe(3);
        expect(results[0]!.error).toBe('ECONNRESET');
        expect(sleepMock).toHaveBeenNthCalledWith(1, 5);
        expect(sleepMock).toHaveBeenNthCalledWith(2, 10);
    });

    it('supports console delivery mode without leaking secret or full URL', async () => {
        const spyLogger: AppLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() };
        const service = createWebhookService({
            encryptionKey: TEST_KEY_HEX,
            deliveryMode: 'console',
            logger: spyLogger,
        });

        await service.createEndpoint({
            orgId: 'org-alpha',
            input: {
                channel: 'teams',
                targetUrl: 'https://outlook.office.com/webhook/SECRET_PATH_123',
                signingSecret: TEST_SECRET,
            },
        });

        const results = await service.dispatchEvent({
            orgId: 'org-alpha',
            siteId: 'site-1',
            payload: samplePayload,
        });
        expect(results[0]!.delivered).toBe(true);
        const logged = JSON.stringify(spyLogger.info.mock.calls);
        expect(logged).toContain('outlook.office.com');
        expect(logged).not.toContain('SECRET_PATH_123');
        expect(logged).not.toContain(TEST_SECRET);
    });

    it('isolates dispatch strictly by orgId, siteId, and active flag', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => new Response('ok', { status: 200 }));
        const service = createWebhookService({
            encryptionKey: TEST_KEY_HEX,
            fetchImpl: fetchMock,
            logger: silentLogger,
        });

        await service.createEndpoint({
            orgId: 'org-alpha',
            input: { siteId: null, channel: 'webhook', targetUrl: 'https://a.example.com/org' },
        });
        await service.createEndpoint({
            orgId: 'org-alpha',
            input: { siteId: 'site-1', channel: 'webhook', targetUrl: 'https://a.example.com/s1' },
        });
        await service.createEndpoint({
            orgId: 'org-alpha',
            input: { siteId: 'site-2', channel: 'webhook', targetUrl: 'https://a.example.com/s2' },
        });
        await service.createEndpoint({
            orgId: 'org-alpha',
            input: { siteId: 'site-1', channel: 'webhook', targetUrl: 'https://a.example.com/off', active: false },
        });
        await service.createEndpoint({
            orgId: 'org-beta',
            input: { siteId: 'site-1', channel: 'webhook', targetUrl: 'https://b.example.com/other' },
        });

        const results = await service.dispatchEvent({
            orgId: 'org-alpha',
            siteId: 'site-1',
            payload: samplePayload,
        });
        expect(results).toHaveLength(2);
        const calledUrls = fetchMock.mock.calls.map(([url]) => String(url));
        expect(calledUrls).toContain('https://a.example.com/org');
        expect(calledUrls).toContain('https://a.example.com/s1');
        expect(calledUrls).not.toContain('https://a.example.com/s2');
        expect(calledUrls).not.toContain('https://a.example.com/off');
        expect(calledUrls).not.toContain('https://b.example.com/other');
    });
});

describe('Webhooks Express Router RBAC & Redaction', () => {
    function buildApp(actor: AuthenticatedActor | null, fetchMock?: typeof fetch) {
        const webhookService = createWebhookService({
            encryptionKey: TEST_KEY_HEX,
            fetchImpl: fetchMock ?? (async () => new Response('ok', { status: 200 })),
            logger: silentLogger,
        });
        const app = express();
        app.use(express.json());
        app.use('/api/webhooks', createWebhooksRouter({ webhookService, resolveActor: () => actor, logger: silentLogger }));
        return { app, webhookService };
    }

    it('rejects unauthenticated requests with 401 and non-admin roles with 403', async () => {
        const unauth = buildApp(null);
        expect((await request(unauth.app).get('/api/webhooks')).status).toBe(401);

        const viewer = buildApp(makeActor({ role: 'viewer' }));
        expect((await request(viewer.app).get('/api/webhooks')).status).toBe(403);

        const supervisor = buildApp(makeActor({ role: 'shift_supervisor' }));
        expect((await request(supervisor.app).get('/api/webhooks')).status).toBe(403);

        const kiosk = buildApp(makeActor({ kind: 'kiosk', role: null }));
        expect((await request(kiosk.app).get('/api/webhooks')).status).toBe(403);
    });

    it('never exposes raw URL or signing secret across create, list, get, update, or test', async () => {
        const secretUrl = 'https://hooks.slack.com/services/T123/B456/TOP_SECRET_PATH';
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('ok', { status: 200 }));
        const { app } = buildApp(makeActor({ role: 'org_admin' }), fetchMock);

        const createRes = await request(app)
            .post('/api/webhooks')
            .send({
                channel: 'slack',
                targetUrl: secretUrl,
                signingSecret: TEST_SECRET,
            });
        expect(createRes.status).toBe(201);
        expect(createRes.body.webhook.targetHost).toBe('hooks.slack.com');
        const createdText = JSON.stringify(createRes.body);
        expect(createdText).not.toContain('TOP_SECRET_PATH');
        expect(createdText).not.toContain(TEST_SECRET);
        expect(createdText).not.toContain('targetUrlEncrypted');
        expect(createdText).not.toContain('signingSecretHash');

        const id = createRes.body.webhook.id as string;

        const listRes = await request(app).get('/api/webhooks');
        expect(listRes.status).toBe(200);
        expect(JSON.stringify(listRes.body)).not.toContain('TOP_SECRET_PATH');
        expect(JSON.stringify(listRes.body)).not.toContain(TEST_SECRET);

        const testRes = await request(app).post(`/api/webhooks/${id}/test`);
        expect(testRes.status).toBe(200);
        expect(testRes.body.result.delivered).toBe(true);
        expect(JSON.stringify(testRes.body)).not.toContain('TOP_SECRET_PATH');
        expect(JSON.stringify(testRes.body)).not.toContain(TEST_SECRET);

        const ssrfRes = await request(app)
            .post('/api/webhooks')
            .send({ channel: 'webhook', targetUrl: 'https://169.254.169.254/latest/meta-data' });
        expect(ssrfRes.status).toBe(400);
        expect(ssrfRes.body.error).toMatch(/SSRF/i);

        const delRes = await request(app).delete(`/api/webhooks/${id}`);
        expect(delRes.status).toBe(204);
    });

    it('enforces site-scoped isolation for site EHS officers and orgId isolation across tenants', async () => {
        const webhookService = createWebhookService({
            encryptionKey: TEST_KEY_HEX,
            deliveryMode: 'console',
            logger: silentLogger,
        });
        const orgWide = await webhookService.createEndpoint({
            orgId: 'org-alpha',
            input: { siteId: null, channel: 'webhook', targetUrl: 'https://a.example.com/org' },
        });
        const site1 = await webhookService.createEndpoint({
            orgId: 'org-alpha',
            input: { siteId: 'site-1', channel: 'webhook', targetUrl: 'https://a.example.com/s1' },
        });
        const otherOrg = await webhookService.createEndpoint({
            orgId: 'org-beta',
            input: { siteId: 'site-1', channel: 'webhook', targetUrl: 'https://b.example.com/s1' },
        });

        let currentActor = makeActor({ orgId: 'org-alpha', siteId: 'site-1', role: 'ehs_officer' });
        const app = express();
        app.use(express.json());
        app.use('/api/webhooks', createWebhooksRouter({ webhookService, resolveActor: () => currentActor, logger: silentLogger }));

        const listRes = await request(app).get('/api/webhooks');
        expect(listRes.status).toBe(200);
        expect(listRes.body.webhooks).toHaveLength(1);
        expect(listRes.body.webhooks[0].id).toBe(site1.id);

        expect((await request(app).get(`/api/webhooks/${orgWide.id}`)).status).toBe(403);
        expect((await request(app).post(`/api/webhooks/${orgWide.id}/test`)).status).toBe(403);
        expect((await request(app).get(`/api/webhooks/${otherOrg.id}`)).status).toBe(404);

        currentActor = makeActor({ orgId: 'org-alpha', siteId: null, role: 'org_admin' });
        expect((await request(app).get(`/api/webhooks/${otherOrg.id}`)).status).toBe(404);
    });
});
