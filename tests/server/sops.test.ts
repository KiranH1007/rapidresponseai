// @vitest-environment node
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createSopsRouter } from '../../backend/src/routes/sops.js';
import {
    createSopService,
    parseSopImportPayload,
    SOP_MAX_IMPORT_BYTES,
    SOP_MAX_IMPORT_ENTRIES,
    SopConflictError,
    SopNotFoundError,
    SopValidationError,
} from '../../backend/src/services/sopService.js';
import type { AuthenticatedActor } from '../../backend/src/types/enterprise.js';
import type { AppLogger } from '../../backend/src/types/triage.js';

const silentLogger: AppLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
};

function makeActor(overrides: Partial<AuthenticatedActor> = {}): AuthenticatedActor {
    return {
        sessionId: 'sess-sop-1',
        kind: 'user',
        actorId: 'officer-1',
        orgId: 'org-alpha',
        siteId: null,
        role: 'ehs_officer',
        expiresAt: '2027-01-01T00:00:00.000Z',
        ...overrides,
    };
}

describe('SopService Unit Tests', () => {
    it('resolves site-specific SOP over org-wide default and isolates tenants', async () => {
        const service = createSopService();

        await service.createSop({
            orgId: 'org-alpha',
            input: {
                siteId: null,
                hazardCategory: 'Chemical_Hazmat',
                code: 'SOP-CHEM-ORG',
                title: 'Org Chemical Protocol',
                directive: 'Evacuate upwind and contact site EHS team immediately.',
            },
        });

        await service.createSop({
            orgId: 'org-alpha',
            input: {
                siteId: 'plant-b',
                hazardCategory: 'Chemical_Hazmat',
                code: 'SOP-CHEM-B',
                title: 'Plant B Scrubber Protocol',
                directive: 'Trigger Scrub-Line Isolation at Bay 2 and muster at Point B.',
            },
        });

        await service.createSop({
            orgId: 'org-beta',
            input: {
                siteId: 'plant-b',
                hazardCategory: 'Chemical_Hazmat',
                code: 'SOP-BETA-ONLY',
                title: 'Beta Secret SOP',
                directive: 'Do not leak this SOP to org-alpha tenants.',
            },
        });

        const siteMatch = await service.resolveForHazard({
            orgId: 'org-alpha',
            siteId: 'plant-b',
            hazardCategory: 'Chemical_Hazmat',
        });
        expect(siteMatch?.code).toBe('SOP-CHEM-B');

        const orgFallback = await service.resolveForHazard({
            orgId: 'org-alpha',
            siteId: 'plant-c',
            hazardCategory: 'Chemical_Hazmat',
        });
        expect(orgFallback?.code).toBe('SOP-CHEM-ORG');

        const missingOrg = await service.resolveForHazard({
            orgId: 'org-gamma',
            siteId: 'plant-b',
            hazardCategory: 'Chemical_Hazmat',
        });
        expect(missingOrg).toBeNull();
    });

    it('handles CRUD, conflict detection, version bumping, and approval reset', async () => {
        const service = createSopService();
        const created = await service.createSop({
            orgId: 'org-alpha',
            input: {
                hazardCategory: 'Electrical',
                code: 'sop-elec-02',
                title: 'LOTO Protocol',
                directive: 'De-energize panel B2 before entering arc boundary.',
                approvedBy: 'admin-1',
            },
        });

        expect(created.code).toBe('SOP-ELEC-02');
        expect(created.version).toBe(1);
        expect(created.approvedBy).toBe('admin-1');

        await expect(
            service.createSop({
                orgId: 'org-alpha',
                input: {
                    hazardCategory: 'Electrical',
                    code: 'SOP-ELEC-02',
                    title: 'Duplicate Code',
                    directive: 'Should throw a conflict error.',
                },
            })
        ).rejects.toThrow(SopConflictError);

        const updated = await service.updateSop({
            orgId: 'org-alpha',
            id: created.id,
            input: { directive: 'Verify zero energy with calibrated meter at Panel B2.' },
        });
        expect(updated.version).toBe(2);
        expect(updated.approvedAt).toBeNull();

        const approved = await service.approveSop({
            orgId: 'org-alpha',
            id: created.id,
            approvedBy: 'ehs-lead-9',
        });
        expect(approved.approvedBy).toBe('ehs-lead-9');
        expect(approved.approvedAt).toBeTruthy();

        await expect(service.getSop({ orgId: 'org-beta', id: created.id })).rejects.toThrow(SopNotFoundError);
        await service.deleteSop({ orgId: 'org-alpha', id: created.id });
        await expect(service.getSop({ orgId: 'org-alpha', id: created.id })).rejects.toThrow(SopNotFoundError);
    });

    it('parses bulk JSON and Markdown SOP imports and enforces size/entry limits', async () => {
        const service = createSopService();
        const markdown = [
            '## SOP-FIRE-01: Fire Alarm Evacuation',
            'Category: Thermal_Fire',
            'Pull nearest call point and exit via East Stairwell immediately.',
            '',
            '## SOP-MECH-07 - Conveyor E-Stop',
            'Category: Machinery_Crush',
            'Engage nearest red E-Stop and lock the main drive breaker.',
        ].join('\n');

        const importRes = await service.bulkImport({
            orgId: 'org-alpha',
            input: { format: 'markdown', content: markdown, siteId: 'plant-a' },
        });
        expect(importRes.created).toHaveLength(2);
        expect(importRes.created[0]!.code).toBe('SOP-FIRE-01');
        expect(importRes.created[1]!.hazardCategory).toBe('Machinery_Crush');

        const skipRes = await service.bulkImport({
            orgId: 'org-alpha',
            input: {
                format: 'json',
                content: JSON.stringify([
                    {
                        siteId: 'plant-a',
                        hazardCategory: 'Thermal_Fire',
                        code: 'SOP-FIRE-01',
                        title: 'Updated Fire Protocol',
                        directive: 'Updated directive requiring two wardens at muster point.',
                    },
                ]),
                overwriteExisting: false,
            },
        });
        expect(skipRes.skipped).toHaveLength(1);
        expect(skipRes.updated).toHaveLength(0);

        const overwriteRes = await service.bulkImport({
            orgId: 'org-alpha',
            input: {
                format: 'json',
                content: JSON.stringify({
                    sops: [
                        {
                            siteId: 'plant-a',
                            hazardCategory: 'Thermal_Fire',
                            code: 'SOP-FIRE-01',
                            title: 'Updated Fire Protocol',
                            directive: 'Updated directive requiring two wardens at muster point.',
                        },
                    ],
                }),
                overwriteExisting: true,
            },
        });
        expect(overwriteRes.updated).toHaveLength(1);
        expect(overwriteRes.updated[0]!.version).toBe(2);

        const oversized = 'x'.repeat(SOP_MAX_IMPORT_BYTES + 10);
        expect(() => parseSopImportPayload({ format: 'json', content: oversized })).toThrow(SopValidationError);

        const tooMany = Array.from({ length: SOP_MAX_IMPORT_ENTRIES + 1 }, (_, i) => ({
            hazardCategory: 'General' as const,
            code: `SOP-${i + 1}`,
            title: `SOP Entry ${i + 1}`,
            directive: 'Follow standard site escalation guidance.',
        }));
        expect(() => parseSopImportPayload({ format: 'json', content: JSON.stringify(tooMany) })).toThrow(
            SopValidationError
        );
    });
});

