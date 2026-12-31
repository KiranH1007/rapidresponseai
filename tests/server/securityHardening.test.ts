// @vitest-environment node
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../backend/src/app.js';
import { createEnterpriseBootstrap } from '../../backend/src/enterpriseBootstrap.js';
import { createAuthRouter } from '../../backend/src/routes/auth.js';
import { createInMemoryRepository } from '../../backend/src/db/inMemoryRepository.js';
import { hashSecret } from '../../backend/src/auth/password.js';
import { mintShiftQrToken } from '../../backend/src/auth/shiftQr.js';
import { assertHostnameResolvesPublic } from '../../backend/src/services/webhookService.js';
import type { SsoProviderPort } from '../../backend/src/types/enterprise.js';
import type { AIProvider } from '../../backend/src/types/triage.js';

const sampleLocation = { latitude: 12.9716, longitude: 77.5946 };

describe('Security & Pilot Hardening', () => {
    it('blocks unauthenticated /api/analyze and /api/chat when REQUIRE_TRIAGE_AUTH is enabled', async () => {
        const mockAi: AIProvider = {
            name: 'mock-ai',
            analyzeEmergency: vi.fn(),
            createChatSession: vi.fn(),
        };
        const bootstrap = createEnterpriseBootstrap({
            cookieOptions: { secure: false },
            webhookDeliveryMode: 'console',
            requireTriageAuth: true,
        });
        const app = createApp({
            aiService: mockAi,
            enableRateLimit: false,
            staticDir: false,
            enterprise: bootstrap.hooks,
        });

        const analyzeRes = await request(app)
            .post('/api/analyze')
            .send({ description: 'Smoke coming from electrical panel in bay 3', location: sampleLocation });
        expect(analyzeRes.status).toBe(401);
        expect(mockAi.analyzeEmergency).not.toHaveBeenCalled();

        const chatRes = await request(app)
            .post('/api/chat')
            .send({ message: 'Should we evacuate?', aiHistory: [], location: sampleLocation });
        expect(chatRes.status).toBe(401);
        expect(mockAi.createChatSession).not.toHaveBeenCalled();
    });

    it('resolves tenant SOP and dispatches webhook inside POST /api/analyze for authenticated sessions', async () => {
        const mockAi: AIProvider = {
            name: 'mock-ai',
            analyzeEmergency: vi.fn().mockResolvedValue({
                severity: 'Critical',
                summary: 'Ammonia gas leak in cold storage bay.',
                actionList: ['Evacuate upwind'],
                doNotDo: ['Do not enter without SCBA'],
                resourceType: 'Fire_Rescue',
                confidence: 'high',
                hazardCategory: 'Chemical_Hazmat',
            }),
            createChatSession: vi.fn(),
        };
        const bootstrap = createEnterpriseBootstrap({
            cookieOptions: { secure: false },
            webhookDeliveryMode: 'console',
            requireTriageAuth: true,
        });
        const dispatchSpy = vi.spyOn(bootstrap.hooks.webhookDispatcher!, 'dispatchEvent');
        const app = createApp({
            aiService: mockAi,
            enableRateLimit: false,
            staticDir: false,
            enterprise: bootstrap.hooks,
        });
        const agent = request.agent(app);

        const signup = await agent.post('/api/auth/signup').send({
            email: 'ehs@plant.test',
            password: 'StrongPassword!123',
            orgName: 'Plant Test Org',
            site: {
                name: 'Bay 1',
                lat: sampleLocation.latitude,
                lng: sampleLocation.longitude,
                shiftPin: '4829',
            },
        });
        expect(signup.status).toBe(201);

        const sop = await agent.post('/api/sops').send({
            hazardCategory: 'Chemical_Hazmat',
            code: 'SOP-CUSTOM-CHEM',
            title: 'Custom Ammonia Protocol',
            directive: 'Open roof louver and trigger deluge shower.',
        });
        expect(sop.status).toBe(201);

        const analyzeRes = await agent
            .post('/api/analyze')
            .send({ description: 'Ammonia gas leak detected in bay 1', location: sampleLocation });
        expect(analyzeRes.status).toBe(200);
        expect(analyzeRes.body.analysis.sopReference.code).toBe('SOP-CUSTOM-CHEM');
        expect(dispatchSpy).toHaveBeenCalledTimes(1);
    });

    it('locks out Shift QR PIN verification after 10 wrong attempts per site', async () => {
        const repo = createInMemoryRepository();
        const org = await repo.createOrg({ name: 'Lockout Org', industry: 'manufacturing', planTier: 'trial', retentionDays: 30 });
        const site = await repo.createSite({
            orgId: org.id,
            name: 'Plant Lock',
            lat: 12.9716,
            lng: 77.5946,
            geofenceRadiusM: 500,
            emergencyNumber: '112',
            shiftPinHash: await hashSecret('2468'),
        });
        const masterSecret = 'a'.repeat(32);
        const qr = mintShiftQrToken({
            masterSecret,
            orgId: org.id,
            siteId: site.id,
            secretVersion: site.qrSecretVersion,
            shiftLabel: 'Shift A',
        });

        const app = createApp({
            aiService: null,
            enableRateLimit: false,
            staticDir: false,
            enterprise: {
                routes: {
                    auth: createAuthRouter({
                        repo,
                        shiftQrSecret: masterSecret,
                        piiHashSecret: 'b'.repeat(32),
                        cookieOptions: { secure: false },
                    }),
                },
            },
        });

        for (let i = 0; i < 9; i++) {
            const fail = await request(app)
                .post('/api/auth/shift-qr/verify')
                .send({ token: qr.token, pin: '0000', lat: 12.9716, lng: 77.5946 });
            expect(fail.status).toBe(401);
        }
        const tenth = await request(app)
            .post('/api/auth/shift-qr/verify')
            .send({ token: qr.token, pin: '0000', lat: 12.9716, lng: 77.5946 });
        expect(tenth.status).toBe(429);
        expect(tenth.body.code).toBe('pin_locked');

        // Even the correct PIN is rejected while locked out.
        const blocked = await request(app)
            .post('/api/auth/shift-qr/verify')
            .send({ token: qr.token, pin: '2468', lat: 12.9716, lng: 77.5946 });
        expect(blocked.status).toBe(429);
    });

    it('supports softGeofence flag for indoor/basement GPS dropouts', async () => {
        const repo = createInMemoryRepository();
        const org = await repo.createOrg({ name: 'Soft Geo Org', industry: 'manufacturing', planTier: 'trial', retentionDays: 30 });
        const site = await repo.createSite({
            orgId: org.id,
            name: 'Underground Plant',
            lat: 12.9716,
            lng: 77.5946,
            geofenceRadiusM: 200,
            emergencyNumber: '112',
            shiftPinHash: await hashSecret('1357'),
        });
        const masterSecret = 'c'.repeat(32);
        const qr = mintShiftQrToken({
            masterSecret,
            orgId: org.id,
            siteId: site.id,
            secretVersion: site.qrSecretVersion,
            shiftLabel: 'Shift B',
        });

        const app = createApp({
            aiService: null,
            enableRateLimit: false,
            staticDir: false,
            enterprise: {
                routes: {
                    auth: createAuthRouter({
                        repo,
                        shiftQrSecret: masterSecret,
                        piiHashSecret: 'd'.repeat(32),
                        cookieOptions: { secure: false },
                        softGeofence: true,
                    }),
                },
            },
        });

        const res = await request(app)
            .post('/api/auth/shift-qr/verify')
            .send({ token: qr.token, pin: '1357' });
        expect(res.status).toBe(200);
        expect(res.body.outsideGeofence).toBe(true);
    });

    it('rejects missing, forged, or replayed SSO CSRF state tokens', async () => {
        const repo = createInMemoryRepository();
        const org = await repo.createOrg({ name: 'SSO Org', industry: 'manufacturing', planTier: 'enterprise', retentionDays: 30 });
        const user = await repo.createUser({
            email: 'sso@plant.test',
            passwordHash: await hashSecret('LongSecretPassword!1'),
            displayName: 'SSO User',
        });
        await repo.createMembership({ userId: user.id, orgId: org.id, siteId: null, role: 'org_admin' });
        const mockSso: SsoProviderPort = {
            name: 'mock-oidc',
            protocol: 'oidc',
            buildAuthorizationUrl: ({ state }) => `https://idp.example.com/auth?state=${state}`,
            handleCallback: async () => ({ subject: 'sub-1', email: 'sso@plant.test' }),
        };

        const app = createApp({
            aiService: null,
            enableRateLimit: false,
            staticDir: false,
            enterprise: {
                routes: {
                    auth: createAuthRouter({
                        repo,
                        shiftQrSecret: 'e'.repeat(32),
                        piiHashSecret: 'f'.repeat(32),
                        ssoProvider: mockSso,
                        cookieOptions: { secure: false },
                    }),
                },
            },
        });

        const forged = await request(app)
            .post('/api/auth/sso/callback')
            .send({ orgId: org.id, state: 'forged-state-value-1234', code: 'auth-code' });
        expect(forged.status).toBe(403);

        const started = await request(app)
            .get(`/api/auth/sso/${org.id}/start?redirectUri=https://app.example.com/callback`);
        expect(started.status).toBe(200);
        const state = started.body.state as string;

        const valid = await request(app)
            .post('/api/auth/sso/callback')
            .send({ orgId: org.id, state, code: 'auth-code' });
        expect(valid.status).toBe(200);

        // Single-use replay must be rejected.
        const replay = await request(app)
            .post('/api/auth/sso/callback')
            .send({ orgId: org.id, state, code: 'auth-code' });
        expect(replay.status).toBe(403);
    });

    it('re-applies deterministic escalation and strips client costUsd on POST /api/incidents for worker sessions', async () => {
        const bootstrap = createEnterpriseBootstrap({
            cookieOptions: { secure: false },
            webhookDeliveryMode: 'console',
        });
        const org = await bootstrap.repo.createOrg({ name: 'Incident Org', industry: 'manufacturing', planTier: 'site', retentionDays: 30 });
        const site = await bootstrap.repo.createSite({
            orgId: org.id,
            name: 'Line 4',
            lat: 12.9716,
            lng: 77.5946,
            geofenceRadiusM: 500,
            emergencyNumber: '112',
            shiftPinHash: await hashSecret('9999'),
        });
        const masterSecret = 'g'.repeat(32);
        const customBootstrap = createEnterpriseBootstrap({
            repo: bootstrap.repo,
            shiftQrSecret: masterSecret,
            cookieOptions: { secure: false },
            webhookDeliveryMode: 'console',
        });
        const app = createApp({
            aiService: null,
            enableRateLimit: false,
            staticDir: false,
            enterprise: customBootstrap.hooks,
        });
        const qr = mintShiftQrToken({
            masterSecret,
            orgId: org.id,
            siteId: site.id,
            secretVersion: site.qrSecretVersion,
            shiftLabel: 'Shift C',
        });
        const agent = request.agent(app);
        const verified = await agent
            .post('/api/auth/shift-qr/verify')
            .send({ token: qr.token, pin: '9999', lat: 12.9716, lng: 77.5946 });
        expect(verified.status).toBe(200);

        const submitted = await agent.post('/api/incidents').send({
            reportMode: 'emergency',
            severity: 'Minor',
            hazardCategory: 'Electrical',
            summary: 'Worker suffered arc flash and electric shock near 480V panel',
            actions: ['Call 112'],
            doNotDo: ['Do not touch live casualty'],
            sopCode: 'SPOOFED-SOP',
            costUsd: 99.99,
        });
        expect(submitted.status).toBe(201);
        expect(submitted.body.incident.severity).toBe('Critical');
        expect(submitted.body.incident.sopCode).toBeNull();
        expect(submitted.body.incident.costUsd).toBeNull();
    });

    it('blocks hostnames resolving to private or metadata IPs in DNS SSRF guard', async () => {
        await expect(
            assertHostnameResolvesPublic('https://rebind.example.com/hook', (async () => [
                { address: '169.254.169.254', family: 4 },
            ]) as never)
        ).rejects.toThrow(/disallowed private IPv4/i);

        await expect(
            assertHostnameResolvesPublic('https://public.example.com/hook', (async () => [
                { address: '93.184.216.34', family: 4 },
            ]) as never)
        ).resolves.toBeUndefined();
    });
});
