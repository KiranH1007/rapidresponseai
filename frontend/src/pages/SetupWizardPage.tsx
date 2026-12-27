/**
 * Multi-Step Company & Site Setup Wizard
 *
 * Guides an Org Admin through creating an organization tenant and registering
 * their first industrial site with GPS geofence radius, localized emergency
 * number, and 4-digit Shift PIN for BYOD worker intake.
 */
import React, { useState } from 'react';
import { LifeSafetyBanner } from '../components/LifeSafetyBanner';
import { AlertTriangleIcon } from '../components/icons/AlertTriangleIcon';
import { ClipboardCheckIcon } from '../components/icons/ClipboardCheckIcon';
import { enterpriseApi, type EnterpriseApiClient } from '../services/enterpriseApi';
import type { OrganizationRecord, PlanTier, SiteRecord } from '../types/enterprise';

export interface SetupWizardPageProps {
  /** Invoked after organization and primary site creation completes. */
  onComplete: (result: { organization: OrganizationRecord; site: SiteRecord }) => void;
  /** Optional API client override for deterministic testing. */
  api?: EnterpriseApiClient;
}

const PLAN_OPTIONS: ReadonlyArray<{ id: PlanTier; label: string; summary: string }> = [
  { id: 'trial', label: 'Pilot Trial', summary: '1 site · Shadow pilot evaluation' },
  { id: 'site', label: 'Flat Site', summary: 'Unlimited BYOD workers per plant' },
  { id: 'enterprise', label: 'Enterprise', summary: 'Multi-site · SSO · Audit retention' },
];

/**
 * Renders the 3-step Company and Site onboarding wizard.
 *
 * Args:
 *     props (SetupWizardPageProps): Completion callback and optional API client.
 *
 * Returns:
 *     React.ReactElement: Accessible multi-step onboarding workflow.
 */
