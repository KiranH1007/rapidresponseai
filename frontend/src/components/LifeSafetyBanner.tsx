/**
 * Offline Life-Safety Escape Hatch Banner
 *
 * Renders direct `tel:` emergency dispatch links (`112`, `911`, `999`, `000`)
 * that operate natively on mobile devices with zero server, auth, or network
 * dependency so immediate life-safety always overrides session lockouts.
 */
import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { SirenIcon } from './icons/SirenIcon';

export interface LifeSafetyBannerProps {
  /** Optional site-specific primary emergency number to highlight first. */
  primaryNumber?: string;
  /** Optional compact layout for embedded headers or mobile viewports. */
  compact?: boolean;
  /** Shows an explicit note that direct dialing bypasses auth and offline outages. */
  showOfflineNote?: boolean;
}

const EMERGENCY_NUMBERS: ReadonlyArray<{ number: string; region: string }> = [
  { number: '112', region: 'EU / India' },
  { number: '911', region: 'US / CA' },
  { number: '999', region: 'UK' },
  { number: '000', region: 'AU' },
];

/**
 * Displays an always-visible, offline-capable quick-dial emergency bar.
 *
 * Args:
 *     props (LifeSafetyBannerProps): Optional highlighted number and layout flags.
 *
 * Returns:
 *     React.ReactElement: Accessible emergency call strip using native `tel:` links.
 */
export const LifeSafetyBanner: React.FC<LifeSafetyBannerProps> = ({
  primaryNumber,
  compact = false,
  showOfflineNote = true,
}) => {
  const { t } = useLanguage();
  return (
    <div
      role="region"
      aria-label="Offline emergency call bar"
      className={`w-full rounded-xl border border-red-500/60 bg-red-950/70 text-red-100 ${
        compact ? 'px-3 py-2' : 'px-4 py-2.5'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <SirenIcon className="h-4 w-4 text-red-300 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <span className="text-xs font-bold uppercase tracking-wide text-red-200">
              {t.safety.heading}
            </span>
            {showOfflineNote && (
              <p className="text-[11px] text-red-200/80">
                {t.safety.offlineNote}
              </p>
            )}
          </div>
        </div>

        <nav
          aria-label="Emergency telephone numbers"
          className="flex flex-wrap items-center gap-1.5 shrink-0"
        >
          {EMERGENCY_NUMBERS.map(({ number, region }) => {
            const isPrimary = primaryNumber === number;
            return (
              <a
                key={number}
                href={`tel:${number}`}
                aria-label={`Call emergency services ${number} (${region})`}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-red-300 ${
                  isPrimary
                    ? 'bg-red-600 text-white border border-red-300 hover:bg-red-500'
                    : 'bg-red-900/70 text-red-100 border border-red-500/60 hover:bg-red-700'
                }`}
              >
                <span>Call {number}</span>
                {!compact && (
                  <span className="hidden md:inline font-normal text-[10px] text-red-200/90">
                    {region}
                  </span>
                )}
              </a>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
