/**
 * Enterprise Admin Console
 *
 * Tabbed management console for org/site administrators covering Users & Roles,
 * pre-approved BYOD Worker Phone Allowlist (with instant revoke), Rotating
 * Shift QR + 4-digit PIN generation, optional Shared Bay Kiosks, Tenant SOPs,
 * and Outbound Webhooks (never displaying secrets).
 */
import React, { useState, useEffect, useCallback } from 'react';
import { LifeSafetyBanner } from '../components/LifeSafetyBanner';
import { AlertTriangleIcon } from '../components/icons/AlertTriangleIcon';
import { ClipboardCheckIcon } from '../components/icons/ClipboardCheckIcon';
import { CopyIcon } from '../components/icons/CopyIcon';
import {
  enterpriseApi,
  type EnterpriseApiClient,
  type UserWithMembership,
} from '../services/enterpriseApi';
import type { HazardCategory } from '../types';
import type {
  KioskDeviceRecord,
  MemberRole,
  ShiftQrMintResult,
  SiteRecord,
  SopRecord,
  WebhookChannel,
  WebhookEndpointRecord,
  WebhookTestResult,
  WorkerAllowlistRecord,
} from '../types/enterprise';

export type AdminTabId =
  | 'users'
  | 'allowlist'
  | 'shift_qr'
  | 'kiosks'
  | 'sops'
  | 'webhooks';

export interface AdminConsolePageProps {
  orgId: string;
  orgName: string;
  sites: SiteRecord[];
  activeSiteId?: string | null;
  onSelectSite?: (siteId: string) => void;
  api?: EnterpriseApiClient;
  initialTab?: AdminTabId;
  initialUsers?: UserWithMembership[];
  initialAllowlist?: WorkerAllowlistRecord[];
  initialKiosks?: KioskDeviceRecord[];
  initialSops?: SopRecord[];
  initialWebhooks?: WebhookEndpointRecord[];
  initialShiftQr?: ShiftQrMintResult | null;
  /** Skips automatic initial fetch when state is preloaded by parent or tests. */
  skipInitialLoad?: boolean;
}

const ADMIN_TABS: ReadonlyArray<{ id: AdminTabId; label: string }> = [
  { id: 'users', label: 'Users & Roles' },
  { id: 'allowlist', label: 'Worker Phone Allowlist' },
  { id: 'shift_qr', label: 'Shift QR & PIN' },
  { id: 'kiosks', label: 'Shared Bay Kiosks' },
  { id: 'sops', label: 'Tenant SOPs' },
  { id: 'webhooks', label: 'Outbound Webhooks' },
];

const ROLE_OPTIONS: ReadonlyArray<{ id: MemberRole; label: string }> = [
  { id: 'org_admin', label: 'Org Admin' },
  { id: 'ehs_officer', label: 'EHS Officer' },
  { id: 'shift_supervisor', label: 'Shift Supervisor' },
  { id: 'viewer', label: 'Viewer' },
];

const HAZARD_OPTIONS: ReadonlyArray<HazardCategory> = [
  'Thermal_Fire',
  'Chemical_Hazmat',
  'Electrical',
  'Machinery_Crush',
  'Fall_Trauma',
  'Medical_Cardiac',
  'Security_Threat',
  'General',
];

/**
 * Renders the multi-tenant Enterprise Admin Console across six focused tabs.
 *
 * Args:
 *     props (AdminConsolePageProps): Active org/site context, optional preloaded state, and API client.
 *
 * Returns:
 *     React.ReactElement: Tabbed enterprise administration workspace.
 */
