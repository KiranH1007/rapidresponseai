import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { InfoIcon } from './icons/InfoIcon';
import { ClipboardCheckIcon } from './icons/ClipboardCheckIcon';
import { CameraIcon } from './icons/CameraIcon';
import { MapPinIcon } from './icons/MapPinIcon';
import { AlertTriangleIcon } from './icons/AlertTriangleIcon';
import { SirenIcon } from './icons/SirenIcon';

const FEATURE_ICONS = [
    <SirenIcon key="siren" className="h-4 w-4 text-red-400" />,
    <ClipboardCheckIcon key="check" className="h-4 w-4 text-cyan-300" />,
    <AlertTriangleIcon key="warn" className="h-4 w-4 text-amber-400" />,
    <InfoIcon key="sop" className="h-4 w-4 text-cyan-300" />,
    <MapPinIcon key="map" className="h-4 w-4 text-cyan-300" />,
    <CameraIcon key="cam" className="h-4 w-4 text-cyan-300" />,
];

/**
 * Displays the localized (English / Hindi) industrial EHS quick-start guide,
 * walkthrough example, and safety boundaries matching the live UI.
 *
 * Returns:
 *     React.ReactElement: Accessible system guide panel.
 */
export const ProjectInfo: React.FC = () => {
    const { t } = useLanguage();

    return (
        <div className="p-4 sm:p-6 space-y-7 text-slate-300 animate-fade-in overflow-y-auto">
            <div className="flex items-center space-x-3">
                <InfoIcon className="h-7 w-7 text-cyan-400 flex-shrink-0" />
                <div>
                    <h2 className="text-2xl font-bold text-white">{t.help.title}</h2>
                    <p className="text-xs text-slate-400">{t.help.subtitle}</p>
                </div>
            </div>

            <div className="rounded-lg bg-red-500/10 border border-red-500/40 p-3.5 text-xs sm:text-sm text-red-100">
                <strong className="font-semibold text-red-300">{t.help.safetyLabel}</strong>{' '}
                {t.help.safetyBodyBefore}
                <a href="tel:112" className="underline font-semibold hover:text-white">112</a> /{' '}
                <a href="tel:911" className="underline font-semibold hover:text-white">911</a> /{' '}
                <a href="tel:999" className="underline font-semibold hover:text-white">999</a> /{' '}
                <a href="tel:000" className="underline font-semibold hover:text-white">000</a>
                {t.help.safetyBodyAfter}
            </div>

            <section>
                <h3 className="text-lg font-semibold text-cyan-300 mb-3">{t.help.quickStart}</h3>
                <div className="space-y-3">
                    {t.help.steps.map((step, index) => (
                        <div key={step.title} className="bg-slate-700/50 p-4 rounded-md border border-slate-600">
                            <div className="flex items-start space-x-3">
                                <div className="flex-shrink-0 w-7 h-7 bg-cyan-500/20 rounded-full flex items-center justify-center text-cyan-300 text-sm font-bold">
                                    {index + 1}
                                </div>
                                <div>
                                    <h4 className="font-semibold text-white text-sm mb-1">{step.title}</h4>
                                    <p className="text-xs sm:text-sm">{step.body}</p>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            <section>
                <h3 className="text-lg font-semibold text-cyan-300 mb-3">{t.help.exampleHeading}</h3>
                <div className="bg-slate-700/50 p-4 sm:p-5 rounded-md border border-slate-600 space-y-2.5 text-xs sm:text-sm">
                    <div className="flex items-center space-x-2 text-cyan-300">
                        <ClipboardCheckIcon className="h-5 w-5 flex-shrink-0" />
                        <h4 className="font-semibold">{t.help.exampleScenario}</h4>
                    </div>
                    <p>{t.help.exampleBody}</p>
                    <p className="text-slate-400 pt-1">{t.help.exampleOutputLabel}</p>
                    <ul className="list-disc list-inside space-y-1 ml-1 text-slate-200">
                        {t.help.exampleBullets.map((bullet) => (
                            <li key={bullet}>{bullet}</li>
                        ))}
                    </ul>
                </div>
            </section>

            <section>
                <h3 className="text-lg font-semibold text-cyan-300 mb-3">{t.help.whatYouGet}</h3>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs sm:text-sm">
                    {t.help.features.map((feat, idx) => (
                        <div key={feat.title} className="bg-slate-700/50 p-3.5 rounded-md border border-slate-600">
                            <div className="flex items-center space-x-2 mb-1.5">
                                {FEATURE_ICONS[idx]}
                                <h4 className="font-semibold text-white">{feat.title}</h4>
                            </div>
                            <p>{feat.body}</p>
                        </div>
                    ))}
                </div>
            </section>

            <section className="bg-cyan-500/10 border border-cyan-500/30 p-4 rounded-md">
                <h3 className="text-base font-semibold text-cyan-300 mb-2">{t.help.proTips}</h3>
                <ul className="space-y-1.5 text-xs sm:text-sm">
                    {t.help.tips.map((tip) => (
                        <li key={tip} className="flex items-start space-x-2">
                            <span className="text-cyan-400">•</span>
                            <span>{tip}</span>
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    );
};
