/**
 * Deterministic Triage Rules, Timeout Guard & AI Output Validator
 *
 * Provides bounded timeout enforcement and safety-first deterministic fallback
 * guidance whenever the LLM times out, errors, or returns malformed JSON.
 */

import { aiAnalysisResponseSchema } from '../schemas/validation.js';
import type {
    AiAnalysisPayload,
    Coordinates,
    HazardCategory,
    ReportMode,
    ResourceType,
    SeverityLevel,
    SopReference,
    TimeoutError,
    TriageAnalysisPart,
} from '../types/triage.js';

export const DEFAULT_ANALYZE_TIMEOUT_MS = 8000;
export const DEFAULT_GROUNDING_TIMEOUT_MS = 5000;
export const DEFAULT_CHAT_TIMEOUT_MS = 8000;

// Conservative Gemini Flash token rates (USD per 1M tokens) for unit-economics telemetry.
const INPUT_COST_PER_MILLION_USD = 0.15;
const OUTPUT_COST_PER_MILLION_USD = 0.60;

interface EmergencyNumberRegion {
    number: string;
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
}

interface TriageRule {
    pattern: RegExp;
    severity: SeverityLevel;
    resourceType: ResourceType;
    hazardCategory: HazardCategory;
    summaryPrefix: string;
    actionList: string[];
    doNotDo: string[];
}

/**
 * Coarse regional bounding boxes for local emergency numbers.
 * Falls back to 112 (international GSM standard) outside matched boxes.
 */
const EMERGENCY_NUMBER_REGIONS: EmergencyNumberRegion[] = [
    { number: '112', minLat: 6, maxLat: 36, minLng: 68, maxLng: 98 },       // India
    { number: '911', minLat: 24, maxLat: 72, minLng: -168, maxLng: -52 },   // US / Canada
    { number: '999', minLat: 49.5, maxLat: 61, minLng: -8.5, maxLng: 2 },   // UK
    { number: '000', minLat: -44, maxLat: -10, minLng: 112, maxLng: 154 },  // Australia
];

/**
 * Builds a multilingual hazard regex supporting both Latin (English/Hinglish)
 * and Devanagari (Hindi) scripts.
 *
 * Uses ASCII `\b` boundaries for Latin terms and Unicode letter/mark lookarounds
 * for Devanagari because JavaScript's `\b` fails silently on Indic scripts
 * (e.g., preventing bare `आग` from falsely matching `आगे`).
 *
 * Args:
 *     englishAndHinglish (string): Regex alternation of English and Hinglish terms.
 *     devanagari (string): Regex alternation of Hindi Devanagari terms.
 *
 * Returns:
 *     RegExp: Compiled case-insensitive Unicode regex for hazard matching.
 */
function buildHazardPattern(englishAndHinglish: string, devanagari: string): RegExp {
    return new RegExp(
        `(?:\\b(?:${englishAndHinglish})\\b|(?<![\\p{L}\\p{M}])(?:${devanagari})(?![\\p{L}\\p{M}]))`,
        'iu'
    );
}

/**
 * Deterministic triage rule table ordered from highest to lowest hazard risk.
 * Includes English, transliterated Hinglish, and Hindi (Devanagari) fallback
 * lexicons so critical escalations fire even if the LLM times out or receives
 * non-English shop-floor speech transcripts.
 */
