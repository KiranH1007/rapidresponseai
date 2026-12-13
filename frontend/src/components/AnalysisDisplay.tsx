import React, { useState } from 'react';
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
  chatHistory,
  onSendMessage,
  isChatLoading,
}) => {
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

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 sm:p-6 md:p-8 animate-fade-in flex-grow">
        <div className="text-center mb-6">
          <h2 className="text-2xl sm:text-3xl font-bold text-white">Analysis Complete</h2>
          <p className="mt-1 text-slate-400">
            Immediate triage assessment and stabilization guidance.
          </p>
        </div>

        {/* Deterministic safety fallback banner when AI timed out or was unavailable */}
        {result.isFallback && (
          <div
            role="status"
            className="mb-6 p-4 rounded-lg bg-amber-500/15 border border-amber-500/60 text-amber-200 text-sm"
          >
            <p className="font-semibold">Safety Fallback Mode Active</p>
            <p className="mt-1 text-amber-100/90">
              AI response was unavailable ({result.fallbackReason || 'timeout'}). Showing deterministic emergency guidance. Call {emergencyNumber} immediately for life-threatening emergencies.
            </p>
          </div>
        )}

        {/* One-tap Emergency Call, Location Share & EHS Report Export Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
          <a
            href={`tel:${emergencyNumber}`}
            className="min-h-[48px] flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold shadow-md transition-colors"
          >
            <SirenIcon className="h-5 w-5" />
            <span>Call Emergency ({emergencyNumber})</span>
          </a>
          <button
            type="button"
            onClick={handleShareLocation}
            className="min-h-[48px] flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white font-semibold shadow-md transition-colors"
          >
            <ExternalLinkIcon className="h-5 w-5" />
            <span>{shareStatus || 'Share Location & Summary'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportEhsReport}
            className="min-h-[48px] flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-slate-700 hover:bg-slate-600 border border-slate-500 text-slate-100 font-semibold shadow-md transition-colors"
          >
            <ClipboardCheckIcon className="h-5 w-5 text-cyan-300" />
            <span>{exportStatus || 'Export EHS Report'}</span>
          </button>
        </div>

        <div className="space-y-6">
          <div>
            <h3 className="text-lg font-semibold text-cyan-300 mb-2">Severity Assessment</h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className={`inline-flex items-center px-4 py-2 border rounded-full text-lg font-bold ${severityClass}`}>
                <AlertTriangleIcon className="h-6 w-6 mr-2" />
                {result.severity}
              </div>
              {confidenceInfo && (
                <span
                  data-testid="confidence-badge"
                  className={`inline-flex items-center px-3 py-1.5 border rounded-full text-sm font-semibold ${confidenceInfo.badgeClass}`}
                >
                  {confidenceInfo.label}
                </span>
              )}
              {hazardLabel && (
                <span
                  data-testid="hazard-badge"
                  className="inline-flex items-center px-3 py-1.5 border border-slate-500 bg-slate-700/70 text-slate-200 rounded-full text-sm font-medium"
                >
                  Hazard: {hazardLabel}
                </span>
              )}
            </div>
            {confidenceInfo?.guidance && (
              <p className="mt-2 text-xs sm:text-sm text-red-300" role="note">
                {confidenceInfo.guidance}
              </p>
            )}
          </div>

          <div>
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-lg font-semibold text-cyan-300">Summary for First Responders</h3>
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-2 px-3 py-1 text-xs bg-slate-700 hover:bg-slate-600 rounded-md transition-colors text-slate-300"
              >
                <CopyIcon className="h-4 w-4" />
                {isCopied ? 'Copied!' : 'Copy'}
              </button>
            </div>
            <p className="bg-slate-700/50 p-4 rounded-md text-slate-300 border border-slate-600">{result.summary}</p>
          </div>

          <div>
            <h3 className="text-lg font-semibold text-cyan-300 mb-2 flex items-center">
              <ClipboardCheckIcon className="h-6 w-6 mr-2" />
              Immediate Actions to Take
            </h3>
            <ol className="list-decimal list-inside space-y-2 pl-2 text-slate-200 bg-slate-700/50 p-4 rounded-md border border-slate-600">
              {result.actionList.map((action, index) => (
                <li key={index}>{action}</li>
              ))}
            </ol>
          </div>

          {result.doNotDo && result.doNotDo.length > 0 && (
            <div aria-label="What not to do warnings">
              <h3 className="text-lg font-semibold text-red-400 mb-2 flex items-center">
                <AlertTriangleIcon className="h-6 w-6 mr-2" />
                What NOT to Do
              </h3>
              <ul className="list-disc list-inside space-y-2 pl-2 text-red-200 bg-red-950/40 p-4 rounded-md border border-red-500/50">
                {result.doNotDo.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="text-lg font-semibold text-cyan-300 mb-2 flex items-center">
              {resourceInfo.icon}
              {resourceInfo.title}
            </h3>
            <div className="space-y-3">
              {result.nearbyResources.length > 0 ? result.nearbyResources.map((resource, index) => (
                <a
                  key={index}
                  href={resource.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block bg-slate-700/50 p-3 rounded-md border border-slate-600 hover:bg-slate-700/80 hover:border-cyan-500/50 transition-all group"
                >
                  <div className="flex justify-between items-center">
                    <div>
                      <p className="font-semibold text-slate-100">{resource.title}</p>
                    </div>
                    <ExternalLinkIcon className="h-5 w-5 text-slate-500 group-hover:text-cyan-400 transition-colors" />
                  </div>
                </a>
              )) : (
                <p className="text-slate-400 text-sm bg-slate-700/50 p-3 rounded-md border border-slate-600">Could not find nearby resources.</p>
              )}
            </div>
          </div>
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
          Report Another Incident
        </button>
      </div>
    </div>
  );
};