export const SetupWizardPage: React.FC<SetupWizardPageProps> = ({
  onComplete,
  api = enterpriseApi,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Organization fields
  const [orgName, setOrgName] = useState('');
  const [industry, setIndustry] = useState('Manufacturing');
  const [planTier, setPlanTier] = useState<PlanTier>('site');
  const [retentionDays, setRetentionDays] = useState('90');

  // Step 2: Site & geofence fields
  const [siteName, setSiteName] = useState('');
  const [lat, setLat] = useState('12.9716');
  const [lng, setLng] = useState('77.5946');
  const [geofenceRadiusM, setGeofenceRadiusM] = useState('500');
  const [emergencyNumber, setEmergencyNumber] = useState('112');
  const [shiftPin, setShiftPin] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validateStep1 = (): boolean => {
    if (orgName.trim().length < 2) {
      setError('Enter an organization name (at least 2 characters).');
      return false;
    }
    if (!industry.trim()) {
      setError('Specify your industry sector.');
      return false;
    }
    const parsedRetention = Number(retentionDays);
    if (!Number.isFinite(parsedRetention) || parsedRetention < 7 || parsedRetention > 3650) {
      setError('Retention window must be between 7 and 3650 days.');
      return false;
    }
    setError(null);
    return true;
  };

  const validateStep2 = (): boolean => {
    if (siteName.trim().length < 2) {
      setError('Enter a site or plant name.');
      return false;
    }
    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    if (
      !Number.isFinite(parsedLat) ||
      parsedLat < -90 ||
      parsedLat > 90 ||
      !Number.isFinite(parsedLng) ||
      parsedLng < -180 ||
      parsedLng > 180
    ) {
      setError('Provide valid GPS coordinates (Lat -90..90, Lng -180..180).');
      return false;
    }
    const parsedRadius = Number(geofenceRadiusM);
    if (!Number.isFinite(parsedRadius) || parsedRadius < 50 || parsedRadius > 50000) {
      setError('Geofence radius must be between 50 and 50,000 meters.');
      return false;
    }
    if (!/^\d{3,6}$/.test(emergencyNumber.trim())) {
      setError('Enter a valid numeric local emergency dispatch number (e.g. 112, 911, 999, 000).');
      return false;
    }
    // Enforce exactly 4 digits to align with rotating Shift QR BYOD gate contract.
    if (!/^\d{4}$/.test(shiftPin.trim())) {
      setError('Shift PIN must be exactly 4 digits.');
      return false;
    }
    setError(null);
    return true;
  };

  const handleNext = () => {
    if (step === 1 && validateStep1()) {
      setStep(2);
    } else if (step === 2 && validateStep2()) {
      setStep(3);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep1() || !validateStep2()) return;

    setIsSubmitting(true);
    setError(null);

    try {
      const organization = await api.createOrganization({
        name: orgName.trim(),
        industry: industry.trim(),
        planTier,
        retentionDays: Number(retentionDays),
      });

      const site = await api.createSite({
        orgId: organization.id,
        name: siteName.trim(),
        lat: Number(lat),
        lng: Number(lng),
        geofenceRadiusM: Number(geofenceRadiusM),
        emergencyNumber: emergencyNumber.trim(),
        shiftPin: shiftPin.trim(),
      });

      onComplete({ organization, site });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-2xl mx-auto">
      <LifeSafetyBanner primaryNumber={emergencyNumber} />

      <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-5 sm:p-6 space-y-5">
        <div className="border-b border-slate-800 pb-4">
          <h2 className="text-xl font-bold text-white">Company &amp; Site Setup Wizard</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure your tenant boundary, geofenced plant perimeter, and BYOD 4-digit Shift PIN.
          </p>
          <ol className="flex items-center gap-2 mt-4" aria-label="Setup progress">
            {[
              { id: 1, label: 'Organization' },
              { id: 2, label: 'Site & Geofence' },
              { id: 3, label: 'Confirm' },
            ].map((item) => (
              <li
                key={item.id}
                aria-current={step === item.id ? 'step' : undefined}
                className={`flex-1 rounded-md border px-2.5 py-1.5 text-center text-xs font-semibold ${
                  step === item.id
                    ? 'border-cyan-400 bg-cyan-600/20 text-cyan-200'
                    : step > item.id
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-700 bg-slate-950/50 text-slate-400'
                }`}
              >
                {item.id}. {item.label}
              </li>
            ))}
          </ol>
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

        <form onSubmit={handleSubmit} className="space-y-4">
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label htmlFor="setup-org-name" className="block text-xs font-semibold text-slate-300 mb-1">
                  Organization Name
                </label>
                <input
                  id="setup-org-name"
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Apex Manufacturing Pvt Ltd"
                  className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="setup-industry" className="block text-xs font-semibold text-slate-300 mb-1">
                    Industry
                  </label>
                  <input
                    id="setup-industry"
                    type="text"
                    required
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    placeholder="Manufacturing"
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
                <div>
                  <label htmlFor="setup-retention" className="block text-xs font-semibold text-slate-300 mb-1">
                    Retention Policy (Days)
                  </label>
                  <input
                    id="setup-retention"
                    type="number"
                    min={7}
                    max={3650}
                    required
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(e.target.value)}
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-slate-300">Plan Tier</legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {PLAN_OPTIONS.map((option) => (
                    <label
                      key={option.id}
                      className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                        planTier === option.id
                          ? 'border-cyan-400 bg-cyan-600/20 text-white'
                          : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <input
                        type="radio"
                        name="planTier"
                        value={option.id}
                        checked={planTier === option.id}
                        onChange={() => setPlanTier(option.id)}
                        className="sr-only"
                      />
                      <div className="text-xs font-bold">{option.label}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{option.summary}</div>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label htmlFor="setup-site-name" className="block text-xs font-semibold text-slate-300 mb-1">
                  Primary Site / Plant Name
                </label>
                <input
                  id="setup-site-name"
                  type="text"
                  required
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="Apex Plant B — Bengaluru"
                  className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="setup-lat" className="block text-xs font-semibold text-slate-300 mb-1">
                    Site Latitude
                  </label>
                  <input
                    id="setup-lat"
                    type="number"
                    step="any"
                    required
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
                <div>
                  <label htmlFor="setup-lng" className="block text-xs font-semibold text-slate-300 mb-1">
                    Site Longitude
                  </label>
                  <input
                    id="setup-lng"
                    type="number"
                    step="any"
                    required
                    value={lng}
                    onChange={(e) => setLng(e.target.value)}
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="setup-geofence" className="block text-xs font-semibold text-slate-300 mb-1">
                    Geofence Radius (m)
                  </label>
                  <input
                    id="setup-geofence"
                    type="number"
                    min={50}
                    max={50000}
                    required
                    value={geofenceRadiusM}
                    onChange={(e) => setGeofenceRadiusM(e.target.value)}
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
                <div>
                  <label htmlFor="setup-emergency-number" className="block text-xs font-semibold text-slate-300 mb-1">
                    Emergency Number
                  </label>
                  <input
                    id="setup-emergency-number"
                    type="text"
                    inputMode="numeric"
                    required
                    value={emergencyNumber}
                    onChange={(e) => setEmergencyNumber(e.target.value)}
                    placeholder="112"
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
                <div>
                  <label htmlFor="setup-shift-pin" className="block text-xs font-semibold text-slate-300 mb-1">
                    Initial 4-Digit Shift PIN (rotate anytime)
                  </label>
                  <input
                    id="setup-shift-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={shiftPin}
                    onChange={(e) => setShiftPin(e.target.value)}
                    placeholder="4829"
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 tracking-widest focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-400">
                Workers scan the rotating Shift QR with their own phone ($0 hardware) and verify this 4-digit PIN inside the geofence.
              </p>
            </div>
          )}

          {step === 3 && (
            <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                <ClipboardCheckIcon className="h-4 w-4" />
                <span>Review Organization &amp; Site Configuration</span>
              </div>
              <dl className="grid grid-cols-2 gap-y-2 gap-x-4 text-slate-300">
                <dt className="text-slate-400">Organization</dt>
                <dd className="font-semibold text-white">{orgName}</dd>
                <dt className="text-slate-400">Industry / Plan</dt>
                <dd className="capitalize">{industry} · {planTier}</dd>
                <dt className="text-slate-400">Retention</dt>
                <dd>{retentionDays} days</dd>
                <dt className="text-slate-400">Site Name</dt>
                <dd className="font-semibold text-white">{siteName}</dd>
                <dt className="text-slate-400">Coordinates</dt>
                <dd>{Number(lat).toFixed(4)}, {Number(lng).toFixed(4)}</dd>
                <dt className="text-slate-400">Geofence Radius</dt>
                <dd>{geofenceRadiusM} m</dd>
                <dt className="text-slate-400">Emergency Dispatch</dt>
                <dd>{emergencyNumber}</dd>
                <dt className="text-slate-400">Shift PIN</dt>
                <dd aria-label="Shift PIN configured">•••• (hashed server-side)</dd>
              </dl>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep((prev) => (prev === 3 ? 2 : 1));
              }}
              disabled={step === 1 || isSubmitting}
              className="rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-4 py-2 text-xs font-semibold text-slate-200"
            >
              Back
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="rounded-lg bg-cyan-600 hover:bg-cyan-700 px-5 py-2 text-xs font-semibold text-white"
              >
                Continue
              </button>
            ) : (
              <button
                type="submit"
                disabled={isSubmitting}
                className="rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white"
              >
                {isSubmitting ? 'Creating Tenant...' : 'Create Organization & Site'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