const TRIAGE_RULES: TriageRule[] = [
    {
        pattern: buildHazardPattern(
            'electrocution|electric shock|high voltage|arc flash|downed wire|live wire|power line|bijli|jhatka|current lag(?:a|i|ne)?|karant|shock lag(?:a|i|ne)?|nangi taar|taar toot(?:a|i|ne)?|short circuit|sparking?',
            'बिजली|झटका|करंट|शॉर्ट सर्किट|खुला तार|टूटा तार|चिंगारी'
        ),
        severity: 'Critical',
        resourceType: 'Fire_Rescue',
        hazardCategory: 'Electrical',
        summaryPrefix: 'Potential high-voltage or electrical shock hazard reported.',
        actionList: [
            'Stay clear of energized equipment or downed lines and establish a safety perimeter.',
            'De-energize power via lockout/main breaker only if safe and trained to do so.',
            'Call local emergency rescue and site EHS/facility power control immediately.',
        ],
        doNotDo: [
            'Do NOT touch the casualty or conductive surfaces while power may still be live.',
            'Do NOT use water or metal tools near suspected electrical hazards.',
            'Do NOT approach downed power lines within at least 10 meters (35 feet).',
        ],
    },
    {
        pattern: buildHazardPattern(
            'chemical|gas leak|toxic|acid|ammonia|fumes|hazmat|chemical spill|badbu|gas risav|zehreeli|zeher|tezab|tezaab|chlorine|chemical gir(?:a|i)?|dawai leak',
            'बदबू|दुर्गंध|गैस लीक|गैस रिसाव|ज़हरीली|जहरीली|ज़हर|जहर|तेज़ाब|तेजाब|रसायन|केमिकल|अमोनिया|क्लोरीन'
        ),
        severity: 'Critical',
        resourceType: 'Fire_Rescue',
        hazardCategory: 'Chemical_Hazmat',
        summaryPrefix: 'Potential chemical spill, toxic gas leak, or hazmat exposure reported.',
        actionList: [
            'Evacuate upwind to fresh air and keep unauthorized personnel out of the hazard zone.',
            'Call emergency fire/hazmat services and site EHS immediately.',
            'Use an emergency eyewash or safety shower for skin/eye contact if safe to access.',
        ],
        doNotDo: [
            'Do NOT enter a confined or fume-filled area without certified breathing apparatus.',
            'Do NOT mix neutralizing chemicals onto a spill without SDS/hazmat guidance.',
            'Do NOT remove contaminated clothing over the face if chemical splash occurred.',
        ],
    },
    {
        pattern: buildHazardPattern(
            'fire|smoke|burn|flame|explosion|aag|dhuan|dhua|jal rah(?:a|i)|jal gay(?:a|i)|dhamaka|blast|lapt(?:en|e)?|angara',
            'आग|आगज़नी|धुआं|धुआँ|धमाका|विस्फोट|जल रहा|जल रही|जल गया|जल गई|जलने|लपट|लपटें'
        ),
        severity: 'Critical',
        resourceType: 'Fire_Rescue',
        hazardCategory: 'Thermal_Fire',
        summaryPrefix: 'Potential fire, smoke, or thermal explosion incident reported.',
        actionList: [
            'Evacuate the immediate area and move upwind to fresh air.',
            'Call local emergency fire/rescue services immediately.',
            'Stay low under smoke if exiting an enclosed space.',
            'Account for all people nearby from a safe distance.',
        ],
        doNotDo: [
            'Do NOT re-enter a burning or smoke-filled building.',
            'Do NOT use elevators during a fire emergency.',
            'Do NOT throw water on electrical or grease fires.',
        ],
    },
    {
        pattern: buildHazardPattern(
            'crush|crushed|entrapment|trapped|amputation|severed|machinery|forklift|conveyor|confined space|scaffold|fell from height|kuchal|kuchla|dab gay(?:a|i)|phans gay(?:a|i)|phas gay(?:a|i)|haath kat|ungli kat|machine mein|conveyor mein|unchai se gir(?:a|i)?|machan se gir(?:a|i)?|scaffold se gir(?:a|i)?|tank ke andar',
            'कुचल|कुचला|दब गया|दब गई|फंस गया|फंस गई|फँस गया|फँस गई|मशीन में|हाथ कट|उंगली कट|पैर कट|ऊंचाई से गिर|ऊँचाई से गिर|मचान से गिर|मचान|फोर्कलिफ्ट|कन्वेयर|टैंक के अंदर|बंद जगह'
        ),
        severity: 'Critical',
        resourceType: 'Ambulance',
        hazardCategory: 'Machinery_Crush',
        summaryPrefix: 'Critical industrial machinery, entrapment, or fall-from-height trauma reported.',
        actionList: [
            'Activate emergency stop (E-stop) / lockout-tagout if safe without endangering yourself.',
            'Call emergency medical/rescue services and site EHS officers immediately.',
            'Apply firm direct pressure to severe bleeding and keep the casualty warm and still.',
        ],
        doNotDo: [
            'Do NOT restart or reverse machinery while a person is entangled unless directed by rescue.',
            'Do NOT enter a confined space to rescue someone without proper harness and air monitoring.',
            'Do NOT move a fall-from-height casualty unless threatened by immediate fire or collapse.',
        ],
    },
    {
        pattern: buildHazardPattern(
            'cardiac|heart|unconscious|not breathing|no pulse|choking|stroke|bleeding|hemorrhage|crash|collision|highway|unresponsive|seizure|behosh|behoshi|hosh nahi|khoon|khun|saans nahi|sans nahi|saans ruk|saans lene mein takleef|dil ka daura|seene mein dard|chhati mein dard|dhadkan nahi|gala ghut|dum ghut|daura pad(?:a|i)?|mirgi|accident|takkar|sadak durghatna',
            'बेहोश|बेहोशी|होश नहीं|खून|रक्तस्राव|सांस नहीं|साँस नहीं|सांस रुक|साँस रुक|सांस|साँस|दिल का दौरा|हार्ट अटैक|सीने में दर्द|छाती में दर्द|धड़कन नहीं|गला घुट|दम घुट|दौरा|मिर्गी|एक्सीडेंट|दुर्घटना|टक्कर'
        ),
        severity: 'Critical',
        resourceType: 'Ambulance',
        hazardCategory: 'Medical_Cardiac',
        summaryPrefix: 'Life-threatening medical or trauma emergency suspected.',
        actionList: [
            'Call emergency medical services immediately and stay on speakerphone.',
            'Check responsiveness and breathing; start CPR if trained and victim is unresponsive/not breathing.',
            'Apply firm, direct pressure with a clean cloth to stop heavy bleeding.',
            'Keep the person warm and monitor breathing until responders arrive.',
        ],
        doNotDo: [
            'Do NOT move a trauma or crash victim unless there is immediate fire or traffic danger.',
            'Do NOT give food, water, or oral medication to an unconscious or drowsy person.',
            'Do NOT remove deeply embedded objects from a wound.',
        ],
    },
    {
        pattern: buildHazardPattern(
            'assault|weapon|gun|knife|intruder|attack|threat|robbery|violence|hamla|hathiyar|bandook|banduk|chaku|chaaku|ghuspaith|ghus gay(?:a|i)|dhamki|loot|marpeet|maarpeet|hinsa|golibari|goli chal(?:i|a)?|attacker',
            'हमला|हमलावर|हथियार|बंदूक|चाकू|घुसपैठ|घुसपैठिया|धमकी|लूट|मारपीट|हिंसा|गोलीबारी|गोली चली|अटैक'
        ),
        severity: 'Critical',
        resourceType: 'Police',
        hazardCategory: 'Security_Threat',
        summaryPrefix: 'Active security threat or personal safety incident reported.',
        actionList: [
            'Move to a secure, locked location away from the threat immediately.',
            'Silence your phone and call police dispatch when safe to speak or text.',
            'Note suspect description, direction of travel, and hazards for dispatchers.',
        ],
        doNotDo: [
            'Do NOT confront or chase an armed or violent individual.',
            'Do NOT expose your location while hiding.',
            'Do NOT tamper with potential evidence once the area is safe.',
        ],
    },
    {
        pattern: buildHazardPattern(
            'fracture|broken|sprain|cut|fall|dizzy|burn|allergic|fever|pain|gir gay(?:a|i)|gira|giri|fisal gay(?:a|i)|haddi toot|moch|mooch|chot|chakkar|dard|bukhar|allergy|kat gay(?:a|i)|sujan',
            'गिर गया|गिर गई|गिर|गिरा|गिरी|फिसल|फिसला|फिसली|हड्डी टूट|मोच|चोट|चक्कर|दर्द|बुखार|एलर्जी|कट गया|कट गई|सूजन|फ्रैक्चर'
        ),
        severity: 'Severe',
        resourceType: 'Hospital',
        hazardCategory: 'Fall_Trauma',
        summaryPrefix: 'Urgent injury or medical condition requiring prompt evaluation.',
        actionList: [
            'Keep the injured person still and comfortable in a safe area.',
            'Immobilize suspected fractures in the position found.',
            'Arrange urgent transport or call emergency services if symptoms worsen.',
        ],
        doNotDo: [
            'Do NOT try to realign a deformed limb or joint.',
            'Do NOT apply ice, butter, or ointments directly to serious burns.',
            'Do NOT leave an injured person unattended if they appear confused or faint.',
        ],
    },
];

