// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
    applyDeterministicEscalation,
    applyReportModePolicy,
    buildDeterministicFallback,
    estimateTokenCostUsd,
    parseAndValidateAiAnalysis,
    resolveEmergencyNumber,
    resolvePlantSopReference,
    withTimeout,
} from '../../backend/src/services/triageRules.js';

describe('triageRules', () => {
    describe('resolveEmergencyNumber', () => {
        it('returns regional emergency numbers based on coordinates', () => {
            expect(resolveEmergencyNumber({ latitude: 12.9716, longitude: 77.5946 })).toBe('112');
            expect(resolveEmergencyNumber({ latitude: 37.7749, longitude: -122.4194 })).toBe('911');
            expect(resolveEmergencyNumber({ latitude: 51.5074, longitude: -0.1278 })).toBe('999');
            expect(resolveEmergencyNumber({ latitude: -33.8688, longitude: 151.2093 })).toBe('000');
            expect(resolveEmergencyNumber(null)).toBe('112');
        });
    });

    describe('withTimeout', () => {
        it('resolves when promise settles before deadline', async () => {
            const result = await withTimeout(Promise.resolve('ok'), 200, 'Fast op');
            expect(result).toBe('ok');
        });

        it('rejects with ETIMEDOUT when promise exceeds deadline', async () => {
            const slow = new Promise((resolve) => setTimeout(() => resolve('late'), 200));
            await expect(withTimeout(slow, 20, 'Slow AI')).rejects.toMatchObject({
                code: 'ETIMEDOUT',
                message: 'Slow AI timed out after 20ms',
            });
        });
    });

    describe('parseAndValidateAiAnalysis', () => {
        const validPayload = {
            severity: 'Critical' as const,
            summary: 'Multi-vehicle crash with smoke.',
            actionList: ['Call emergency services', 'Move bystanders back'],
            doNotDo: ['Do not move injured passengers unless fire threatens'],
            resourceType: 'Ambulance' as const,
        };

        it('parses valid raw and fenced JSON responses', () => {
            expect(parseAndValidateAiAnalysis(JSON.stringify(validPayload))).toEqual(validPayload);
            const fenced = `\`\`\`json\n${JSON.stringify(validPayload)}\n\`\`\``;
            expect(parseAndValidateAiAnalysis(fenced)).toEqual(validPayload);
        });

        it('rejects empty, malformed JSON, and invalid schema payloads', () => {
            expect(() => parseAndValidateAiAnalysis('')).toThrow(/empty/i);
            expect(() => parseAndValidateAiAnalysis('{bad-json')).toThrow(/malformed JSON/i);
            expect(() =>
                parseAndValidateAiAnalysis(JSON.stringify({ ...validPayload, severity: 'Extreme' }))
            ).toThrow(/schema validation/i);
            expect(() =>
                parseAndValidateAiAnalysis(JSON.stringify({ ...validPayload, doNotDo: [] }))
            ).toThrow(/schema validation/i);
        });
    });

    describe('buildDeterministicFallback', () => {
        const indiaLocation = { latitude: 12.9716, longitude: 77.5946 };

        it('escalates fire and smoke emergencies to Critical Fire_Rescue', () => {
            const result = buildDeterministicFallback({
                description: 'Heavy smoke and fire coming from kitchen',
                location: indiaLocation,
                reason: 'AI timeout',
            });
            expect(result.severity).toBe('Critical');
            expect(result.resourceType).toBe('Fire_Rescue');
            expect(result.isFallback).toBe(true);
            expect(result.doNotDo.length).toBeGreaterThanOrEqual(3);
            expect(result.emergencyNumber).toBe('112');
        });

        it('escalates cardiac/unconscious/bleeding emergencies to Critical Ambulance', () => {
            const result = buildDeterministicFallback({
                description: 'Person collapsed unconscious and not breathing',
                location: { latitude: 37.7749, longitude: -122.4194 },
            });
            expect(result.severity).toBe('Critical');
            expect(result.resourceType).toBe('Ambulance');
            expect(result.emergencyNumber).toBe('911');
        });

        it('escalates security threats to Critical Police', () => {
            const result = buildDeterministicFallback({
                description: 'Armed intruder threat outside the gate',
                location: indiaLocation,
            });
            expect(result.severity).toBe('Critical');
            expect(result.resourceType).toBe('Police');
        });

        it('uses safety-first Severe default for unrecognized emergencies', () => {
            const result = buildDeterministicFallback({
                description: 'Something unexpected happened near the park',
                location: indiaLocation,
            });
            expect(result.severity).toBe('Severe');
            expect(result.resourceType).toBe('Hospital');
            expect(result.actionList.length).toBeGreaterThan(0);
            expect(result.doNotDo.length).toBeGreaterThan(0);
        });

        it('matches Hinglish and Hindi Devanagari fallback hazards across scripts', () => {
            const badbu = buildDeterministicFallback({
                description: 'Ajeeb si badbu aa rahi hai bay 2 mein',
                location: indiaLocation,
            });
            expect(badbu.severity).toBe('Critical');
            expect(badbu.hazardCategory).toBe('Chemical_Hazmat');
            expect(badbu.resourceType).toBe('Fire_Rescue');

            const fireHindi = buildDeterministicFallback({
                description: 'गोदाम में आग और धुआं दिख रहा है',
                location: indiaLocation,
            });
            expect(fireHindi.severity).toBe('Critical');
            expect(fireHindi.hazardCategory).toBe('Thermal_Fire');

            const hindiForward = buildDeterministicFallback({
                description: 'सब लोग आगे बढ़ें',
                location: indiaLocation,
            });
            expect(hindiForward.hazardCategory).toBe('General');
        });
    });

    describe('applyDeterministicEscalation', () => {
        it('upgrades AI severity to Critical when critical hazard keywords are present', () => {
            const upgraded = applyDeterministicEscalation({
                description: 'Victim is unconscious and not breathing after crash.',
                analysisPart: {
                    severity: 'Moderate',
                    summary: 'Person appears hurt.',
                    actionList: ['Check pulse'],
                    doNotDo: ['Do not panic'],
                    resourceType: 'Ambulance',
                },
            });
            expect(upgraded.severity).toBe('Critical');
            expect(upgraded.doNotDo.length).toBeGreaterThan(1);
        });

        it('upgrades low-confidence Minor assessments to Severe with safety escalation', () => {
            const upgraded = applyDeterministicEscalation({
                description: 'Blurry photo of storage bay.',
                analysisPart: {
                    severity: 'Minor',
                    summary: 'Unclear hazard.',
                    actionList: ['Check area'],
                    doNotDo: ['Do not rush'],
                    resourceType: 'Hospital',
                    confidence: 'low',
                },
            });
            expect(upgraded.severity).toBe('Severe');
            expect(upgraded.actionList[0]).toMatch(/site safety officer|emergency services/i);
        });
    });

    describe('estimateTokenCostUsd', () => {
        it('calculates bounded non-negative USD cost from token counts', () => {
            expect(estimateTokenCostUsd(1_000_000, 0)).toBe(0.15);
            expect(estimateTokenCostUsd(0, 1_000_000)).toBe(0.6);
            expect(estimateTokenCostUsd(-50, Number.NaN)).toBe(0);
        });
    });

    describe('resolvePlantSopReference & applyReportModePolicy', () => {
        it('resolves grounded Apex Plant B SOP codes per hazard category', () => {
            expect(resolvePlantSopReference('Chemical_Hazmat').code).toBe('SOP-CHEM-04');
            expect(resolvePlantSopReference('Electrical').code).toBe('SOP-ELEC-02');
            expect(resolvePlantSopReference(undefined).code).toBe('SOP-EHS-00');
        });

        it('downgrades high-confidence Severe near-miss observations to Moderate unless critical', () => {
            const adjusted = applyReportModePolicy({
                reportMode: 'near_miss',
                analysisPart: {
                    severity: 'Severe',
                    summary: 'Pallet stacked unevenly in aisle 3.',
                    actionList: ['Restack pallet'],
                    doNotDo: ['Do not leave aisle blocked'],
                    resourceType: 'Hospital',
                    confidence: 'high',
                },
            });
            expect(adjusted.severity).toBe('Moderate');
        });
    });
});
