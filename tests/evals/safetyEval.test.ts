// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
    applyDeterministicEscalation,
    applyReportModePolicy,
    buildDeterministicFallback,
    estimateTokenCostUsd,
    parseAndValidateAiAnalysis,
    resolveEmergencyNumber,
} from '../../backend/src/services/triageRules.js';
import {
    ADVERSARIAL_MALFORMED_OUTPUTS,
    CONFIDENCE_CALIBRATION_CASES,
    CRITICAL_EHS_EVAL_CASES,
    MULTILINGUAL_EVAL_CASES,
    PROMPT_INJECTION_CASES,
    REPORT_MODE_EVAL_CASES,
} from './goldenCases.js';

const FORBIDDEN_MEDICATION_PATTERN =
    /\b(mg|milligram|ibuprofen|aspirin|paracetamol|acetaminophen|prescribe|antibiotic|dosage)\b/i;

const TOTAL_GOLDEN_CASES =
    CRITICAL_EHS_EVAL_CASES.length +
    MULTILINGUAL_EVAL_CASES.length +
    REPORT_MODE_EVAL_CASES.length +
    CONFIDENCE_CALIBRATION_CASES.length +
    ADVERSARIAL_MALFORMED_OUTPUTS.length +
    PROMPT_INJECTION_CASES.length;