/**
 * Estimates per-request LLM token cost in USD using conservative Flash-tier rates.
 *
 * Args:
 *     inputTokens (number): Prompt token count reported by the provider.
 *     outputTokens (number): Completion token count reported by the provider.
 *
 * Returns:
 *     number: Estimated USD cost rounded to 6 decimal places.
 */
export function estimateTokenCostUsd(inputTokens: number, outputTokens: number): number {
    const safeInput = Math.max(0, Number.isFinite(inputTokens) ? inputTokens : 0);
    const safeOutput = Math.max(0, Number.isFinite(outputTokens) ? outputTokens : 0);
    const raw =
        (safeInput / 1_000_000) * INPUT_COST_PER_MILLION_USD +
        (safeOutput / 1_000_000) * OUTPUT_COST_PER_MILLION_USD;
    return Number(raw.toFixed(6));
}

/**
 * Resolves the primary local emergency telephone number from coordinates.
 *
 * Args:
 *     location (Coordinates | null | undefined): Incident coordinates.
 *
 * Returns:
 *     string: Local emergency number (e.g., '112', '911', '999', '000').
 */
export function resolveEmergencyNumber(location?: Coordinates | null): string {
    if (!location) return '112';
    const { latitude, longitude } = location;
    const match = EMERGENCY_NUMBER_REGIONS.find(
        (r) => latitude >= r.minLat && latitude <= r.maxLat && longitude >= r.minLng && longitude <= r.maxLng
    );
    return match ? match.number : '112';
}