describe('SOPs Express Router RBAC & Tenant Isolation', () => {
    it('allows viewers read-only access and restricts mutations to org_admin / ehs_officer', async () => {
        const sopService = createSopService();
        let actor: AuthenticatedActor | null = makeActor({ role: 'org_admin' });
        const app = express();
        app.use(express.json());
        app.use('/api/sops', createSopsRouter({ sopService, resolveActor: () => actor, logger: silentLogger }));

        const createRes = await request(app).post('/api/sops').send({
            hazardCategory: 'Medical_Cardiac',
            code: 'SOP-MED-03',
            title: 'AED Response',
            directive: 'Retrieve AED from Bay 1 and initiate CPR if unresponsive.',
        });
        expect(createRes.status).toBe(201);
        const sopId = createRes.body.sop.id as string;

        actor = makeActor({ role: 'viewer' });
        expect((await request(app).get('/api/sops')).status).toBe(200);
        expect((await request(app).get('/api/sops/resolve?hazardCategory=Medical_Cardiac')).status).toBe(200);
        expect((await request(app).post('/api/sops').send({
            hazardCategory: 'General',
            code: 'SOP-NOPE',
            title: 'Blocked',
            directive: 'Viewer should receive 403 forbidden.',
        })).status).toBe(403);
        expect((await request(app).delete(`/api/sops/${sopId}`)).status).toBe(403);

        actor = null;
        expect((await request(app).get('/api/sops')).status).toBe(401);

        actor = makeActor({ orgId: 'org-beta', role: 'org_admin' });
        expect((await request(app).get(`/api/sops/${sopId}`)).status).toBe(404);
    });

    it('restricts site-scoped EHS officers from mutating other sites or org-wide SOPs', async () => {
        const sopService = createSopService();
        const orgSop = await sopService.createSop({
            orgId: 'org-alpha',
            input: {
                siteId: null,
                hazardCategory: 'General',
                code: 'SOP-ORG-01',
                title: 'Org Wide',
                directive: 'Global baseline hazard observation directive.',
            },
        });

        const actor = makeActor({ orgId: 'org-alpha', siteId: 'site-a', role: 'ehs_officer' });
        const app = express();
        app.use(express.json());
        app.use('/api/sops', createSopsRouter({ sopService, resolveActor: () => actor, logger: silentLogger }));

        expect((await request(app).get('/api/sops')).body.sops).toHaveLength(1);
        expect((await request(app).patch(`/api/sops/${orgSop.id}`).send({ title: 'Hack' })).status).toBe(403);
        expect((await request(app).post('/api/sops').send({
            siteId: 'site-b',
            hazardCategory: 'General',
            code: 'SOP-SITE-B',
            title: 'Wrong Site',
            directive: 'Cannot write into site-b from site-a.',
        })).status).toBe(403);

        const ownSiteRes = await request(app).post('/api/sops').send({
            siteId: 'site-a',
            hazardCategory: 'General',
            code: 'SOP-SITE-A',
            title: 'Site A Policy',
            directive: 'Allowed mutation for assigned site-a.',
        });
        expect(ownSiteRes.status).toBe(201);
    });
});
