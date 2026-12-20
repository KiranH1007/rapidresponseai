import React from 'react';
import { InfoIcon } from './icons/InfoIcon';
import { ShieldPulseIcon } from './icons/ShieldPulseIcon';

export type WorkspaceTab = 'field' | 'console';

interface HeaderProps {
  activeTab?: WorkspaceTab;
  onSelectTab?: (tab: WorkspaceTab) => void;
  openIncidentCount?: number;
  onToggleHelp?: () => void;
  onOpenEnterprise?: () => void;
}

/**
 * Industrial site navigation header switching between zero-login Field Intake,
 * the EHS Control Room console, and the optional Enterprise multi-tenant shell.
 *
 * Args:
 *     props (HeaderProps): Active workspace tab, switcher callback, open count, help toggle, and enterprise toggle.
 *
 * Returns:
 *     React.ReactElement: Responsive sticky header bar.
 */
export const Header: React.FC<HeaderProps> = ({
  activeTab = 'field',
  onSelectTab,
  openIncidentCount = 0,
  onToggleHelp,
  onOpenEnterprise,
}) => {
  return (
    <header className="bg-slate-900/90 border-b border-slate-800 backdrop-blur-sm sticky top-0 z-20">
      <div className="max-w-5xl mx-auto px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-cyan-500/15 border border-cyan-400/40 shadow-sm">
              <ShieldPulseIcon className="h-6 w-6 text-cyan-300" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-white leading-tight">
                Rapid Response AI
              </h1>
              <p className="text-[11px] text-slate-400 leading-tight">
                Apex Plant B · Bengaluru · Zero-Login Field Kiosk
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onSelectTab && (
              <nav aria-label="Workspace view" className="inline-flex rounded-lg bg-slate-800 p-1 border border-slate-700">
                <button
                  type="button"
                  onClick={() => onSelectTab('field')}
                  aria-pressed={activeTab === 'field'}
                  className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors ${
                    activeTab === 'field'
                      ? 'bg-cyan-600 text-white shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Field Intake
                </button>
                <button
                  type="button"
                  onClick={() => onSelectTab('console')}
                  aria-pressed={activeTab === 'console'}
                  className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors inline-flex items-center gap-1.5 ${
                    activeTab === 'console'
                      ? 'bg-cyan-600 text-white shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <span>EHS Control Room</span>
                  {openIncidentCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                      {openIncidentCount}
                    </span>
                  )}
                </button>
              </nav>
            )}

            {onOpenEnterprise && (
              <button
                type="button"
                onClick={onOpenEnterprise}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-cyan-500/40 text-xs sm:text-sm font-medium text-cyan-200 hover:text-white transition-colors"
                title="Open Enterprise Admin, BYOD Intake & Auth Shell"
              >
                Enterprise
              </button>
            )}

            {onToggleHelp && (
              <button
                type="button"
                onClick={onToggleHelp}
                aria-label="How to use Rapid Response AI"
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition-colors"
                title="System Guide & Safety Boundaries"
              >
                <InfoIcon className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