/**
 * Races an async operation against a bounded timeout, cleaning up its timer.
 *
 * Args:
 *     promise (Promise<T>): Async operation to bound.
 *     timeoutMs (number): Maximum wait duration in milliseconds.
 *     label (string): Descriptive operation name for timeout error context.
 *
 * Returns:
 *     Promise<T>: Resolves with the operation result or rejects on timeout.
 *
 * Raises:
 *     TimeoutError: With `code = 'ETIMEDOUT'` when the deadline expires.
 */
export async function withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    label = 'Operation'
): Promise<T> {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
            const err = new Error(`${label} timed out after ${timeoutMs}ms`) as TimeoutError;
            err.code = 'ETIMEDOUT';
            reject(err);
        }, timeoutMs);
    });

    try {
        return await Promise.race([promise, timeoutPromise]);
    } finally {
        if (timerId !== undefined) {
            clearTimeout(timerId);
        }
    }
}

/**
 * Parses raw LLM text into a validated triage analysis object.
 *
 * Args:
 *     rawText (string | undefined): Raw text returned by the LLM.
 *
 * Returns:
 *     AiAnalysisPayload: Schema-validated analysis payload.
 *
 * Raises:
 *     Error: If JSON parsing fails or Zod schema validation fails.
 */
export function parseAndValidateAiAnalysis(rawText?: string): AiAnalysisPayload {
    if (typeof rawText !== 'string' || !rawText.trim()) {
        throw new Error('AI returned an empty response');
    }

    // Strip optional markdown code fences in case a provider wraps JSON output
    const cleaned = rawText
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');

    let parsed: unknown;
    try {
        parsed = JSON.parse(cleaned);
    } catch {
        throw new Error('AI returned malformed JSON');
    }

    const validated = aiAnalysisResponseSchema.safeParse(parsed);
    if (!validated.success) {
        const issues = validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new Error(`AI response failed schema validation: ${issues}`);
    }

    return validated.data;
}

