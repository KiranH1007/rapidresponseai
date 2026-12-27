/**
 * Hardened BYOD Worker Intake Page
 *
 * Gates the field `EmergencyForm` behind either:
 *   1. Signed Rotating Shift QR + 4-digit Shift PIN + GPS geofence, OR
 *   2. Pre-Approved Phone OTP (worker allowlist with instant revoke).
 *
 * Static or empty QR tokens are rejected locally with clear guidance, and the
 * offline `LifeSafetyBanner` (`tel:112 / 911 / 999 / 000`) always remains usable.
 */
import React, { useState } from 'react';
import { EmergencyForm, type EmergencySubmitOptions } from '../components/EmergencyForm';
import { LifeSafetyBanner } from '../components/LifeSafetyBanner';
import { AlertTriangleIcon } from '../components/icons/AlertTriangleIcon';
import { ClipboardCheckIcon } from '../components/icons/ClipboardCheckIcon';
import { MapPinIcon } from '../components/icons/MapPinIcon';
import { enterpriseApi, type EnterpriseApiClient } from '../services/enterpriseApi';
import type { Location } from '../types';
import type { AuthSessionResponse } from '../types/enterprise';

export interface WorkerIntakePageProps {
  /** Invoked when an unlocked frontline worker submits an incident via EmergencyForm. */
  onSubmitIncident: (
    description: string,
    image: File | null,
    location: Location | null,
    options?: EmergencySubmitOptions,
    session?: AuthSessionResponse | null
  ) => void;
  /** Optional API client override for deterministic testing. */
  api?: EnterpriseApiClient;
  /** Optional initial QR token extracted from the launch URL query string. */
  initialQrToken?: string;
  /** Optional active site emergency number to highlight in the call bar. */
  primaryEmergencyNumber?: string;
  /** Optional existing authenticated worker session. */
  initialSession?: AuthSessionResponse | null;
}

type IntakeGateMethod = 'shift_qr' | 'phone_otp';

/**
 * Checks whether a token resembles a signed rotating Shift QR payload (`<payload>.<sig>`).
 * Static plant URLs, bare site IDs, or empty strings are rejected before hitting the API.
 */
function isPlausibleSignedShiftToken(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed || trimmed.length < 24) return false;
  const parts = trimmed.split('.');
  return parts.length === 2 && parts[0].length >= 12 && parts[1].length >= 12;
}

/**
 * Renders the zero-public-abuse BYOD worker gate and unlocks `EmergencyForm`
 * once Shift QR+PIN+geofence or allowlisted Phone OTP verification succeeds.
 *
 * Args:
 *     props (WorkerIntakePageProps): Submission handler, optional QR token, and API client.
 *
 * Returns:
 *     React.ReactElement: Hardened frontline intake workflow with offline call escape hatch.
 */
