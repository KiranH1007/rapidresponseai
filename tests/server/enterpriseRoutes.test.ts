/**
 * Integration Tests — Enterprise Multi-Tenant Auth, BYOD Access, RBAC & Incidents
 *
 * Mounts all 7 enterprise routers into `createApp()` backed by the in-memory
 * repository and dev OTP/email adapters so full HTTP flows execute cleanly with
 * zero live PostgreSQL server or paid SMS/email keys.
 */

import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../backend/src/app.js';
import {
    createConsoleEmailProvider,
    createConsoleOtpProvider,
    WORKER_OTP_SESSION_TTL_MS,
} from '../../backend/src/auth/index.js';
import { createInMemoryRepository } from '../../backend/src/db/index.js';
import { createAllowlistRouter } from '../../backend/src/routes/allowlist.js';
import { createAuthRouter } from '../../backend/src/routes/auth.js';
import { createIncidentsRouter } from '../../backend/src/routes/incidents.js';
import { createKiosksRouter } from '../../backend/src/routes/kiosks.js';
import { createOrgsRouter } from '../../backend/src/routes/orgs.js';
import { createSitesRouter } from '../../backend/src/routes/sites.js';
import { createUsersRouter } from '../../backend/src/routes/users.js';

const SHIFT_QR_SECRET = 'integration-test-shift-qr-secret-key';
const PII_HASH_SECRET = 'integration-test-pii-hash-secret-key';

function buildTestHarness(options: { secureCookies?: boolean } = {}) {
    const repo = createInMemoryRepository();
    const otpProvider = createConsoleOtpProvider({ silent: true, captureMessages: true });
    const emailProvider = createConsoleEmailProvider({ silent: true, captureMessages: true });
    const cookieOptions = { secure: options.secureCookies ?? false };

    const app = createApp({
        enableRateLimit: false,
        staticDir: false,
        enterprise: {
            routes: {
                auth: createAuthRouter({
                    repo,
                    shiftQrSecret: SHIFT_QR_SECRET,
                    piiHashSecret: PII_HASH_SECRET,
                    otpProvider,
                    emailProvider,
                    cookieOptions,
                }),
                orgs: createOrgsRouter({ repo, piiHashSecret: PII_HASH_SECRET }),
                sites: createSitesRouter({
                    repo,
                    shiftQrSecret: SHIFT_QR_SECRET,
                    piiHashSecret: PII_HASH_SECRET,
                }),
                users: createUsersRouter({ repo, piiHashSecret: PII_HASH_SECRET, emailProvider }),
                kiosks: createKiosksRouter({ repo, piiHashSecret: PII_HASH_SECRET }),
                allowlist: createAllowlistRouter({ repo, piiHashSecret: PII_HASH_SECRET }),
                incidents: createIncidentsRouter({ repo, piiHashSecret: PII_HASH_SECRET }),
            },
        },
    });

    return { app, repo, otpProvider, emailProvider };
}

function extractCookies(res: request.Response): string[] {
    const header = res.headers['set-cookie'];
    if (!header) return [];
    return Array.isArray(header) ? header : [header];
}

async function signupOrg(
    app: ReturnType<typeof createApp>,
    params: {
        orgName: string;
        email: string;
        siteName: string;
        pin?: string;
        lat?: number;
        lng?: number;
    }
) {
    const res = await request(app)
        .post('/api/auth/signup')
        .send({
            orgName: params.orgName,
            industry: 'automotive',
            email: params.email,
            password: 'StrongPassword!123',
            displayName: `${params.orgName} Admin`,
            site: {
                name: params.siteName,
                lat: params.lat ?? 12.9716,
                lng: params.lng ?? 77.5946,
                geofenceRadiusM: 500,
                emergencyNumber: '112',
                shiftPin: params.pin ?? '4321',
            },
        })
        .expect(201);

    return {
        body: res.body,
        cookies: extractCookies(res),
        orgId: res.body.organizations[0].id as string,
        siteId: res.body.activeSite.id as string,
    };
}