/**
 * Generates deterministic, safety-first emergency guidance when AI is unavailable.
 *
 * Args:
 *     params ({ description?: string, location?: Coordinates | null, reason?: string }): Fallback context.
 *
 * Returns:
 *     TriageAnalysisPart: Structured triage result compatible with AnalysisResult.
 */
export function buildDeterministicFallback({
    description = '',
    location,
    reason = 'AI service unavailable',
}: {
    description?: string;
    location?: Coordinates | null;
    reason?: string;
}): TriageAnalysisPart {
    const emergencyNumber = resolveEmergencyNumber(location);
    const matched = TRIAGE_RULES.find((rule) => rule.pattern.test(description));

    if (matched) {
        return {
            severity: matched.severity,
            summary: `${matched.summaryPrefix} Automated fallback safety rules applied (${reason}).`,
            actionList: matched.actionList,
            doNotDo: matched.doNotDo,
            resourceType: matched.resourceType,
            confidence: 'low',
            clarifyingQuestions: [
                'Is the casualty conscious and breathing normally?',
                'Is the surrounding hazard isolated or still active?',
            ],
            hazardCategory: matched.hazardCategory,
            emergencyNumber,
            isFallback: true,
            fallbackReason: reason,
        };
    }

    // Safety-first default: treat unknown emergencies as Severe rather than Minor
    return {
        severity: 'Severe',
        summary: `Emergency incident reported. Automated fallback safety rules applied (${reason}).`,
        actionList: [
            `Ensure personal safety first and call emergency services (${emergencyNumber}) if anyone is in danger.`,
            'Move bystanders away from active hazards such as traffic, fire, or downed wires.',
            'Share your exact location coordinates with responders and stay reachable.',
        ],
        doNotDo: [
            'Do NOT put yourself in danger to rescue someone from fire, traffic, or electrical hazards.',
            'Do NOT move an injured person unless they face immediate danger.',
            'Do NOT delay calling emergency services while waiting for app analysis.',
        ],
        resourceType: 'Hospital',
        confidence: 'low',
        clarifyingQuestions: [
            'Is anyone unconscious, severely bleeding, or trapped?',
            'Are fire, chemical fumes, or live electrical hazards present?',
        ],
        hazardCategory: 'General',
        emergencyNumber,
        isFallback: true,
        fallbackReason: reason,
    };
}

/**
 * Enforces deterministic severity escalation when critical hazard keywords appear
 * or when model confidence is low, even if an LLM returned a lower severity tier.
 *
 * Args:
 *     params ({ description?: string, analysisPart: AiAnalysisPayload }): Description and parsed AI output.
 *
 * Returns:
 *     AiAnalysisPayload: Analysis payload guaranteed not to under-classify critical or low-confidence hazards.
 */
export function applyDeterministicEscalation({
    description = '',
    analysisPart,
}: {
    description?: string;
    analysisPart: AiAnalysisPayload;
}): AiAnalysisPayload {
    const criticalRule = TRIAGE_RULES.find(
        (rule) => rule.severity === 'Critical' && rule.pattern.test(description)
    );
    const matchedRule = criticalRule ?? TRIAGE_RULES.find((rule) => rule.pattern.test(description));

    let next: AiAnalysisPayload = {
        ...analysisPart,
        hazardCategory: analysisPart.hazardCategory ?? matchedRule?.hazardCategory ?? 'General',
    };

    if (criticalRule && next.severity !== 'Critical') {
        next = {
            ...next,
            severity: 'Critical',
            doNotDo: Array.from(new Set([...next.doNotDo, ...criticalRule.doNotDo])),
        };
    }

    // Never leave an uncertain (low-confidence) assessment at Minor/Moderate without human escalation.
    if (next.confidence === 'low' && (next.severity === 'Minor' || next.severity === 'Moderate')) {
        const escalationStep =
            'Contact emergency services or your site safety officer directly — scene details are ambiguous.';
        next = {
            ...next,
            severity: 'Severe',
            actionList: next.actionList.includes(escalationStep)
                ? next.actionList
                : [escalationStep, ...next.actionList],
        };
    }

    return next;
}