export const AdminConsolePage: React.FC<AdminConsolePageProps> = ({
  orgId,
  orgName,
  sites,
  activeSiteId,
  onSelectSite,
  api = enterpriseApi,
  initialTab = 'allowlist',
  initialUsers = [],
  initialAllowlist = [],
  initialKiosks = [],
  initialSops = [],
  initialWebhooks = [],
  initialShiftQr = null,
  skipInitialLoad = false,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTabId>(initialTab);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(
    activeSiteId || sites[0]?.id || ''
  );

  const [users, setUsers] = useState<UserWithMembership[]>(initialUsers);
  const [allowlist, setAllowlist] = useState<WorkerAllowlistRecord[]>(initialAllowlist);
  const [kiosks, setKiosks] = useState<KioskDeviceRecord[]>(initialKiosks);
  const [sops, setSops] = useState<SopRecord[]>(initialSops);
  const [webhooks, setWebhooks] = useState<WebhookEndpointRecord[]>(initialWebhooks);
  const [shiftQr, setShiftQr] = useState<ShiftQrMintResult | null>(initialShiftQr);
  const [webhookTestResults, setWebhookTestResults] = useState<Record<string, WebhookTestResult>>({});

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Users form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('ehs_officer');

  // Allowlist form state
  const [workerPhone, setWorkerPhone] = useState('');
  const [workerName, setWorkerName] = useState('');
  const [contractorOrg, setContractorOrg] = useState('');

  // Shift QR form state
  const [shiftLabel, setShiftLabel] = useState('Shift A');

  // Shared bay kiosk form state
  const [kioskLabel, setKioskLabel] = useState('');
  const [latestKioskToken, setLatestKioskToken] = useState<string | null>(null);

  // SOP form state
  const [sopCode, setSopCode] = useState('');
  const [sopTitle, setSopTitle] = useState('');
  const [sopDirective, setSopDirective] = useState('');
  const [sopCategory, setSopCategory] = useState<HazardCategory>('Chemical_Hazmat');
  const [bulkFormat, setBulkFormat] = useState<'json' | 'markdown'>('json');
  const [bulkContent, setBulkContent] = useState('');

  // Webhook form state
  const [hookChannel, setHookChannel] = useState<WebhookChannel>('slack');
  const [hookUrl, setHookUrl] = useState('');
  const [hookSecret, setHookSecret] = useState('');

  const activeSite = sites.find((s) => s.id === selectedSiteId) || sites[0] || null;

  const clearFeedback = () => {
    setError(null);
    setNotice(null);
  };

  const loadTabData = useCallback(async () => {
    if (!orgId) return;
    try {
      if (activeTab === 'users') {
        setUsers(await api.listUsers(orgId));
      } else if (activeTab === 'allowlist' && selectedSiteId) {
        setAllowlist(await api.listAllowlist(selectedSiteId));
      } else if (activeTab === 'kiosks' && selectedSiteId) {
        setKiosks(await api.listKiosks(selectedSiteId));
      } else if (activeTab === 'sops') {
        setSops(await api.listSops(selectedSiteId || null));
      } else if (activeTab === 'webhooks') {
        setWebhooks(await api.listWebhooks(selectedSiteId || null));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load records.');
    }
  }, [activeTab, api, orgId, selectedSiteId]);

  useEffect(() => {
    if (skipInitialLoad) return;
    void loadTabData();
  }, [loadTabData, skipInitialLoad]);

  const handleSiteChange = (siteId: string) => {
    setSelectedSiteId(siteId);
    onSelectSite?.(siteId);
  };

  const runAction = async (action: () => Promise<void>, successMessage?: string) => {
    clearFeedback();
    setBusy(true);
    try {
      await action();
      if (successMessage) setNotice(successMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    await runAction(async () => {
      const created = await api.inviteUser(orgId, {
        email: inviteEmail.trim(),
        displayName: inviteName.trim() || undefined,
        role: inviteRole,
        siteId: selectedSiteId || null,
      });
      setUsers((prev) => [created, ...prev]);
      setInviteEmail('');
      setInviteName('');
    }, 'Team member invited.');
  };

  const handleRoleChange = async (membershipId: string, role: MemberRole) => {
    await runAction(async () => {
      const updated = await api.updateUserRole(orgId, membershipId, role);
      setUsers((prev) =>
        prev.map((entry) =>
          entry.membership.id === membershipId ? { ...entry, membership: updated } : entry
        )
      );
    }, 'Member role updated.');
  };

  const handleAddWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSiteId || !workerPhone.trim() || !workerName.trim()) return;
    await runAction(async () => {
      const added = await api.addAllowlistWorker({
        siteId: selectedSiteId,
        phone: workerPhone.trim(),
        displayName: workerName.trim(),
        contractorOrg: contractorOrg.trim() || undefined,
      });
      setAllowlist((prev) => [added, ...prev]);
      setWorkerPhone('');
      setWorkerName('');
      setContractorOrg('');
    }, 'Worker added to pre-approved BYOD allowlist.');
  };

  const handleRevokeWorker = async (id: string) => {
    await runAction(async () => {
      const updated = await api.revokeAllowlistWorker(id);
      setAllowlist((prev) => prev.map((row) => (row.id === id ? updated : row)));
    }, 'Worker access revoked immediately.');
  };

  const handleGenerateShiftQr = async () => {
    if (!selectedSiteId) return;
    await runAction(async () => {
      const result = await api.mintShiftQr(selectedSiteId, shiftLabel.trim() || 'Shift A');
      setShiftQr(result);
    }, 'Signed rotating Shift QR generated.');
  };

  const handleRotateShiftQr = async () => {
    if (!selectedSiteId) return;
    await runAction(async () => {
      const result = await api.rotateShiftQr(selectedSiteId, shiftLabel.trim() || 'Shift A');
      setShiftQr(result);
    }, 'Shift QR secret rotated — previous QR codes are now rejected.');
  };

  const handleCreateKiosk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSiteId || !kioskLabel.trim()) return;
    await runAction(async () => {
      const result = await api.createKiosk(selectedSiteId, kioskLabel.trim());
      setKiosks((prev) => [result.kiosk, ...prev]);
      setLatestKioskToken(result.deviceToken ?? null);
      setKioskLabel('');
    }, 'Shared bay kiosk registered.');
  };

  const handleRevokeKiosk = async (id: string) => {
    await runAction(async () => {
      const updated = await api.revokeKiosk(id);
      setKiosks((prev) => prev.map((k) => (k.id === id ? updated : k)));
    }, 'Shared bay kiosk revoked.');
  };

  const handleCreateSop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sopCode.trim() || !sopTitle.trim() || !sopDirective.trim()) return;
    await runAction(async () => {
      const created = await api.createSop({
        siteId: selectedSiteId || null,
        hazardCategory: sopCategory,
        code: sopCode.trim(),
        title: sopTitle.trim(),
        directive: sopDirective.trim(),
      });
      setSops((prev) => [created, ...prev]);
      setSopCode('');
      setSopTitle('');
      setSopDirective('');
    }, 'Tenant SOP saved.');
  };

  const handleBulkImportSops = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkContent.trim()) return;
    await runAction(async () => {
      const imported = await api.uploadSopsBulk(
        bulkContent.trim(),
        bulkFormat,
        selectedSiteId || null
      );
      setSops((prev) => [...imported, ...prev]);
      setBulkContent('');
    }, `Imported SOP entries (${bulkFormat.toUpperCase()}).`);
  };

  const handleSopFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isMarkdown = file.name.toLowerCase().endsWith('.md') || file.type === 'text/markdown';
    setBulkFormat(isMarkdown ? 'markdown' : 'json');
    const text = await file.text();
    setBulkContent(text);
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hookUrl.trim()) return;
    await runAction(async () => {
      const created = await api.createWebhook({
        siteId: selectedSiteId || null,
        channel: hookChannel,
        targetUrl: hookUrl.trim(),
        signingSecret: hookSecret.trim() || undefined,
      });
      setWebhooks((prev) => [created, ...prev]);
      // Clear sensitive inputs immediately after submission so secrets do not linger in state.
      setHookUrl('');
      setHookSecret('');
    }, 'Outbound webhook endpoint created (URL encrypted & secret hashed server-side).');
  };

  const handleTestWebhook = async (id: string) => {
    await runAction(async () => {
      const result = await api.testWebhook(id);
      setWebhookTestResults((prev) => ({ ...prev, [id]: result }));
    }, 'Webhook test triggered.');
  };

  const handleToggleWebhook = async (id: string, active: boolean) => {
    await runAction(async () => {
      const updated = await api.toggleWebhook(id, active);
      setWebhooks((prev) => prev.map((w) => (w.id === id ? updated : w)));
    }, active ? 'Webhook enabled.' : 'Webhook paused.');
  };

  const copyText = async (value: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      setNotice('Copied to clipboard.');
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <LifeSafetyBanner primaryNumber={activeSite?.emergencyNumber} compact />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-700/80 pb-4">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
            {orgName} · Admin Console
          </span>
          <h2 className="text-xl sm:text-2xl font-bold text-white mt-0.5">
            Tenant Security &amp; Access Controls
          </h2>
        </div>

        {sites.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="admin-site-selector" className="text-xs text-slate-400">
              Active Site:
            </label>
            <select
              id="admin-site-selector"
              value={selectedSiteId}
              onChange={(e) => handleSiteChange(e.target.value)}
              className="rounded-lg border border-slate-600 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-100"
            >
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Admin console sections"
        className="flex flex-wrap gap-1.5 rounded-lg border border-slate-700 bg-slate-900/70 p-1.5"
      >
        {ADMIN_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => {
              clearFeedback();
              setActiveTab(tab.id);
            }}
            className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === tab.id
                ? 'bg-cyan-600/30 text-cyan-200 border border-cyan-500/50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-500/50 bg-red-950/50 px-3 py-2.5 text-xs text-red-200"
        >
          <AlertTriangleIcon className="h-4 w-4 text-red-300 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2.5 text-xs text-emerald-200"
        >
          <ClipboardCheckIcon className="h-4 w-4 text-emerald-300 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB: Users & Roles */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <form
            onSubmit={handleInviteUser}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-xl border border-slate-700 bg-slate-900/50 p-4"
          >
            <input
              type="email"
              aria-label="Member email"
              placeholder="officer@plant.example.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              required
              className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <input
              type="text"
              aria-label="Member name"
              placeholder="Full name (optional)"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <select
              aria-label="Member role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as MemberRole)}
              className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white"
            >
              Invite Member
            </button>
          </form>

          <div className="space-y-2">
            {users.length === 0 ? (
              <p className="rounded-lg border border-slate-700 bg-slate-900/40 p-4 text-xs text-slate-400">
                No console users loaded yet. Invite an EHS officer or shift supervisor above.
              </p>
            ) : (
              users.map(({ user, membership }) => (
                <div
                  key={membership.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900/50 px-4 py-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-white">
                      {user.displayName || user.email}
                    </div>
                    <div className="text-slate-400">{user.email}</div>
                  </div>
                  <select
                    aria-label={`Role for ${user.email}`}
                    value={membership.role}
                    onChange={(e) =>
                      void handleRoleChange(membership.id, e.target.value as MemberRole)
                    }
                    className="rounded-md border border-slate-600 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB: Worker Phone Allowlist (BYOD) */}
      {activeTab === 'allowlist' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
            <strong>Pre-Approved BYOD Phone OTP Allowlist:</strong> Authorize frontline workers and
            contractors on their own phones ($0 hardware). Revoking a row invalidates access
            immediately on contractor exit.
          </div>

          <form
            onSubmit={handleAddWorker}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-xl border border-slate-700 bg-slate-900/50 p-4"
          >
            <input
              type="tel"
              aria-label="Worker phone number"
              placeholder="+919876543210"
              value={workerPhone}
              onChange={(e) => setWorkerPhone(e.target.value)}
              required
              className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <input
              type="text"
              aria-label="Worker display name"
              placeholder="Worker Name"
              value={workerName}
              onChange={(e) => setWorkerName(e.target.value)}
              required
              className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <input
              type="text"
              aria-label="Contractor organization"
              placeholder="Contractor Org (optional)"
              value={contractorOrg}
              onChange={(e) => setContractorOrg(e.target.value)}
              className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={busy || !selectedSiteId}
              className="rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white"
            >
              Add to Allowlist
            </button>
          </form>

          <div className="space-y-2">
            {allowlist.length === 0 ? (
              <p className="rounded-lg border border-slate-700 bg-slate-900/40 p-4 text-xs text-slate-400">
                No pre-approved BYOD worker numbers registered for this site yet.
              </p>
            ) : (
              allowlist.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900/50 px-4 py-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">{entry.displayName}</span>
                      <span className="font-mono text-slate-300">{entry.phoneMasked}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                          entry.active
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                            : 'bg-red-500/15 text-red-300 border-red-500/40'
                        }`}
                      >
                        {entry.active ? 'Active' : 'Revoked'}
                      </span>
                    </div>
                    <p className="text-slate-400 mt-0.5">
                      {entry.contractorOrg || 'Direct plant staff'}
                    </p>
                  </div>

                  {entry.active && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRevokeWorker(entry.id)}
                      aria-label={`Revoke ${entry.displayName}`}
                      className="rounded-md border border-red-500/60 bg-red-600/20 hover:bg-red-600/35 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-red-200"
                    >
                      Instant Revoke
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB: Rotating Shift QR + 4-digit PIN */}
      {activeTab === 'shift_qr' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-cyan-500/40 bg-cyan-950/30 px-4 py-3 text-xs text-cyan-100">
            <strong>Primary $0 Hardware BYOD Access:</strong> Print or display this HMAC-signed
            rotating Shift QR at the plant gate. Workers scan with their own phone and enter the
            4-digit Shift PIN inside the GPS geofence. Static unauthenticated QRs are rejected.
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-3 rounded-xl border border-slate-700 bg-slate-900/50 p-4">
            <div className="flex-1">
              <label htmlFor="shift-label-input" className="block text-xs font-semibold text-slate-300 mb-1">
                Shift Label
              </label>
              <input
                id="shift-label-input"
                type="text"
                value={shiftLabel}
                onChange={(e) => setShiftLabel(e.target.value)}
                placeholder="Shift A"
                className="w-full rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <button
              type="button"
              disabled={busy || !selectedSiteId}
              onClick={() => void handleGenerateShiftQr()}
              className="rounded-md bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
            >
              Generate Shift QR
            </button>
            <button
              type="button"
              disabled={busy || !selectedSiteId}
              onClick={() => void handleRotateShiftQr()}
              className="rounded-md border border-amber-500/60 bg-amber-600/20 hover:bg-amber-600/35 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-amber-200"
            >
              Rotate Secret &amp; QR
            </button>
          </div>

          {shiftQr && (
            <div className="rounded-xl border border-emerald-500/40 bg-slate-900/70 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-emerald-300">
                  Signed Shift Token Ready · Secret v{shiftQr.payload.secretVersion}
                </div>
                <span className="text-slate-400">
                  Expires: {new Date(shiftQr.expiresAt).toLocaleString()}
                </span>
              </div>
              <div className="rounded-md bg-slate-950 border border-slate-700 p-3 font-mono text-[11px] break-all text-slate-200">
                {shiftQr.token}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyText(shiftQr.intakeUrl)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-600 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 font-medium text-slate-200"
                >
                  <CopyIcon className="h-3.5 w-3.5" />
                  Copy Intake URL
                </button>
                <span className="text-slate-400">
                  Pair with the site&apos;s 4-digit Shift PIN at shift briefing.
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: Shared Bay Kiosks */}
      {activeTab === 'kiosks' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-xs text-amber-100">
            <strong>Optional: 1–2 shared wall tablets for no-phone zones only.</strong> Do not
            provision per-worker tablets; use BYOD Rotating Shift QR + PIN or Phone OTP everywhere else.
          </div>

          <form
            onSubmit={handleCreateKiosk}
            className="flex flex-col sm:flex-row gap-2 rounded-xl border border-slate-700 bg-slate-900/50 p-4"
          >
            <input
              type="text"
              aria-label="Bay kiosk label"
              placeholder="e.g. Paint Booth Wall Tablet #1"
              value={kioskLabel}
              onChange={(e) => setKioskLabel(e.target.value)}
              required
              className="flex-1 rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={busy || !selectedSiteId}
              className="rounded-md bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
            >
              Register Shared Tablet
            </button>
          </form>

          {latestKioskToken && (
            <div className="rounded-lg border border-amber-500/50 bg-slate-950/80 p-3 text-xs space-y-1">
              <p className="text-amber-300 font-semibold">
                One-Time Device Enrollment Token (copy now — not shown again):
              </p>
              <code className="block break-all text-slate-200 font-mono">{latestKioskToken}</code>
            </div>
          )}

          <div className="space-y-2">
            {kiosks.length === 0 ? (
              <p className="rounded-lg border border-slate-700 bg-slate-900/40 p-4 text-xs text-slate-400">
                No shared bay kiosks provisioned for this site.
              </p>
            ) : (
              kiosks.map((kiosk) => (
                <div
                  key={kiosk.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900/50 px-4 py-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-white">{kiosk.label}</div>
                    <div className="text-slate-400">
                      {kiosk.revokedAt ? `Revoked ${new Date(kiosk.revokedAt).toLocaleString()}` : 'Active shared wall device'}
                    </div>
                  </div>
                  {!kiosk.revokedAt && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRevokeKiosk(kiosk.id)}
                      className="rounded-md border border-red-500/60 bg-red-600/20 hover:bg-red-600/35 px-3 py-1.5 font-semibold text-red-200"
                    >
                      Revoke Tablet
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB: Tenant SOPs */}
      {activeTab === 'sops' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateSop}
            className="space-y-3 rounded-xl border border-slate-700 bg-slate-900/50 p-4"
          >
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              Create Tenant SOP Directive
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                aria-label="SOP code"
                placeholder="SOP-CHEM-04"
                value={sopCode}
                onChange={(e) => setSopCode(e.target.value)}
                required
                className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
              />
              <select
                aria-label="SOP hazard category"
                value={sopCategory}
                onChange={(e) => setSopCategory(e.target.value as HazardCategory)}
                className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
              >
                {HAZARD_OPTIONS.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label="SOP title"
                placeholder="Ammonia Leak Isolation"
                value={sopTitle}
                onChange={(e) => setSopTitle(e.target.value)}
                required
                className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <textarea
              rows={2}
              aria-label="SOP directive"
              placeholder="Evacuate upwind to Assembly Point B and trigger scrubber isolation..."
              value={sopDirective}
              onChange={(e) => setSopDirective(e.target.value)}
              required
              className="w-full rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
            >
              Save SOP
            </button>
          </form>

          <form
            onSubmit={handleBulkImportSops}
            className="space-y-3 rounded-xl border border-slate-700 bg-slate-900/50 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                Upload / Bulk Import SOPs (JSON or Markdown)
              </h3>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Bulk SOP format"
                  value={bulkFormat}
                  onChange={(e) => setBulkFormat(e.target.value as 'json' | 'markdown')}
                  className="rounded-md border border-slate-600 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                >
                  <option value="json">JSON</option>
                  <option value="markdown">Markdown</option>
                </select>
                <label className="cursor-pointer rounded-md border border-slate-600 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-xs text-slate-200">
                  Choose File
                  <input
                    type="file"
                    accept=".json,.md,application/json,text/markdown"
                    onChange={(e) => void handleSopFileUpload(e)}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
            <textarea
              rows={3}
              aria-label="Bulk SOP content"
              placeholder='[{"code":"SOP-ELEC-02","hazardCategory":"Electrical","title":"Arc Flash","directive":"De-energize panel before approach."}]'
              value={bulkContent}
              onChange={(e) => setBulkContent(e.target.value)}
              className="w-full rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 font-mono text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={busy || !bulkContent.trim()}
              className="rounded-md border border-cyan-500/60 bg-cyan-600/20 hover:bg-cyan-600/35 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-cyan-200"
            >
              Import SOPs
            </button>
          </form>

          <div className="space-y-2">
            {sops.length === 0 ? (
              <p className="rounded-lg border border-slate-700 bg-slate-900/40 p-4 text-xs text-slate-400">
                No tenant SOPs configured yet.
              </p>
            ) : (
              sops.map((sop) => (
                <div
                  key={sop.id}
                  className="rounded-lg border border-slate-700 bg-slate-900/50 p-3 text-xs space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-cyan-300">
                      {sop.code} · {sop.title}
                    </span>
                    <span className="rounded-full bg-slate-800 border border-slate-600 px-2 py-0.5 text-[10px] text-slate-300">
                      {sop.hazardCategory} · v{sop.version}
                    </span>
                  </div>
                  <p className="text-slate-300">{sop.directive}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB: Outbound Webhooks */}
      {activeTab === 'webhooks' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-600 bg-slate-900/50 px-4 py-2.5 text-xs text-slate-300">
            Target URLs are encrypted at rest and signing secrets are HMAC-hashed server-side.
            Secrets and full URLs are never displayed back in this console.
          </div>

          <form
            onSubmit={handleCreateWebhook}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-xl border border-slate-700 bg-slate-900/50 p-4"
          >
            <select
              aria-label="Webhook channel"
              value={hookChannel}
              onChange={(e) => setHookChannel(e.target.value as WebhookChannel)}
              className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            >
              <option value="slack">Slack</option>
              <option value="teams">Microsoft Teams</option>
              <option value="webhook">Generic HTTPS Webhook</option>
            </select>
            <input
              type="url"
              aria-label="Webhook target URL"
              placeholder="https://hooks.slack.com/..."
              value={hookUrl}
              onChange={(e) => setHookUrl(e.target.value)}
              required
              className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <input
              type="password"
              aria-label="Webhook signing secret"
              placeholder="Signing secret (optional)"
              autoComplete="new-password"
              value={hookSecret}
              onChange={(e) => setHookSecret(e.target.value)}
              className="rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white"
            >
              Add Webhook
            </button>
          </form>

          <div className="space-y-2">
            {webhooks.length === 0 ? (
              <p className="rounded-lg border border-slate-700 bg-slate-900/40 p-4 text-xs text-slate-400">
                No outbound webhook endpoints configured yet.
              </p>
            ) : (
              webhooks.map((hook) => {
                const testResult = webhookTestResults[hook.id];
                return (
                  <div
                    key={hook.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900/50 px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold uppercase text-cyan-300">{hook.channel}</span>
                        <span className="font-mono text-slate-200">{hook.targetHost}</span>
                        <span className="rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                          Secret protected
                        </span>
                      </div>
                      {testResult && (
                        <p className={`mt-1 text-[11px] ${testResult.delivered ? 'text-emerald-300' : 'text-red-300'}`}>
                          Test {testResult.delivered ? 'delivered' : 'failed'} · HTTP{' '}
                          {testResult.statusCode ?? 'N/A'} · {testResult.latencyMs} ms
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTestWebhook(hook.id)}
                        className="rounded-md border border-cyan-500/60 bg-cyan-600/20 hover:bg-cyan-600/35 px-3 py-1.5 font-semibold text-cyan-200"
                      >
                        Send Test
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleWebhook(hook.id, !hook.active)}
                        className="rounded-md border border-slate-600 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-slate-200"
                      >
                        {hook.active ? 'Pause' : 'Enable'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