describe('Enterprise Auth, Cookies & Session Lifecycle', () => {
    it('sets HttpOnly, SameSite=Lax, and Secure (when enabled) session cookies and never leaks passwordHash', async () => {
        const { app } = buildTestHarness({ secureCookies: true });

        const res = await request(app)
            .post('/api/auth/signup')
            .send({
                orgName: 'Apex Plant',
                email: 'admin@apex.example',
                password: 'StrongPassword!123',
            })
            .expect(201);

        const cookies = extractCookies(res);
        expect(cookies.length).toBeGreaterThan(0);
        const sessionCookie = cookies.find((c) => c.startsWith('rr_session='));
        expect(sessionCookie).toBeDefined();
        expect(sessionCookie).toMatch(/HttpOnly/i);
        expect(sessionCookie).toMatch(/SameSite=Lax/i);
        expect(sessionCookie).toMatch(/Secure/i);
        expect(res.body.user).not.toHaveProperty('passwordHash');
    });

    it('rejects wrong password with 401 and revokes sessions on logout', async () => {
        const { app } = buildTestHarness();
        await signupOrg(app, {
            orgName: 'Bravo Manufacturing',
            email: 'admin@bravo.example',
            siteName: 'Unit 1',
        });

        await request(app)
            .post('/api/auth/login')
            .send({ email: 'admin@bravo.example', password: 'WrongPassword!' })
            .expect(401);

        const loginRes = await request(app)
            .post('/api/auth/login')
            .send({ email: 'admin@bravo.example', password: 'StrongPassword!123' })
            .expect(200);
        const cookies = extractCookies(loginRes);

        await request(app).get('/api/auth/me').set('Cookie', cookies).expect(200);
        await request(app).post('/api/auth/logout').set('Cookie', cookies).expect(200);
        await request(app).get('/api/auth/me').set('Cookie', cookies).expect(401);
    });
});

describe('Frontline Access — Rotating Shift QR + PIN + Geofence', () => {
    it('enforces valid signature, 4-digit PIN, GPS geofence, and instant rotation revocation', async () => {
        const { app } = buildTestHarness();
        const orgA = await signupOrg(app, {
            orgName: 'Helios Steel',
            email: 'ehs@helios.example',
            siteName: 'Furnace Bay',
            pin: '7788',
            lat: 12.9716,
            lng: 77.5946,
        });

        const mintRes = await request(app)
            .post(`/api/sites/${orgA.siteId}/shift-qr`)
            .set('Cookie', orgA.cookies)
            .send({ shiftLabel: 'Morning A', ttlMinutes: 120 })
            .expect(201);

        const shiftToken = mintRes.body.token as string;

        // Wrong PIN -> 401
        const wrongPin = await request(app)
            .post('/api/auth/shift-qr/verify')
            .send({ token: shiftToken, pin: '0000', lat: 12.9717, lng: 77.5947 })
            .expect(401);
        expect(wrongPin.body.code).toBe('invalid_pin');

        // Missing GPS -> 403
        await request(app)
            .post('/api/auth/shift-qr/verify')
            .send({ token: shiftToken, pin: '7788' })
            .expect(403);

        // Outside geofence -> 403
        const outFence = await request(app)
            .post('/api/auth/shift-qr/verify')
            .send({ token: shiftToken, pin: '7788', lat: 13.05, lng: 77.7 })
            .expect(403);
        expect(outFence.body.code).toBe('outside_geofence');

        // Valid token + PIN + inside geofence -> 200 with shift_qr session
        const validVerify = await request(app)
            .post('/api/auth/shift-qr/verify')
            .send({ token: shiftToken, pin: '7788', lat: 12.9719, lng: 77.5948 })
            .expect(200);
        const workerCookies = extractCookies(validVerify);
        expect(validVerify.body.actor.kind).toBe('shift_qr');

        // Shift worker can submit incidents but cannot read console incident queue
        await request(app)
            .post('/api/incidents')
            .set('Cookie', workerCookies)
            .send({
                severity: 'Severe',
                hazardCategory: 'Thermal_Fire',
                summary: 'Smoke spotted near furnace panel B2',
                actions: ['Evacuate immediate bay', 'Alert site fire team'],
            })
            .expect(201);

        await request(app).get('/api/incidents').set('Cookie', workerCookies).expect(403);

        // Rotate QR secret version -> old token AND existing session fail immediately
        await request(app)
            .post(`/api/sites/${orgA.siteId}/shift-qr/rotate`)
            .set('Cookie', orgA.cookies)
            .send({ newShiftPin: '9911' })
            .expect(200);

        const rotatedVerify = await request(app)
            .post('/api/auth/shift-qr/verify')
            .send({ token: shiftToken, pin: '9911', lat: 12.9717, lng: 77.5947 })
            .expect(401);
        expect(rotatedVerify.body.code).toBe('rotated');

        await request(app).get('/api/auth/me').set('Cookie', workerCookies).expect(401);
    });
});

