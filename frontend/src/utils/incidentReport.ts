/**
 * EHS Incident Report Formatter & Browser Export Utility
 *
 * Generates audit-ready Markdown incident briefs from structured triage output,
 * coordinates, grounded facility links, and follow-up Q&A logs for site EHS handoff.
 */
import type { AnalysisResult, ChatMessage, HazardCategory, Location } from '../types';

const HAZARD_LABELS: Record<HazardCategory, string> = {
  Thermal_Fire: 'Thermal / Fire',
  Chemical_Hazmat: 'Chemical / Hazmat',
  Electrical: 'Electrical',
  Machinery_Crush: 'Machinery / Crush',
  Fall_Trauma: 'Fall / Trauma',
  Medical_Cardiac: 'Medical / Cardiac',
  Security_Threat: 'Security Threat',
  General: 'General',
};

export interface EhsIncidentReportParams {
  result: AnalysisResult;
  location?: Location | null;
  chatHistory?: ChatMessage[];
  exportedAt?: Date;
}

/**
 * Formats a machine-readable HazardCategory enum into a human-readable EHS label.
 *
 * Args:
 *     hazardCategory (HazardCategory | undefined): Optional triage hazard classification.
 *
 * Returns:
 *     string: Display-ready hazard label.
 */
export function formatHazardCategory(hazardCategory?: HazardCategory): string {
  if (!hazardCategory) return HAZARD_LABELS.General;
  return HAZARD_LABELS[hazardCategory] ?? HAZARD_LABELS.General;
}

/**
 * Builds a filesystem-safe UTC filename for an exported EHS incident report.
 *
 * Args:
 *     exportedAt (Date): Timestamp used in the report filename (defaults to now).
 *
 * Returns:
 *     string: Sanitized Markdown filename (e.g., `ehs-incident-report-2026-12-13T18-25-00Z.md`).
 */
export function buildEhsReportFilename(exportedAt: Date = new Date()): string {
  // Replace colons and fractional seconds so the filename is valid on Windows, macOS, and Linux.
  const stamp = exportedAt.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/:/g, '-');
  return `ehs-incident-report-${stamp}.md`;
}

/**
 * Formats structured triage results, coordinates, and chat logs into a Markdown EHS brief.
 *
 * Args:
 *     params (EhsIncidentReportParams): Triage result, optional GPS coordinates, chat history, and timestamp.
 *
 * Returns:
 *     string: Audit-ready Markdown report suitable for EHS logs and responder handoff.
 */
export function buildEhsIncidentReport({
  result,
  location,
  chatHistory = [],
  exportedAt = new Date(),
}: EhsIncidentReportParams): string {
  const emergencyNumber = result.emergencyNumber || '112';
  const confidenceLabel = result.confidence ? result.confidence.toUpperCase() : 'UNSPECIFIED';
  const hazardLabel = formatHazardCategory(result.hazardCategory);
  const modeLabel = result.isFallback
    ? `Deterministic Safety Fallback (${result.fallbackReason || 'AI unavailable'})`
    : 'AI Triage + Deterministic Safety Rules';

  const locationLine = location
    ? `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)} (https://maps.google.com/?q=${location.latitude},${location.longitude})`
    : 'Not provided';

  const lines: string[] = [
    '# Rapid Response AI — EHS Incident Report',
    '',
    `- **Generated (UTC):** ${exportedAt.toISOString()}`,
    `- **Severity:** ${result.severity}`,
    `- **Hazard Category:** ${hazardLabel}`,
    `- **AI Confidence:** ${confidenceLabel}`,
    `- **Recommended Dispatch:** ${result.resourceType} (Emergency Number: ${emergencyNumber})`,
    `- **Assessment Mode:** ${modeLabel}`,
    `- **Report Type:** ${result.reportMode === 'near_miss' ? 'Near-Miss / Hazard Log' : 'Emergency Triage'}`,
    ...(result.detectedLanguage ? [`- **Detected Voice Language:** ${result.detectedLanguage}`] : []),
    ...(result.sopReference
      ? [`- **Matched Site SOP:** ${result.sopReference.code} — ${result.sopReference.title}`]
      : []),
    `- **GPS Coordinates:** ${locationLine}`,
    '',
    '## Incident Summary',
    result.summary,
    ...(result.transcript ? ['', '## Voice Transcript', result.transcript] : []),
    ...(result.sopReference
      ? ['', '## Site SOP Directive', `${result.sopReference.code}: ${result.sopReference.directive}`]
      : []),
    '',
    '## Immediate Stabilization Actions',
    ...result.actionList.map((step, index) => `${index + 1}. ${step}`),
  ];

  if (result.doNotDo && result.doNotDo.length > 0) {
    lines.push('', '## What NOT to Do (Safety Warnings)');
    lines.push(...result.doNotDo.map((warning) => `- ${warning}`));
  }

  if (result.clarifyingQuestions && result.clarifyingQuestions.length > 0) {
    lines.push('', '## Clarifying Questions Raised');
    lines.push(...result.clarifyingQuestions.map((question) => `- ${question}`));
  }

  lines.push('', '## Grounded Nearby Emergency Facilities');
  if (result.nearbyResources.length > 0) {
    lines.push(...result.nearbyResources.map((res) => `- [${res.title}](${res.uri})`));
  } else {
    lines.push('- None returned (rely on local dispatch or verified site emergency directory).');
  }

  if (chatHistory.length > 0) {
    lines.push('', '## Follow-Up Triage Log');
    lines.push(
      ...chatHistory.map(
        (entry) => `- **${entry.role === 'user' ? 'Reporter' : 'Responder AI'}:** ${entry.text}`
      )
    );
  }

  lines.push(
    '',
    '## Safety Notice',
    'Informational first-response bystander guidance only. Not a medical diagnosis, clinical prescription, or substitute for statutory emergency services.'
  );

  return lines.join('\n');
}

/**
 * Triggers a 1-click browser download of the Markdown EHS Incident Report,
 * falling back to clipboard copy if Blob URL downloads are unavailable.
 *
 * Args:
 *     params (EhsIncidentReportParams): Triage data to serialize and export.
 *
 * Returns:
 *     Promise<'downloaded' | 'copied' | 'unsupported'>: Outcome of the export attempt.
 */
export async function exportEhsIncidentReport(
  params: EhsIncidentReportParams
): Promise<'downloaded' | 'copied' | 'unsupported'> {
  const reportText = buildEhsIncidentReport(params);
  const filename = buildEhsReportFilename(params.exportedAt);

  if (typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
    const blob = new Blob([reportText], { type: 'text/markdown;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return 'downloaded';
    } finally {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(reportText);
    return 'copied';
  }

  return 'unsupported';
}
