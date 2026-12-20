import React from 'react';
import { InfoIcon } from './icons/InfoIcon';
import { ClipboardCheckIcon } from './icons/ClipboardCheckIcon';
import { CameraIcon } from './icons/CameraIcon';
import { MapPinIcon } from './icons/MapPinIcon';
import { AlertTriangleIcon } from './icons/AlertTriangleIcon';
import { SirenIcon } from './icons/SirenIcon';

/**
 * Displays the industrial EHS quick-start guide, multilingual voice workflow,
 * grounded example walkthrough, and safety boundaries matching the live UI.
 *
 * Returns:
 *     React.ReactElement: Accessible system guide panel.
 */
export const ProjectInfo: React.FC = () => {
    return (
        <div className="p-4 sm:p-6 space-y-7 text-slate-300 animate-fade-in overflow-y-auto">
            <div className="flex items-center space-x-3">
                <InfoIcon className="h-7 w-7 text-cyan-400 flex-shrink-0" />
                <div>
                    <h2 className="text-2xl font-bold text-white">How to Use Rapid Response AI</h2>
                    <p className="text-xs text-slate-400">
                        Multilingual industrial EHS triage and incident-routing guide
                    </p>
                </div>
            </div>

            <div className="rounded-lg bg-red-500/10 border border-red-500/40 p-3.5 text-xs sm:text-sm text-red-100">
                <strong className="font-semibold text-red-300">Safety Boundary:</strong>{' '}
                Informational first-response bystander guidance only — <strong>not</strong> medical
                diagnosis, prescriptions, or a replacement for emergency dispatch. If anyone is in
                immediate danger, call local emergency services (
                <a href="tel:112" className="underline font-semibold hover:text-white">112</a> /{' '}
                <a href="tel:911" className="underline font-semibold hover:text-white">911</a> /{' '}
                <a href="tel:999" className="underline font-semibold hover:text-white">999</a> /{' '}
                <a href="tel:000" className="underline font-semibold hover:text-white">000</a>
                ) immediately.
            </div>

            <section>
                <h3 className="text-lg font-semibold text-cyan-300 mb-3">Quick Start Guide</h3>
                <div className="space-y-3">
                    <div className="bg-slate-700/50 p-4 rounded-md border border-slate-600">
                        <div className="flex items-start space-x-3">
                            <div className="flex-shrink-0 w-7 h-7 bg-cyan-500/20 rounded-full flex items-center justify-center text-cyan-300 text-sm font-bold">1</div>
                            <div>
                                <h4 className="font-semibold text-white text-sm mb-1">Choose Mode &amp; Language</h4>
                                <p className="text-xs sm:text-sm">
                                    Select <strong>Emergency Now</strong> for active incidents or{' '}
                                    <strong>Report a Hazard</strong> for near-misses. Pick{' '}
                                    <strong>English</strong>, <strong>हिन्दी (Hindi)</strong>, or{' '}
                                    <strong>Hinglish (Mix)</strong> before speaking or typing.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="bg-slate-700/50 p-4 rounded-md border border-slate-600">
                        <div className="flex items-start space-x-3">
                            <div className="flex-shrink-0 w-7 h-7 bg-cyan-500/20 rounded-full flex items-center justify-center text-cyan-300 text-sm font-bold">2</div>
                            <div>
                                <h4 className="font-semibold text-white text-sm mb-1">Report in 1–2 Taps (Voice, Card, or Text)</h4>
                                <p className="text-xs sm:text-sm">
                                    Use <strong>Tap to Speak Incident</strong> (or{' '}
                                    <strong>Record 15s Audio</strong> in noisy zones), tap a hazard card (
                                    <strong>Chemical / Gas</strong>, <strong>Electrical / Arc</strong>,{' '}
                                    <strong>Machinery / Crush</strong>, <strong>Fire / Smoke</strong>, or{' '}
                                    <strong>Fall / Medical</strong>), or type a brief description.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="bg-slate-700/50 p-4 rounded-md border border-slate-600">
                        <div className="flex items-start space-x-3">
                            <div className="flex-shrink-0 w-7 h-7 bg-cyan-500/20 rounded-full flex items-center justify-center text-cyan-300 text-sm font-bold">3</div>
                            <div>
                                <h4 className="font-semibold text-white text-sm mb-1">Attach Photo (Optional) &amp; Location</h4>
                                <p className="text-xs sm:text-sm">
                                    Add a scene photo (JPEG, PNG, WebP, max 50 MB) from a safe distance. Use{' '}
                                    <strong>Live GPS</strong>, <strong>Use Plant B GPS</strong> (demo site),
                                    or <strong>Manual</strong> coordinates so emergency numbers and nearby
                                    facilities match your location.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="bg-slate-700/50 p-4 rounded-md border border-slate-600">
                        <div className="flex items-start space-x-3">
                            <div className="flex-shrink-0 w-7 h-7 bg-cyan-500/20 rounded-full flex items-center justify-center text-cyan-300 text-sm font-bold">4</div>
                            <div>
                                <h4 className="font-semibold text-white text-sm mb-1">Tap &ldquo;Get Help Now&rdquo; &amp; Act Safely</h4>
                                <p className="text-xs sm:text-sm">
                                    Review severity, numbered stabilization steps, <strong>What NOT to Do</strong>{' '}
                                    warnings, matched site SOP guidance, and verified nearby facilities. Syncs
                                    directly to the <strong>EHS Control Room</strong>.
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            <section>
                <h3 className="text-lg font-semibold text-cyan-300 mb-3">Example Walkthrough (Industrial EHS)</h3>
                <div className="bg-slate-700/50 p-4 sm:p-5 rounded-md border border-slate-600 space-y-2.5 text-xs sm:text-sm">
                    <div className="flex items-center space-x-2 text-cyan-300">
                        <ClipboardCheckIcon className="h-5 w-5 flex-shrink-0" />
                        <h4 className="font-semibold">Scenario: Chemical Fume Alert in Scrubber Bay #2</h4>
                    </div>
                    <p>
                        A frontline worker switches to <strong>Emergency Now</strong> +{' '}
                        <strong>Hinglish (Mix)</strong>, taps <strong>Chemical / Gas</strong>, and records:
                        {' '}<em className="text-slate-100">&ldquo;Ajeeb si badbu aa rahi hai bay 2 mein, strong fumes near valve.&rdquo;</em>
                    </p>
                    <p className="text-slate-400 pt-1">Typical structured triage output:</p>
                    <ul className="list-disc list-inside space-y-1 ml-1 text-slate-200">
                        <li><strong className="text-red-300">Severity: Critical</strong> (deterministic hazmat override even if AI times out)</li>
                        <li><strong className="text-white">Immediate Actions:</strong> Evacuate upwind, notify site EHS officer, prepare localized dispatch (<span className="font-mono">112 / 911 / 999 / 000</span>)</li>
                        <li><strong className="text-amber-300">What NOT to Do:</strong> Do not enter enclosed fume zones without SCBA / air monitoring</li>
                        <li><strong className="text-cyan-300">Site SOP &amp; Resources:</strong> Matches relevant chemical spill SOP and shows grounded nearby facilities when available (never fabricated distances)</li>
                    </ul>
                </div>
            </section>

            <section>
                <h3 className="text-lg font-semibold text-cyan-300 mb-3">What You&apos;ll Get</h3>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs sm:text-sm">
                    <div className="bg-slate-700/50 p-3.5 rounded-md border border-slate-600">
                        <div className="flex items-center space-x-2 mb-1.5">
                            <SirenIcon className="h-4 w-4 text-red-400" />
                            <h4 className="font-semibold text-white">Severity &amp; Confidence</h4>
                        </div>
                        <p>Critical, Severe, Moderate, or Minor with low-confidence safety escalation floor.</p>
                    </div>

                    <div className="bg-slate-700/50 p-3.5 rounded-md border border-slate-600">
                        <div className="flex items-center space-x-2 mb-1.5">
                            <ClipboardCheckIcon className="h-4 w-4 text-cyan-300" />
                            <h4 className="font-semibold text-white">Action Checklist</h4>
                        </div>
                        <p>Ordered first-response stabilization steps built for calm, rapid execution.</p>
                    </div>

                    <div className="bg-slate-700/50 p-3.5 rounded-md border border-slate-600">
                        <div className="flex items-center space-x-2 mb-1.5">
                            <AlertTriangleIcon className="h-4 w-4 text-amber-400" />
                            <h4 className="font-semibold text-white">What NOT to Do</h4>
                        </div>
                        <p>Explicit hazard warnings to prevent secondary injuries before responders arrive.</p>
                    </div>

                    <div className="bg-slate-700/50 p-3.5 rounded-md border border-slate-600">
                        <div className="flex items-center space-x-2 mb-1.5">
                            <InfoIcon className="h-4 w-4 text-cyan-300" />
                            <h4 className="font-semibold text-white">Matched Site SOP</h4>
                        </div>
                        <p>Site-specific SOP code and directive aligned to the detected hazard category.</p>
                    </div>

                    <div className="bg-slate-700/50 p-3.5 rounded-md border border-slate-600">
                        <div className="flex items-center space-x-2 mb-1.5">
                            <MapPinIcon className="h-4 w-4 text-cyan-300" />
                            <h4 className="font-semibold text-white">Verified Facilities</h4>
                        </div>
                        <p>Nearby hospitals, fire rescue, or police from grounded lookup only (degrades cleanly if offline).</p>
                    </div>

                    <div className="bg-slate-700/50 p-3.5 rounded-md border border-slate-600">
                        <div className="flex items-center space-x-2 mb-1.5">
                            <CameraIcon className="h-4 w-4 text-cyan-300" />
                            <h4 className="font-semibold text-white">Follow-Up &amp; Export</h4>
                        </div>
                        <p>Clarifying quick-reply chips, contextual follow-up chat, and 1-click EHS report export.</p>
                    </div>
                </div>
            </section>

            <section className="bg-cyan-500/10 border border-cyan-500/30 p-4 rounded-md">
                <h3 className="text-base font-semibold text-cyan-300 mb-2">Pro Tips</h3>
                <ul className="space-y-1.5 text-xs sm:text-sm">
                    <li className="flex items-start space-x-2">
                        <span className="text-cyan-400">•</span>
                        <span>Use <strong>Record 15s Audio</strong> in noisy plant bays or when live speech recognition is unavailable.</span>
                    </li>
                    <li className="flex items-start space-x-2">
                        <span className="text-cyan-400">•</span>
                        <span>Only capture scene photos from a safe distance — never delay evacuation or emergency calls.</span>
                    </li>
                    <li className="flex items-start space-x-2">
                        <span className="text-cyan-400">•</span>
                        <span>Use <strong>Share Location &amp; Summary</strong> for responder handoff and <strong>Export EHS Report</strong> for shift logs.</span>
                    </li>
                    <li className="flex items-start space-x-2">
                        <span className="text-cyan-400">•</span>
                        <span>Switch to <strong>Enterprise</strong> in the header for org login, site setup, BYOD Shift QR + PIN / phone allowlist, SOPs, and webhooks.</span>
                    </li>
                </ul>
            </section>
        </div>
    );
};
