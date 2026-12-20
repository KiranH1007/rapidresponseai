// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../backend/src/app.js';
import { createEnterpriseBootstrap } from '../../backend/src/enterpriseBootstrap.js';

describe('Enterprise Bootstrap Wiring', () => {
    it('syncs /api/health version with package.json', async () => {
        const pkg = JSON.parse(
            fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8')
        ) as { version: string };
        const bootstrap = createEnterpriseBootstrap({
            cookieOptions: { secure: false },
            webhookDeliveryMode: 'console',
        });
        const app = createApp({
            aiService: null,
            enableRateLimit: false,
            staticDir: false,
            enterprise: bootstrap.hooks,
        });

        const res = await request(app).get('/api/health');
        expect(res.status).toBe(200);
        expect(res.body.version).toBe(pkg.version);
    });

    it('mounts all 9 enterprise routers and enforces 401 when unauthenticated', async () => {
        const bootstrap = createEnterpriseBootstrap({
            cookieOptions: { secure: false },
            webhookDeliveryMode: 'console',
        });
        const app = createApp({
            aiService: null,
            enableRateLimit: false,
            staticDir: false,
            enterprise: bootstrap.hooks,
        });

        for (const route of [
            '/api/auth/me',
            '/api/orgs',
            '/api/sites',
            '/api/users',
            '/api/kiosks',
            '/api/allowlist',
            '/api/incidents',
            '/api/sops',
            '/api/webhooks',
        ]) {
            const res = await request(app).get(route);
            expect(res.status).toBe(401);
        }
    });

    it('shares session authentication across auth, SOP, and webhook routers', async () => {
        const bootstrap = createEnterpriseBootstrap({
            cookieOptions: { secure: false },
            webhookDeliveryMode: 'console',
        });
        const app = createApp({
            aiService: null,
            enableRateLimit: false,
            staticDir: false,
            enterprise: bootstrap.hooks,
        });
        const agent = request.agent(app);

        const signup = await agent.post('/api/auth/signup').send({
            email: 'admin@apex.test',
            password: 'StrongPassword!123',
            displayName: 'Plant Admin',
            orgName: 'Apex Manufacturing',
            industry: 'manufacturing',
        });
        expect(signup.status).toBe(201);

        const sopCreate = await agent.post('/api/sops').send({
            hazardCategory: 'Chemical_Hazmat',
            code: 'SOP-CHEM-99',
            title: 'Ammonia Leak Containment',
            directive: 'Evacuate upwind and trigger emergency shutoff valve.',
        });
        expect(sopCreate.status).toBe(201);
        expect(sopCreate.body.sop.code).toBe('SOP-CHEM-99');

        const webhookList = await agent.get('/api/webhooks');
        expect(webhookList.status).toBe(200);
        expect(Array.isArray(webhookList.body.webhooks)).toBe(true);
    });
});