describe('Frontline Access — Pre-Approved BYOD Phone Allowlist OTP & Instant Revoke', () => {
    it('rejects unlisted phones, issues 30-day sessions for allowlisted phones, and revokes instantly', async () => {
        const { app, otpProvider } = buildTestHarness();
        const org = await signupOrg(app, {
            orgName: 'Orion Logistics',
            email: 'admin@orion.example',
            siteName: 'Warehouse North',
        });

        // Unlisted phone rejected before sending OTP
        await request(app)
            .post('/api/auth/otp/request')
            .send({ orgId: org.orgId, siteId: org.siteId, phone: '+91 90000 00000' })
            .expect(403);
        expect(otpProvider.sent).toHaveLength(0);

        // Add worker to allowlist; response exposes masked phone only
        const addRes = await request(app)
            .post('/api/allowlist')
            .set('Cookie', org.cookies)
            .send({
                siteId: org.siteId,
                phone: '+91 98765 43210',
                displayName: 'Ravi Kumar',
                contractorOrg: 'SafeLift Contractors',
            })
            .expect(201);

        const entryId = addRes.body.entry.id as string;
        expect(addRes.body.entry.phoneMasked).toBe('********3210');
        expect(addRes.body.entry).not.toHaveProperty('phoneHash');
        expect(addRes.body.entry).not.toHaveProperty('phone');

        // Request OTP
        await request(app)
            .post('/api/auth/otp/request')
            .send({ orgId: org.orgId, siteId: org.siteId, phone: '+91 98765 43210' })
            .expect(202);
        expect(otpProvider.sent).toHaveLength(1);
        const otpCode = otpProvider.sent[0].code;

        // Wrong OTP -> 401
        await request(app)
            .post('/api/auth/otp/verify')
            .send({
                orgId: org.orgId,
                siteId: org.siteId,
                phone: '+91 98765 43210',
                code: otpCode === '123456' ? '654321' : '123456',
            })
            .expect(401);

        // Valid OTP -> 200 with 30-day session
        const verifyRes = await request(app)
            .post('/api/auth/otp/verify')
            .send({
                orgId: org.orgId,
                siteId: org.siteId,
                phone: '+91 98765 43210',
                code: otpCode,
            })
            .expect(200);

        const workerCookies = extractCookies(verifyRes);
        const ttlMs = new Date(verifyRes.body.actor.expiresAt).getTime() - Date.now();
        expect(ttlMs).toBeGreaterThan(WORKER_OTP_SESSION_TTL_MS - 60_000);
        expect(verifyRes.body.actor.kind).toBe('otp_worker');

        // Active before revoke
        await request(app).get('/api/auth/me').set('Cookie', workerCookies).expect(200);

        // Instant revoke kills existing 30-day session immediately
        const revokeRes = await request(app)
            .post(`/api/allowlist/${entryId}/revoke`)
            .set('Cookie', org.cookies)
            .expect(200);
        expect(revokeRes.body.revokedSessions).toBe(1);

        await request(app).get('/api/auth/me').set('Cookie', workerCookies).expect(401);
        await request(app)
            .post('/api/auth/otp/request')
            .send({ orgId: org.orgId, siteId: org.siteId, phone: '+91 98765 43210' })
            .expect(403);
    });
});

