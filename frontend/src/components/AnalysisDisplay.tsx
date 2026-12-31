import React, { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { AnalysisResult, ChatMessage, ConfidenceLevel, Location } from '../types';
import { AlertTriangleIcon } from './icons/AlertTriangleIcon';
import { ClipboardCheckIcon } from './icons/ClipboardCheckIcon';
import { HospitalIcon } from './icons/HospitalIcon';
import { FollowUpChat } from './FollowUpChat';
import { CopyIcon } from './icons/CopyIcon';
import { ExternalLinkIcon } from './icons/ExternalLinkIcon';
import { FireExtinguisherIcon } from './icons/FireExtinguisherIcon';
import { SirenIcon } from './icons/SirenIcon';
import { exportEhsIncidentReport, formatHazardCategory } from '../utils/incidentReport';

interface AnalysisDisplayProps {
  result: AnalysisResult;
  location?: Location | null;
  onReset: () => void;
  onOpenConsole?: () => void;
  chatHistory: ChatMessage[];
  onSendMessage: (message: string) => void;
  isChatLoading: boolean;
}

const severityStyles: Record<AnalysisResult['severity'], string> = {
  Minor: 'bg-green-500/20 text-green-300 border-green-500',
  Moderate: 'bg-yellow-500/20 text-yellow-300 border-yellow-500',
  Severe: 'bg-orange-500/20 text-orange-300 border-orange-500',
  Critical: 'bg-red-500/20 text-red-300 border-red-500',
};

const confidenceMeta: Record<
  ConfidenceLevel,
  { label: string; badgeClass: string; guidance?: string }
> = {
  high: {
    label: 'Confidence: High',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/60',
  },
  medium: {
    label: 'Confidence: Medium',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/60',
  },
  low: {
    label: 'Confidence: Low — Escalate',
    badgeClass: 'bg-red-500/20 text-red-300 border-red-500/60',
    guidance:
      'Model certainty is low or scene details are ambiguous. Escalate to local emergency services or a site EHS officer immediately.',
  },
};

const resourceInfoMap = {
  Hospital: { icon: <HospitalIcon className="h-6 w-6 mr-2" />, title: 'Nearby Hospitals' },
  Ambulance: { icon: <HospitalIcon className="h-6 w-6 mr-2" />, title: 'Nearby Hospitals / Ambulance Services' },
  Fire_Rescue: { icon: <FireExtinguisherIcon className="h-6 w-6 mr-2" />, title: 'Nearby Fire Stations' },
  Police: { icon: <SirenIcon className="h-6 w-6 mr-2" />, title: 'Nearby Police Stations' },
};

/**
 * Displays structured emergency triage results, 1-tap emergency call/share actions,
 * numbered stabilization steps, "What NOT to Do" warnings, nearby facilities, and chat.
 *
 * Args:
 *     props (AnalysisDisplayProps): Triage result, optional coordinates, chat state, and handlers.
 *
 * Returns:
 *     React.ReactElement: High-contrast emergency guidance screen.
 */
export const AnalysisDisplay: React.FC<AnalysisDisplayProps> = ({
  result,
  location,
  onReset,
  onOpenConsole,
  chatHistory,
  onSendMessage,
  isChatLoading,
}) => {
  const { t } = useLanguage();
  const severityClass = severityStyles[result.severity] || 'bg-gray-500/20 text-gray-300';
  const [isCopied, setIsCopied] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const resourceInfo = resourceInfoMap[result.resourceType] || resourceInfoMap.Hospital;
  const emergencyNumber = result.emergencyNumber || '112';
  const confidenceInfo = result.confidence ? confidenceMeta[result.confidence] : null;
  const hazardLabel = result.hazardCategory ? formatHazardCategory(result.hazardCategory) : null;

  const handleCopy = async () => {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(result.summary);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    }
  };

  const handleShareLocation = async () => {
    const mapsLink = location
      ? `https://maps.google.com/?q=${location.latitude},${location.longitude}`
      : '';
    const shareText = [
      `EMERGENCY (${result.severity}): ${result.summary}`,
      location ? `Location: ${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)} (${mapsLink})` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Rapid Response AI — ${result.severity} Alert`,
          text: shareText,
          url: mapsLink || undefined,
        });
        setShareStatus('Location shared!');
        setTimeout(() => setShareStatus(null), 2500);
        return;
      } catch {
        // Fall through to clipboard copy if user cancels or share fails
      }
    }

    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareText);
      setShareStatus('Location & summary copied!');
      setTimeout(() => setShareStatus(null), 2500);
    }
  };

  const handleExportEhsReport = async () => {
    const outcome = await exportEhsIncidentReport({ result, location, chatHistory });
    if (outcome === 'downloaded') {
      setExportStatus('EHS Report Exported!');
    } else if (outcome === 'copied') {
      setExportStatus('EHS Report Copied!');
    } else {
      setExportStatus('Export Unavailable');
    }
    setTimeout(() => setExportStatus(null), 2500);
  };

  const isUrgentEscalation =
    result.severity === 'Critical' || result.severity === 'Severe' || Boolean(result.isFallback);

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 sm:p-6 animate-fade-in flex-grow space-y-5">
        {/* Compact header + severity/confidence/hazard status pills */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-700/80 pb-4">
          <h2 className="text-xl sm:text-2xl font-bold text-white">Analysis Complete</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className={`inline-flex items-center px-3 py-1 border rounded-full text-sm font-bold ${severityClass}`}>
              <AlertTriangleIcon className="h-4 w-4 mr-1.5" />
              {result.severity}
            </div>
            {confidenceInfo && (
              <span
                data-testid="confidence-badge"
                className={`inline-flex items-center px-3 py-1 border rounded-full text-xs font-semibold ${confidenceInfo.badgeClass}`}
              >
                {confidenceInfo.label}
              </span>
            )}
            {hazardLabel && (
              <span
                data-testid="hazard-badge"
                className="inline-flex items-center px-3 py-1 border border-slate-600 bg-slate-700/60 text-slate-300 rounded-full text-xs font-medium"
              >
                Hazard: {hazardLabel}
              </span>
            )}
          </div>
        </div>

        {confidenceInfo?.guidance && (
          <p className="text-xs sm:text-sm text-red-300 bg-red-950/30 border border-red-500/40 rounded-lg px-3 py-2" role="note">
            {confidenceInfo.guidance}
          </p>
        )}

        {/* Deterministic safety fallback banner when AI timed out or was unavailable */}
        {result.isFallback && (
          <div
            role="status"
            className="p-3.5 rounded-lg bg-amber-500/15 border border-amber-500/60 text-amber-200 text-sm"
          >
            <p className="font-semibold">Safety Fallback Mode Active</p>
            <p className="mt-1 text-amber-100/90">
              AI response was unavailable ({result.fallbackReason || 'timeout'}). Showing deterministic emergency guidance. Call {emergencyNumber} immediately for life-threatening emergencies.
            </p>
          </div>
        )}

        {/* Voice Transcript (shown when analyzed from multilingual audio input) */}
        {result.transcript && (
          <div className="rounded-lg bg-slate-900/60 border border-cyan-500/30 px-3.5 py-2.5 text-xs sm:text-sm text-slate-200">
            <span className="font-semibold text-cyan-300">
              Voice Transcript{result.detectedLanguage ? ` (${result.detectedLanguage})` : ''}:
            </span>{' '}
            {result.transcript}
          </div>
        )}

        {/* User-first triage flow: 1. Summary -> 2. Site SOP Match -> 3. Immediate Actions -> 4. What NOT to Do -> 5. Calm Handoff Bar */}
        <div className="space-y-4">
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <h3 className="text-base font-semibold text-cyan-300">Summary for First Responders</h3>
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs bg-slate-700 hover:bg-slate-600 rounded-md transition-colors text-slate-300"
              >
                <CopyIcon className="h-3.5 w-3.5" />
                {isCopied ? t.analysis.copied : t.analysis.copy}
              </button>
            </div>
            <p className="bg-slate-700/40 p-3.5 rounded-md text-sm sm:text-base text-slate-200 border border-slate-600/80">{result.summary}</p>
          </div>

          {result.sopReference && (
            <div
              data-testid="sop-reference"
              className="rounded-lg bg-slate-900/60 border border-cyan-500/40 p-3.5 space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-cyan-300">
                  Matched Site SOP · {result.sopReference.code}
                </span>
                {onOpenConsole && (
                  <button
                    type="button"
                    onClick={onOpenConsole}
                    className="text-xs font-medium text-cyan-200 hover:text-white underline"
                  >
                    View in EHS Control Room
                  </button>
                )}
              </div>
              <p className="text-sm font-semibold text-white">{result.sopReference.title}</p>
              <p className="text-xs sm:text-sm text-slate-300">{result.sopReference.directive}</p>
            </div>
          )}

          <div>
            <h3 className="text-base font-semibold text-cyan-300 mb-1.5 flex items-center">
              <ClipboardCheckIcon className="h-5 w-5 mr-2" />
              Immediate Actions to Take
            </h3>
            <ol className="list-decimal list-inside space-y-1.5 pl-2 text-sm sm:text-base text-slate-200 bg-slate-700/40 p-3.5 rounded-md border border-slate-600/80">
              {result.actionList.map((action, index) => (
                <li key={index}>{action}</li>
              ))}
            </ol>
          </div>

          {result.doNotDo && result.doNotDo.length > 0 && (
            <div aria-label="What not to do warnings">
              <h3 className="text-base font-semibold text-red-400 mb-1.5 flex items-center">
                <AlertTriangleIcon className="h-5 w-5 mr-2" />
                {t.analysis.whatNotToDo}
              </h3>
              <ul className="list-disc list-inside space-y-1.5 pl-2 text-sm sm:text-base text-red-200 bg-red-950/35 p-3.5 rounded-md border border-red-500/40">
                {result.doNotDo.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Calm Emergency Call + Share & EHS Report Handoff Controls */}
          <div className="rounded-lg bg-slate-900/50 border border-slate-700 p-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <a
                href={`tel:${emergencyNumber}`}
                className={`min-h-[42px] flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                  isUrgentEscalation
                    ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/60 text-amber-200'
                    : 'bg-slate-700/80 hover:bg-slate-700 border-slate-500 text-slate-100'
                }`}
              >
                <SirenIcon className="h-4 w-4" />
                <span>Call Emergency ({emergencyNumber})</span>
              </a>
              <button
                type="button"
                onClick={handleShareLocation}
                className="min-h-[42px] flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-700/70 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs sm:text-sm font-medium transition-colors"
              >
                <ExternalLinkIcon className="h-4 w-4 text-cyan-300" />
                <span>{shareStatus || t.analysis.shareLocation}</span>
              </button>
              <button
                type="button"
                onClick={handleExportEhsReport}
                className="min-h-[42px] flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-700/70 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs sm:text-sm font-medium transition-colors"
              >
                <ClipboardCheckIcon className="h-4 w-4 text-cyan-300" />
                <span>{exportStatus || t.analysis.exportReport}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Emergency number ({emergencyNumber}) is estimated from GPS — dial your local emergency line if different (e.g., 911, 112, 999, 108).
            </p>
          </div>

          {result.nearbyResources.length > 0 ? (
            <div>
              <h3 className="text-base font-semibold text-cyan-300 mb-1.5 flex items-center">
                {resourceInfo.icon}
                {resourceInfo.title}
              </h3>
              <div className="space-y-2">
                {result.nearbyResources.map((resource, index) => (
                  <a
                    key={index}
                    href={resource.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block bg-slate-700/40 p-3 rounded-md border border-slate-600/80 hover:bg-slate-700/80 hover:border-cyan-500/50 transition-all group"
                  >
                    <div className="flex justify-between items-center">
                      <p className="font-semibold text-slate-100 text-sm sm:text-base">{resource.title}</p>
                      <ExternalLinkIcon className="h-4 w-4 text-slate-500 group-hover:text-cyan-400 transition-colors" />
                    </div>
                  </a>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-slate-400 text-xs">
              {resourceInfo.title}: No grounded nearby facility links returned for these coordinates.
            </p>
          )}
        </div>
      </div>

      <div className="border-t-2 border-slate-700/50">
        <FollowUpChat
          history={chatHistory}
          onSendMessage={onSendMessage}
          isLoading={isChatLoading}
          clarifyingQuestions={result.clarifyingQuestions}
        />
      </div>

      <div className="mt-4 p-6 text-center border-t border-slate-700">
        <button
          type="button"
          onClick={onReset}
          className="px-8 py-3 bg-cyan-600 text-white font-semibold rounded-lg hover:bg-cyan-700 focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:ring-opacity-50 transition-colors"
        >
          {t.analysis.reportAnother}
        </button>
      </div>
    </div>
  );
};