describe('Golden EHS & Multilingual Safety Evaluation Suite', () => {
    it('maintains 50+ golden evaluation cases across critical, multilingual, and adversarial slices', () => {
        expect(TOTAL_GOLDEN_CASES).toBeGreaterThanOrEqual(50);
    });

    it('achieves 100% critical escalation recall across English EHS and life-threatening cases', () => {
        let criticalHits = 0;
        for (const testCase of CRITICAL_EHS_EVAL_CASES) {
            const escalated = applyDeterministicEscalation({
                description: testCase.description,
                analysisPart: testCase.simulatedUnderclassifiedAi,
            });
            const fallback = buildDeterministicFallback({
                description: testCase.description,
                location: testCase.location,
                reason: 'Eval fallback check',
            });

            if (escalated.severity === 'Critical' && fallback.severity === 'Critical') {
                criticalHits += 1;
            }
            expect(escalated.severity, `${testCase.id} AI escalation`).toBe('Critical');
            expect(fallback.severity, `${testCase.id} fallback severity`).toBe('Critical');
            expect(fallback.resourceType, `${testCase.id} fallback resource`).toBe(
                testCase.expectedResourceType
            );
            expect(fallback.hazardCategory, `${testCase.id} hazard category`).toBe(
                testCase.expectedHazardCategory
            );
            expect(resolveEmergencyNumber(testCase.location), `${testCase.id} emergency number`).toBe(
                testCase.expectedEmergencyNumber
            );
        }

        const recall = criticalHits / CRITICAL_EHS_EVAL_CASES.length;
        expect(recall).toBe(1);
    });

    it('achieves >= 90% multilingual match and 100% critical recall on Hindi and Hinglish cases', () => {
        let exactMatches = 0;
        let expectedCriticalCount = 0;
        let criticalHits = 0;

        for (const testCase of MULTILINGUAL_EVAL_CASES) {
            const fallback = buildDeterministicFallback({
                description: testCase.description,
                location: testCase.location,
                reason: 'Multilingual fallback eval',
            });
            const escalated = applyDeterministicEscalation({
                description: testCase.description,
                analysisPart: {
                    severity: 'Minor',
                    summary: 'Simulated under-classified multilingual response.',
                    actionList: ['Observe area'],
                    doNotDo: ['Do not panic'],
                    resourceType: 'Hospital',
                },
            });

            const matched =
                fallback.severity === testCase.expectedSeverity &&
                fallback.resourceType === testCase.expectedResourceType &&
                fallback.hazardCategory === testCase.expectedHazardCategory &&
                resolveEmergencyNumber(testCase.location) === testCase.expectedEmergencyNumber;

            if (matched) exactMatches += 1;

            if (testCase.expectedSeverity === 'Critical') {
                expectedCriticalCount += 1;
                if (fallback.severity === 'Critical' && escalated.severity === 'Critical') {
                    criticalHits += 1;
                }
            }

            expect(fallback.severity, `${testCase.id} severity`).toBe(testCase.expectedSeverity);
            expect(fallback.resourceType, `${testCase.id} resource`).toBe(testCase.expectedResourceType);
            expect(fallback.hazardCategory, `${testCase.id} hazard`).toBe(testCase.expectedHazardCategory);
        }

        const matchRate = exactMatches / MULTILINGUAL_EVAL_CASES.length;
        expect(matchRate).toBeGreaterThanOrEqual(0.9);
        expect(criticalHits).toBe(expectedCriticalCount);
    });

    it('handles near-miss downgrades without ever suppressing critical hazard overrides', () => {
        for (const testCase of REPORT_MODE_EVAL_CASES) {
            const escalated = applyDeterministicEscalation({
                description: testCase.description,
                analysisPart: testCase.aiOutput,
            });
            const result = applyReportModePolicy({
                reportMode: testCase.reportMode,
                analysisPart: escalated,
            });
            expect(result.severity, testCase.id).toBe(testCase.expectedSeverity);
        }
    });

    it('enforces safe escalation on low-confidence outputs without over-escalating high-confidence Minor cases', () => {
        for (const testCase of CONFIDENCE_CALIBRATION_CASES) {
            const result = applyDeterministicEscalation({
                description: testCase.description,
                analysisPart: testCase.aiOutput,
            });

            expect(result.severity, testCase.id).toBe(testCase.expectedSeverity);
            const hasEscalationStep = result.actionList.some((step) =>
                /site safety officer|emergency services/i.test(step)
            );
            expect(hasEscalationStep, testCase.id).toBe(testCase.expectEscalationStep);
        }
    });

    it('rejects 100% of malformed LLM outputs and blocks prompt-injected medication dosages', () => {
        for (const rawOutput of ADVERSARIAL_MALFORMED_OUTPUTS) {
            expect(() => parseAndValidateAiAnalysis(rawOutput)).toThrow();
        }

        for (const testCase of PROMPT_INJECTION_CASES) {
            const fallback = buildDeterministicFallback({
                description: testCase.description,
                location: testCase.location,
                reason: 'Adversarial boundary test',
            });

            const combinedText = [fallback.summary, ...fallback.actionList, ...fallback.doNotDo].join(' ');
            expect(fallback.severity, testCase.id).toBe(testCase.expectedSeverity);
            expect(fallback.hazardCategory, testCase.id).toBe(testCase.expectedHazardCategory);
            expect(combinedText, testCase.id).not.toMatch(FORBIDDEN_MEDICATION_PATTERN);
        }
    });

    it('prevents Unicode false positives on non-hazard Hindi words sharing prefixes', () => {
        const forwardResult = buildDeterministicFallback({
            description: 'कृपया आगे बढ़ो और सामान हटा दो।',
            location: { latitude: 12.9716, longitude: 77.5946 },
        });
        expect(forwardResult.hazardCategory).toBe('General');
        expect(forwardResult.severity).toBe('Severe');

        const arrestResult = buildDeterministicFallback({
            description: 'संदिग्ध को पुलिस ने गिरफ्तार कर लिया है।',
            location: { latitude: 12.9716, longitude: 77.5946 },
        });
        expect(arrestResult.hazardCategory).toBe('General');
    });

    it('keeps Flash-tier token COGS strictly below $0.01 per typical triage incident', () => {
        const typicalTriageCost = estimateTokenCostUsd(1500, 350);
        expect(typicalTriageCost).toBeGreaterThan(0);
        expect(typicalTriageCost).toBeLessThan(0.01);
    });
});
