/**
 * Enterprise Authentication Page (App-Only Entry)
 *
 * Provides Email/Password sign-in, account signup, Magic Link, pre-approved
 * Phone OTP, and a pluggable SSO/OIDC entry point. Always renders the offline
 * `LifeSafetyBanner` above authentication controls with zero client secrets.
 */
import React, { useState } from 'react';
import { LifeSafetyBanner } from '../components/LifeSafetyBanner';
import { AlertTriangleIcon } from '../components/icons/AlertTriangleIcon';
import { ShieldPulseIcon } from '../components/icons/ShieldPulseIcon';
import { enterpriseApi, type EnterpriseApiClient } from '../services/enterpriseApi';
import type { AuthMode, AuthSessionResponse } from '../types/enterprise';

export interface LoginPageProps {
  /** Invoked when login, signup, or OTP verification establishes a session. */
  onAuthenticated: (session: AuthSessionResponse) => void;
  /** Optional API client override for deterministic testing. */
  api?: EnterpriseApiClient;
  /** Optional tenant organization ID forwarded to magic-link and phone OTP requests. */
  orgId?: string;
  /** Optional site ID forwarded to phone OTP requests. */
  siteId?: string;
  /** Optional SSO provider name when configured server-side (e.g. "Okta OIDC"). */
  ssoProviderLabel?: string | null;
  /** Optional handler to redirect to configured SSO/OIDC authorization flow. */
  onSsoStart?: () => void;
  /** Optional default mode to display on initial render. */
  initialMode?: AuthMode;
}

const MODE_LABELS: ReadonlyArray<{ id: AuthMode; label: string }> = [
  { id: 'login', label: 'Sign In' },
  { id: 'signup', label: 'Sign Up' },
  { id: 'magic_link', label: 'Magic Link' },
  { id: 'phone_otp', label: 'Phone OTP' },
];

/**
 * Renders the enterprise login, signup, magic link, phone OTP, and SSO screen.
 *
 * Args:
 *     props (LoginPageProps): Session callback, optional SSO state, and API client.
 *
 * Returns:
 *     React.ReactElement: Accessible authentication screen with offline emergency escape hatch.
 */