export const WorkerIntakePage: React.FC<WorkerIntakePageProps> = ({
  onSubmitIncident,
  api = enterpriseApi,
  initialQrToken = '',
  primaryEmergencyNumber,
  initialSession = null,
}) => {
  const [session, setSession] = useState<AuthSessionResponse | null>(initialSession);
  const [method, setMethod] = useState<IntakeGateMethod>('shift_qr');

  // Auto-populate signed Shift QR token from gate QR scan URL (?shiftToken=...) when present.
  const [qrToken, setQrToken] = useState(() => {
    if (initialQrToken) return initialQrToken;
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('shiftToken') ?? '';
  });
  const [shiftPin, setShiftPin] = useState('');
  const [coords, setCoords] = useState<Location | null>(null);
  const [locating, setLocating] = useState(false);

  // Pre-approved Phone OTP state
  const [phone, setPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const captureGeofenceGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('GPS is unavailable in this browser. Use Phone OTP or contact your supervisor.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        setLocating(false);
      },
      (geoErr) => {
        setError(`GPS check failed: ${geoErr.message}`);
        setLocating(false);
      }
    );
  };

  const handleVerifyShiftQr = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!isPlausibleSignedShiftToken(qrToken)) {
      setError(
        'Static or empty QR rejected. Scan today\'s rotating signed Shift QR at the plant gate or switch to Pre-Approved Phone OTP.'
      );
      return;
    }
    if (!/^\d{4}$/.test(shiftPin.trim())) {
      setError('Enter the 4-digit Shift PIN posted for your active shift.');
      return;
    }

    setIsVerifying(true);
    try {
      const verified = await api.verifyShiftQr({
        token: qrToken.trim(),
        pin: shiftPin.trim(),
        lat: coords?.latitude,
        lng: coords?.longitude,
      });
      setSession(verified);
      setShiftPin('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Shift QR verification failed. Ask your supervisor for the rotated QR.'
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handlePhoneOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsVerifying(true);

    try {
      if (!otpSent) {
        if (!phone.trim()) {
          setError('Enter your pre-approved mobile number.');
          return;
        }
        const res = await api.requestPhoneOtp(phone.trim());
        setOtpSent(true);
        setNotice(res.message || 'OTP dispatched to your pre-approved BYOD number.');
        return;
      }

      if (!/^\d{4,8}$/.test(otpCode.trim())) {
        setError('Enter the numeric verification code.');
        return;
      }
      const verified = await api.verifyPhoneOtp(phone.trim(), otpCode.trim());
      setSession(verified);
      setOtpCode('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Phone verification failed. Ensure your number is active on the site allowlist.'
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleEmergencySubmit = (
    description: string,
    image: File | null,
    location: Location | null,
    options?: EmergencySubmitOptions
  ) => {
    onSubmitIncident(description, image, location, options, session);
  };

  return (
    <div className="p-4 sm:p-6 space-y-5">
      {/* Life-Safety Escape Hatch remains active before and after intake unlock. */}
      <LifeSafetyBanner primaryNumber={primaryEmergencyNumber || session?.activeSite?.emergencyNumber} />

      {session ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/35 px-4 py-2 text-xs text-emerald-200">
            <div className="flex items-center gap-2">
              <ClipboardCheckIcon className="h-4 w-4 text-emerald-300" />
              <span>
                Verified BYOD Session ({session.actor.kind === 'shift_qr' ? 'Shift QR + PIN' : 'Allowlisted Phone OTP'})
                {session.activeSite ? ` · ${session.activeSite.name}` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSession(null);
                setOtpSent(false);
              }}
              className="text-emerald-300 hover:text-white underline"
            >
              Lock Intake
            </button>
          </div>

          <div className="rounded-xl border border-slate-700 bg-slate-800/50">
            <EmergencyForm onSubmit={handleEmergencySubmit} />
          </div>
        </div>
      ) : (
        <div className="max-w-xl mx-auto rounded-xl border border-slate-700 bg-slate-900/70 p-5 sm:p-6 space-y-5">
          <div className="border-b border-slate-800 pb-3">
            <h2 className="text-xl font-bold text-white">Frontline Worker Intake Gate</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Zero-public-abuse BYOD check ($0 hardware). Verify your shift access before reporting.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Worker verification method"
            className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-950/70 p-1 border border-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={method === 'shift_qr'}
              onClick={() => {
                setMethod('shift_qr');
                setError(null);
                setNotice(null);
              }}
              className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                method === 'shift_qr'
                  ? 'bg-cyan-600/30 text-cyan-200 border border-cyan-500/50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Shift QR + PIN + GPS
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={method === 'phone_otp'}
              onClick={() => {
                setMethod('phone_otp');
                setError(null);
                setNotice(null);
              }}
              className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                method === 'phone_otp'
                  ? 'bg-cyan-600/30 text-cyan-200 border border-cyan-500/50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Pre-Approved Phone OTP
            </button>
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

          {method === 'shift_qr' ? (
            <form onSubmit={handleVerifyShiftQr} className="space-y-4">
              <div>
                <label htmlFor="intake-qr-token" className="block text-xs font-semibold text-slate-300 mb-1">
                  Signed Shift QR Token
                </label>
                <input
                  id="intake-qr-token"
                  type="text"
                  value={qrToken}
                  onChange={(e) => setQrToken(e.target.value)}
                  placeholder="Paste scanned token (<payload>.<signature>)"
                  className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="intake-shift-pin" className="block text-xs font-semibold text-slate-300 mb-1">
                    4-Digit Shift PIN
                  </label>
                  <input
                    id="intake-shift-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={shiftPin}
                    onChange={(e) => setShiftPin(e.target.value)}
                    placeholder="••••"
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm tracking-widest text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <button
                    type="button"
                    disabled={locating}
                    onClick={captureGeofenceGps}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 px-3 py-2.5 text-xs font-semibold text-slate-200"
                  >
                    <MapPinIcon className="h-4 w-4 text-cyan-300" />
                    {locating
                      ? 'Acquiring GPS...'
                      : coords
                      ? `GPS Ready (${coords.latitude.toFixed(3)}, ${coords.longitude.toFixed(3)})`
                      : 'Verify Site Geofence GPS'}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isVerifying}
                className="w-full rounded-lg bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white"
              >
                {isVerifying ? 'Verifying Shift Access...' : 'Unlock Incident Intake'}
              </button>
            </form>
          ) : (
            <form onSubmit={handlePhoneOtpSubmit} className="space-y-4">
              <div>
                <label htmlFor="intake-phone" className="block text-xs font-semibold text-slate-300 mb-1">
                  Pre-Approved Mobile Number
                </label>
                <input
                  id="intake-phone"
                  type="tel"
                  value={phone}
                  disabled={otpSent}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+919876543210"
                  className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 disabled:opacity-60"
                />
              </div>

              {otpSent && (
                <div>
                  <label htmlFor="intake-otp" className="block text-xs font-semibold text-slate-300 mb-1">
                    One-Time Verification Code
                  </label>
                  <input
                    id="intake-otp"
                    type="text"
                    inputMode="numeric"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="Enter OTP code"
                    className="w-full rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-sm tracking-widest text-slate-100"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={isVerifying}
                className="w-full rounded-lg bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white"
              >
                {isVerifying
                  ? 'Verifying...'
                  : otpSent
                  ? 'Verify OTP & Unlock Intake'
                  : 'Send Verification OTP'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