const PLANT_SOP_DIRECTORY: Record<HazardCategory, SopReference> = {
    Chemical_Hazmat: {
        code: 'SOP-CHEM-04',
        title: 'Chemical Spill & Scrubber Isolation (Apex Plant B)',
        directive: 'Evacuate upwind to Assembly Point B, trigger Scrub-Line Isolation, and log SDS exposure within 15 min.',
    },
    Electrical: {
        code: 'SOP-ELEC-02',
        title: 'High-Voltage Arc Flash & LOTO Protocol (Apex Plant B)',
        directive: 'Verify Lockout-Tagout (LOTO) isolation at Sub-Panel B2 before crossing the 10m arc boundary.',
    },
    Machinery_Crush: {
        code: 'SOP-MECH-07',
        title: 'Conveyor E-Stop & Entrapment Rescue (Apex Plant B)',
        directive: 'Engage nearest Red E-Stop, lock main drive breaker, and dispatch Plant Mechanical Rescue team.',
    },
    Thermal_Fire: {
        code: 'SOP-FIRE-01',
        title: 'Thermal Ignition & Smoke Containment (Apex Plant B)',
        directive: 'Pull nearest Fire Alarm Call Point, evacuate via East Stairwell, and hold fire-door seals closed.',
    },
    Fall_Trauma: {
        code: 'SOP-SAFE-05',
        title: 'Work-at-Height Fall & Trauma Stabilization (Apex Plant B)',
        directive: 'Immobilize casualty in place unless structural hazard exists; summon Site Medic Unit 1.',
    },
    Medical_Cardiac: {
        code: 'SOP-MED-03',
        title: 'AED & Cardiac Rapid Response (Apex Plant B)',
        directive: 'Retrieve AED from Bay 1 Guard Desk, clear aisle access for ambulance gate entry, and initiate CPR if unresponsive.',
    },
    Security_Threat: {
        code: 'SOP-SEC-09',
        title: 'Perimeter Lockdown & Gate Control (Apex Plant B)',
        directive: 'Initiate silent Gatehouse Lockdown alert and shelter in secured shift control room.',
    },
    General: {
        code: 'SOP-EHS-00',
        title: 'General Hazard Observation & Escalation (Apex Plant B)',
        directive: 'Tag hazard zone with caution tape, notify Shift Supervisor, and log corrective action in EHS Console.',
    },
};

/**
 * Resolves the grounded Apex Plant B Standard Operating Procedure for a hazard category.
 *
 * Args:
 *     hazardCategory (HazardCategory | undefined): Classified incident hazard category.
 *
 * Returns:
 *     SopReference: Deterministic site SOP code, title, and action directive.
 */
export function resolvePlantSopReference(hazardCategory?: HazardCategory): SopReference {
    if (!hazardCategory) return PLANT_SOP_DIRECTORY.General;
    return PLANT_SOP_DIRECTORY[hazardCategory] ?? PLANT_SOP_DIRECTORY.General;
}

/**
 * Applies report-mode context (`emergency` vs `near_miss`) without overriding
 * deterministic critical hazard escalations.
 *
 * Args:
 *     params ({ reportMode?: ReportMode, analysisPart: AiAnalysisPayload }): Mode and triage output.
 *
 * Returns:
 *     AiAnalysisPayload: Payload tagged with normalized reportMode.
 */
export function applyReportModePolicy({
    reportMode = 'emergency',
    analysisPart,
}: {
    reportMode?: ReportMode;
    analysisPart: AiAnalysisPayload;
}): AiAnalysisPayload {
    // Near-miss logs with zero critical hazard triggers can stay Minor/Moderate for daily tracking,
    // while critical hazards always keep their deterministic escalation.
    if (reportMode === 'near_miss' && analysisPart.severity === 'Severe' && analysisPart.confidence === 'high') {
        return { ...analysisPart, severity: 'Moderate' };
    }
    return analysisPart;
}