export const LoginPage: React.FC<LoginPageProps> = ({
  onAuthenticated,
  api = enterpriseApi,
  orgId,
  siteId,
  ssoProviderLabel = null,
  onSsoStart,
  initialMode = 'login',
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [phone, setPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const resetMessages = () => {
    setError(null);
    setNotice(null);
  };

  const handleModeChange = (nextMode: AuthMode) => {
    setMode(nextMode);
    setOtpSent(false);
    resetMessages();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setIsSubmitting(true);

    try {
      if (mode === 'login') {
        if (!email.trim() || !password) {
          setError('Please enter both your work email and password.');
          return;
        }
        const session = await api.login(email.trim(), password);
        onAuthenticated(session);
        return;
      }

      if (mode === 'signup') {
        if (!email.trim() || password.length < 10) {
          setError('Use a valid email and a password of at least 10 characters.');
          return;
        }
        if (orgName.trim().length < 2) {
          setError('Enter your organization or company name (minimum 2 characters).');
          return;
        }
        const session = await api.signup({
          email: email.trim(),
          password,
          displayName: displayName.trim() || undefined,
          orgName: orgName.trim(),
        });
        onAuthenticated(session);
        return;
      }

      if (mode === 'magic_link') {
        if (!email.trim()) {
          setError('Please enter your work email address.');
          return;
        }
        const result = orgId
          ? await api.requestMagicLink(email.trim(), orgId)
          : await api.requestMagicLink(email.trim());
        setNotice(
          result.message ||
            'If an account matches that email, a single-use sign-in link has been dispatched.'
        );
        return;
      }

      if (mode === 'phone_otp') {
        if (!otpSent) {
          if (!phone.trim()) {
            setError('Enter your pre-approved mobile number (e.g. +919876543210).');
            return;
          }
          const result =
            orgId || siteId
              ? await api.requestPhoneOtp(phone.trim(), orgId, siteId)
              : await api.requestPhoneOtp(phone.trim());
          setOtpSent(true);
          setNotice(
            result.message || 'Verification code sent to your pre-approved phone number.'
          );
          return;
        }
        if (!/^\d{4,8}$/.test(otpCode.trim())) {
          setError('Enter the numeric verification code sent to your phone.');
          return;
        }
        const session =
          orgId || siteId
            ? await api.verifyPhoneOtp(phone.trim(), otpCode.trim(), siteId, orgId)
            : await api.verifyPhoneOtp(phone.trim(), otpCode.trim());
        onAuthenticated(session);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Authentication failed. Please try again.';
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-xl mx-auto">
      <LifeSafetyBanner />

      <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <div className="p-2 rounded-lg bg-cyan-600/20 border border-cyan-500/40">
            <ShieldPulseIcon className="h-6 w-6 text-cyan-300" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">Enterprise Console Access</h2>
            <p className="text-xs text-slate-400">
              HTTP-only cookie sessions with tenant-isolated RBAC
            </p>
          </div>
        </div>

        {/* Auth Mode Tabs */}
        <div
          role="tablist"
          aria-label="Authentication methods"
          className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-lg bg-slate-950/70 p-1 border border-slate-800"
        >
          {MODE_LABELS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              onClick={() => handleModeChange(tab.id)}
              className={`rounded-md px-2.5 py-2 text-xs font-semibold transition-colors ${
                mode === tab.id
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
            className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2.5 text-xs text-emerald-200"
          >
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <>
              <div>
                <label htmlFor="auth-org-name" className="block text-xs font-semibold text-slate-300 mb-1">
                  Organization / Company Name
                </label>
                <input
                  id="auth-org-name"
                  type="text"
                  autoComplete="organization"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Apex Manufacturing"
                  className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                />
              </div>
              <div>
                <label htmlFor="auth-display-name" className="block text-xs font-semibold text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Priya Nair"
                  className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                />
              </div>
            </>
          )}

          {(mode === 'login' || mode === 'signup' || mode === 'magic_link') && (
            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-300 mb-1">
                Work Email
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ehs@plant.example.com"
                className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
            </div>
          )}

          {(mode === 'login' || mode === 'signup') && (
            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-300 mb-1">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'Minimum 10 characters' : 'Enter password'}
                className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
            </div>
          )}

          {mode === 'phone_otp' && (
            <>
              <div>
                <label htmlFor="auth-phone" className="block text-xs font-semibold text-slate-300 mb-1">
                  Pre-Approved Mobile Number
                </label>
                <input
                  id="auth-phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+919876543210"
                  disabled={otpSent}
                  className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 disabled:opacity-60 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                />
              </div>

              {otpSent && (
                <div>
                  <label htmlFor="auth-otp-code" className="block text-xs font-semibold text-slate-300 mb-1">
                    One-Time Verification Code
                  </label>
                  <input
                    id="auth-otp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="Enter OTP code"
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 tracking-widest focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
              )}
            </>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
          >
            {isSubmitting
              ? 'Processing...'
              : mode === 'login'
              ? 'Sign In'
              : mode === 'signup'
              ? 'Create Enterprise Account'
              : mode === 'magic_link'
              ? 'Send Magic Link'
              : otpSent
              ? 'Verify OTP & Sign In'
              : 'Send Phone OTP'}
          </button>
        </form>

        {/* Pluggable SSO / OIDC Section */}
        <div className="border-t border-slate-800 pt-4 space-y-2">
          <button
            type="button"
            disabled={!ssoProviderLabel || !onSsoStart}
            onClick={() => onSsoStart?.()}
            className="w-full rounded-lg border border-slate-600 bg-slate-800/80 hover:bg-slate-700 disabled:opacity-60 disabled:cursor-not-allowed px-4 py-2 text-xs font-semibold text-slate-200 transition-colors"
          >
            {ssoProviderLabel
              ? `Continue with ${ssoProviderLabel} (SSO / OIDC)`
              : 'Continue with Enterprise SSO / OIDC (Not Configured)'}
          </button>
          <p className="text-[11px] text-center text-slate-400">
            SSO/OIDC and SAML drivers are configured server-side. No client-side secrets are stored.
          </p>
        </div>
      </div>
    </div>
  );
};