describe('Shared Bay Kiosk Devices, Tenant Isolation, RBAC & Incident Lifecycle', () => {
    it('enforces cross-org isolation, RBAC roles, kiosk revocation, and incident transitions', async () => {
        const { app } = buildTestHarness();
        const orgA = await signupOrg(app, {
            orgName: 'Alpha Works',
            email: 'admin@alpha.example',
            siteName: 'Plant A',
        });
        const orgB = await signupOrg(app, {
            orgName: 'Beta Works',
            email: 'admin@beta.example',
            siteName: 'Plant B',
        });

        // Provision a shared bay tablet kiosk in Org A
        const kioskRes = await request(app)
            .post('/api/kiosks')
            .set('Cookie', orgA.cookies)
            .send({ siteId: orgA.siteId, label: 'Paint Shop Bay 1 Tablet' })
            .expect(201);
        const kioskId = kioskRes.body.kiosk.id as string;
        const deviceToken = kioskRes.body.deviceToken as string;
        expect(kioskRes.body.kiosk).not.toHaveProperty('deviceTokenHash');

        // Activate kiosk session & submit incident
        const activateRes = await request(app)
            .post('/api/auth/kiosk/activate')
            .send({ deviceToken })
            .expect(200);
        const kioskCookies = extractCookies(activateRes);

        const incidentRes = await request(app)
            .post('/api/incidents')
            .set('Cookie', kioskCookies)
            .send({
                severity: 'Critical',
                hazardCategory: 'Electrical',
                summary: 'Arc flash near panel 4 in Paint Shop',
                actions: ['Cut main breaker if safe', 'Call emergency services'],
                doNotDo: ['Do not touch energized equipment'],
            })
            .expect(201);
        const incidentId = incidentRes.body.incident.id as string;
        expect(incidentRes.body.incident.orgId).toBe(orgA.orgId);
        expect(incidentRes.body.incident.status).toBe('open');

        // Revoke kiosk -> active kiosk session and token rejected immediately
        await request(app)
            .post(`/api/kiosks/${kioskId}/revoke`)
            .set('Cookie', orgA.cookies)
            .expect(200);
        await request(app).get('/api/auth/me').set('Cookie', kioskCookies).expect(401);
        await request(app).post('/api/auth/kiosk/activate').send({ deviceToken }).expect(401);

        // Cross-tenant isolation: Org B cannot read Org A's org, site, audit logs, or incident
        await request(app).get(`/api/orgs/${orgA.orgId}`).set('Cookie', orgB.cookies).expect(403);
        await request(app)
            .get(`/api/orgs/${orgA.orgId}/audit-logs`)
            .set('Cookie', orgB.cookies)
            .expect(403);
        await request(app).get(`/api/sites/${orgA.siteId}`).set('Cookie', orgB.cookies).expect(404);
        await request(app)
            .get(`/api/incidents/${incidentId}`)
            .set('Cookie', orgB.cookies)
            .expect(404);
        await request(app)
            .patch(`/api/incidents/${incidentId}/status`)
            .set('Cookie', orgB.cookies)
            .send({ status: 'dispatched' })
            .expect(404);

        // RBAC: invite a viewer into Org A
        await request(app)
            .post('/api/users/invite')
            .set('Cookie', orgA.cookies)
            .send({
                email: 'viewer@alpha.example',
                role: 'viewer',
                siteId: orgA.siteId,
                temporaryPassword: 'ViewerPassword!123',
            })
            .expect(201);

        const viewerLogin = await request(app)
            .post('/api/auth/login')
            .send({ email: 'viewer@alpha.example', password: 'ViewerPassword!123' })
            .expect(200);
        const viewerCookies = extractCookies(viewerLogin);

        // Viewer can read incidents, but cannot transition status or manage allowlist/kiosks
        await request(app).get('/api/incidents').set('Cookie', viewerCookies).expect(200);
        await request(app)
            .patch(`/api/incidents/${incidentId}/status`)
            .set('Cookie', viewerCookies)
            .send({ status: 'dispatched' })
            .expect(403);
        await request(app)
            .post('/api/allowlist')
            .set('Cookie', viewerCookies)
            .send({
                siteId: orgA.siteId,
                phone: '+91 91234 56789',
                displayName: 'Unauthorized Add',
            })
            .expect(403);

        // Valid lifecycle: open -> dispatched -> resolved
        const dispatched = await request(app)
            .patch(`/api/incidents/${incidentId}/status`)
            .set('Cookie', orgA.cookies)
            .send({ status: 'dispatched' })
            .expect(200);
        expect(dispatched.body.incident.status).toBe('dispatched');

        const resolved = await request(app)
            .patch(`/api/incidents/${incidentId}/status`)
            .set('Cookie', orgA.cookies)
            .send({ status: 'resolved' })
            .expect(200);
        expect(resolved.body.incident.status).toBe('resolved');

        // Backward transition from terminal resolved -> 409 Conflict
        await request(app)
            .patch(`/api/incidents/${incidentId}/status`)
            .set('Cookie', orgA.cookies)
            .send({ status: 'open' })
            .expect(409);

        // Audit logs contain hashed IPs only and no raw IP / audio / image / phone PII
        const auditRes = await request(app)
            .get(`/api/orgs/${orgA.orgId}/audit-logs`)
            .set('Cookie', orgA.cookies)
            .expect(200);
        expect(auditRes.body.auditLogs.length).toBeGreaterThanOrEqual(4);
        const serialized = JSON.stringify(auditRes.body.auditLogs);
        expect(serialized).not.toContain('98765');
        expect(serialized).not.toContain('127.0.0.1');
    });
});
