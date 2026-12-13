// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  buildEhsIncidentReport,
  buildEhsReportFilename,
  exportEhsIncidentReport,
  formatHazardCategory,
} from '../../frontend/src/utils/incidentReport';
import type { AnalysisResult } from '../../frontend/src/types';

const sampleResult: AnalysisResult = {
  severity: 'Critical',
  summary: 'Ammonia leak reported near compressor bay.',
  actionList: ['Evacuate upwind immediately.', 'Call 112 and alert site EHS.'],
  doNotDo: ['Do NOT enter confined spaces without SCBA.'],
  resourceType: 'Fire_Rescue',
  confidence: 'low',
  clarifyingQuestions: ['Is the valve isolated?', 'Are any workers showing respiratory symptoms?'],
  hazardCategory: 'Chemical_Hazmat',
  emergencyNumber: '112',
  nearbyResources: [{ title: 'City General Hospital', uri: 'https://maps.google.com/?q=12.9716,77.5946' }],
  isFallback: false,
};

describe('incidentReport utility', () => {
  it('formats hazard categories and builds colon-free UTC filenames', () => {
    expect(formatHazardCategory('Chemical_Hazmat')).toBe('Chemical / Hazmat');
    expect(formatHazardCategory(undefined)).toBe('General');
    expect(buildEhsReportFilename(new Date('2026-12-13T18:25:00.123Z'))).toBe(
      'ehs-incident-report-2026-12-13T18-25-00Z.md'
    );
  });

  it('builds a structured Markdown EHS incident report with grounded facilities and chat log', () => {
    const markdown = buildEhsIncidentReport({
      result: sampleResult,
      location: { latitude: 12.9716, longitude: 77.5946 },
      chatHistory: [
        { role: 'user', text: 'Is the valve isolated? — No' },
        { role: 'model', text: 'Maintain a 50m upwind perimeter until hazmat arrives.' },
      ],
      exportedAt: new Date('2026-12-13T18:25:00.000Z'),
    });

    expect(markdown).toContain('# Rapid Response AI — EHS Incident Report');
    expect(markdown).toContain('**Severity:** Critical');
    expect(markdown).toContain('**Hazard Category:** Chemical / Hazmat');
    expect(markdown).toContain('**AI Confidence:** LOW');
    expect(markdown).toContain('https://maps.google.com/?q=12.9716,77.5946');
    expect(markdown).toContain('1. Evacuate upwind immediately.');
    expect(markdown).toContain('- Do NOT enter confined spaces without SCBA.');
    expect(markdown).toContain('- Is the valve isolated?');
    expect(markdown).toContain('[City General Hospital](https://maps.google.com/?q=12.9716,77.5946)');
    expect(markdown).toContain('**Reporter:** Is the valve isolated? — No');
    expect(markdown).toContain('Informational first-response bystander guidance only.');
  });

  it('downloads the report via Blob URL when supported and revokes object URL', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:ehs-report');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const outcome = await exportEhsIncidentReport({
      result: sampleResult,
      location: { latitude: 12.9716, longitude: 77.5946 },
    });

    expect(outcome).toBe('downloaded');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:ehs-report');

    clickSpy.mockRestore();
  });

  it('falls back to clipboard when Blob object URLs are unavailable', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: undefined });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const outcome = await exportEhsIncidentReport({ result: sampleResult });

    expect(outcome).toBe('copied');
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('# Rapid Response AI — EHS Incident Report'));
  });
});
