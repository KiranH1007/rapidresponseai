/**
 * App-Only Enterprise Shell
 *
 * Provides top-level navigation between Login, Company/Site Setup Wizard,
 * Admin Console, Hardened Worker Intake, and the EHS Control Room. Zero
 * marketing pages live inside the application shell.
 */
import React, { useState, useCallback } from 'react';
import { EhsControlRoom, type ControlRoomIncident } from '../components/EhsControlRoom';
import { ShieldPulseIcon } from '../components/icons/ShieldPulseIcon';
import { enterpriseApi, type EnterpriseApiClient } from '../services/enterpriseApi';
import type { IncidentRecord, Location } from '../types';
import type {
  AuthSessionResponse,
  EnterpriseView,
  OrganizationRecord,
  SiteRecord,
} from '../types/enterprise';
import type { EmergencySubmitOptions } from '../components/EmergencyForm';
import { AdminConsolePage } from './AdminConsolePage';
import { LoginPage } from './LoginPage';
import { SetupWizardPage } from './SetupWizardPage';
import { WorkerIntakePage } from './WorkerIntakePage';

export interface EnterpriseShellProps {
  /** Optional API client override for testing or custom base transports. */
  api?: EnterpriseApiClient;
  /** Optional initial route view. */
  initialView?: EnterpriseView;
  /** Optional initial authenticated session restored by parent. */
  initialSession?: AuthSessionResponse | null;
  /** Optional incident list passed from parent state. */
  incidents?: ControlRoomIncident[];
  /** Optional status update handler forwarded to EHS Control Room. */
  onUpdateIncidentStatus?: (id: string, status: IncidentRecord['status']) => void;
  /** Optional callback fired when a worker submits an incident from WorkerIntakePage. */
  onWorkerIncidentSubmit?: (
    description: string,
    image: File | null,
    location: Location | null,
    options?: EmergencySubmitOptions,
    session?: AuthSessionResponse | null
  ) => void;
  /** Indicates whether displayed incidents are backed by persistent database storage. */
  isPersistent?: boolean;
}

const NAV_ITEMS: ReadonlyArray<{ id: EnterpriseView; label: string }> = [
  { id: 'intake', label: 'Worker Intake' },
  { id: 'console', label: 'EHS Control Room' },
  { id: 'admin', label: 'Admin Console' },
  { id: 'setup', label: 'Site Setup' },
  { id: 'login', label: 'Sign In' },
];

/**
 * Renders the authenticated app-only enterprise navigation shell.
 *
 * Args:
 *     props (EnterpriseShellProps): View defaults, session context, incident handlers, and API client.
 *
 * Returns:
 *     React.ReactElement: Enterprise workspace connecting all 5 operational views.
 */
export const EnterpriseShell: React.FC<EnterpriseShellProps> = ({
  api = enterpriseApi,
  initialView = 'login',
  initialSession = null,
  incidents = [],
  onUpdateIncidentStatus,
  onWorkerIncidentSubmit,
  isPersistent = false,
}) => {
  const [view, setView] = useState<EnterpriseView>(initialView);
  const [session, setSession] = useState<AuthSessionResponse | null>(initialSession);
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>(
    initialSession?.organizations ?? []
  );
  const [sites, setSites] = useState<SiteRecord[]>(
    initialSession?.activeSite ? [initialSession.activeSite] : []
  );
  const [activeSiteId, setActiveSiteId] = useState<string | null>(
    initialSession?.activeSite?.id ?? null
  );

  const activeOrg = organizations[0] || {
    id: session?.actor.orgId || '',
    name: 'Rapid Response Tenant',
    industry: 'Manufacturing',
    planTier: 'site' as const,
    retentionDays: 90,
    createdAt: '',
  };

  const activeSite = sites.find((s) => s.id === activeSiteId) || sites[0] || null;

  const handleAuthenticated = useCallback((nextSession: AuthSessionResponse) => {
    setSession(nextSession);
    if (nextSession.organizations?.length) {
      setOrganizations(nextSession.organizations);
    }
    if (nextSession.activeSite) {
      setSites((prev) =>
        prev.some((s) => s.id === nextSession.activeSite?.id)
          ? prev
          : [nextSession.activeSite!, ...prev]
      );
      setActiveSiteId(nextSession.activeSite.id);
    }
    setView(nextSession.organizations?.length ? 'console' : 'setup');
  }, []);

  const handleSetupComplete = useCallback(
    ({ organization, site }: { organization: OrganizationRecord; site: SiteRecord }) => {
      setOrganizations((prev) => [organization, ...prev]);
      setSites((prev) => [site, ...prev]);
      setActiveSiteId(site.id);
      setView('admin');
    },
    []
  );

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session view even if server is already unreachable.
    }
    setSession(null);
    setView('login');
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-slate-900/90 px-4 py-3">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldPulseIcon className="h-6 w-6 text-cyan-400 shrink-0" />
            <div>
              <h1 className="text-sm sm:text-base font-bold text-white leading-tight">
                Rapid Response AI
              </h1>
              <p className="text-[11px] text-slate-400">
                Enterprise EHS Triage · App Console
              </p>
            </div>
          </div>

          <nav aria-label="Enterprise application navigation" className="flex flex-wrap items-center gap-1.5">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={view === item.id ? 'page' : undefined}
                onClick={() => setView(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  view === item.id
                    ? 'bg-cyan-600/30 text-cyan-200 border border-cyan-500/50'
                    : 'text-slate-300 hover:bg-slate-800 border border-transparent'
                }`}
              >
                {item.label}
              </button>
            ))}

            {session && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="ml-1 rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs text-slate-300"
              >
                Sign Out
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto">
        {view === 'login' && (
          <LoginPage onAuthenticated={handleAuthenticated} api={api} />
        )}

        {view === 'setup' && (
          <SetupWizardPage onComplete={handleSetupComplete} api={api} />
        )}

        {view === 'admin' && (
          <AdminConsolePage
            orgId={activeOrg.id}
            orgName={activeOrg.name}
            sites={sites}
            activeSiteId={activeSiteId}
            onSelectSite={setActiveSiteId}
            api={api}
          />
        )}

        {view === 'intake' && (
          <WorkerIntakePage
            api={api}
            initialSession={session}
            primaryEmergencyNumber={activeSite?.emergencyNumber}
            onSubmitIncident={(description, image, location, options, activeSession) => {
              onWorkerIncidentSubmit?.(description, image, location, options, activeSession);
            }}
          />
        )}

        {view === 'console' && (
          <EhsControlRoom
            incidents={incidents}
            isPersistent={isPersistent}
            siteLabel={activeSite?.name}
            onUpdateStatus={(id, status) => onUpdateIncidentStatus?.(id, status)}
            onNewFieldReport={() => setView('intake')}
          />
        )}
      </main>
    </div>
  );
};
