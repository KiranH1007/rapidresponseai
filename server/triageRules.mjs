/**
 * Deterministic Triage Rules, Timeout Guard & AI Output Validator
 *
 * Provides bounded timeout enforcement and safety-first deterministic fallback
 * guidance whenever the LLM times out, errors, or returns malformed JSON.
 */

import { aiAnalysisResponseSchema } from './validation.mjs';

export const DEFAULT_ANALYZE_TIMEOUT_MS = 8000;
export const DEFAULT_GROUNDING_TIMEOUT_MS = 5000;
export const DEFAULT_CHAT_TIMEOUT_MS = 8000;

/**
 * Coarse regional bounding boxes for local emergency numbers.
 * Falls back to 112 (international GSM standard) outside matched boxes.
 */
const EMERGENCY_NUMBER_REGIONS = [
    { number: '112', minLat: 6, maxLat: 36, minLng: 68, maxLng: 98 },       // India
    { number: '911', minLat: 24, maxLat: 72, minLng: -168, maxLng: -52 },   // US / Canada
    { number: '999', minLat: 49.5, maxLat: 61, minLng: -8.5, maxLng: 2 },   // UK
    { number: '000', minLat: -44, maxLat: -10, minLng: 112, maxLng: 154 },  // Australia
];

/**
 * Deterministic triage rule table ordered from highest to lowest hazard risk.
 */
const TRIAGE_RULES = [
    {
        pattern: /\b(fire|smoke|burn|flame|explosion|gas leak|chemical)\b/i,
        severity: 'Critical',
        resourceType: 'Fire_Rescue',
        summaryPrefix: 'Potential fire, smoke, or hazardous material incident reported.',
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
        pattern: /\b(cardiac|heart|unconscious|not breathing|no pulse|choking|stroke|bleeding|hemorrhage|crash|collision|highway|unresponsive|seizure)\b/i,
        severity: 'Critical',
        resourceType: 'Ambulance',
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
        pattern: /\b(assault|weapon|gun|knife|intruder|attack|threat|robbery|violence)\b/i,
        severity: 'Critical',
        resourceType: 'Police',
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
        pattern: /\b(fracture|broken|sprain|cut|fall|dizzy|burn|allergic|fever|pain)\b/i,
        severity: 'Severe',
        resourceType: 'Hospital',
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
 * Resolves the primary local emergency telephone number from coordinates.
 *
 * Args:
 *     location ({ latitude: number, longitude: number }): Incident coordinates.
 *
 * Returns:
 *     string: Local emergency number (e.g., '112', '911', '999', '000').
 */
export function resolveEmergencyNumber(location) {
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
 *     Error: With `code = 'ETIMEDOUT'` when the deadline expires.
 */
export async function withTimeout(promise, timeoutMs, label = 'Operation') {
    let timerId;
    const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
            const err = new Error(`${label} timed out after ${timeoutMs}ms`);
            err.code = 'ETIMEDOUT';
            reject(err);
        }, timeoutMs);
    });

    try {
        return await Promise.race([promise, timeoutPromise]);
    } finally {
        clearTimeout(timerId);
    }
}

/**
 * Parses raw LLM text into a validated triage analysis object.
 *
 * Args:
 *     rawText (string): Raw text returned by the LLM.
 *
 * Returns:
 *     object: Schema-validated analysis payload.
 *
 * Raises:
 *     Error: If JSON parsing fails or Zod schema validation fails.
 */
export function parseAndValidateAiAnalysis(rawText) {
    if (typeof rawText !== 'string' || !rawText.trim()) {
        throw new Error('AI returned an empty response');
    }

    // Strip optional markdown code fences in case a provider wraps JSON output
    const cleaned = rawText
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');

    let parsed;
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
 *     params ({ description: string, location: object, reason?: string }): Fallback context.
 *
 * Returns:
 *     object: Structured triage result compatible with AnalysisResult.
 */
export function buildDeterministicFallback({ description = '', location, reason = 'AI service unavailable' }) {
    const emergencyNumber = resolveEmergencyNumber(location);
    const matched = TRIAGE_RULES.find((rule) => rule.pattern.test(description));

    if (matched) {
        return {
            severity: matched.severity,
            summary: `${matched.summaryPrefix} Automated fallback safety rules applied (${reason}).`,
            actionList: matched.actionList,
            doNotDo: matched.doNotDo,
            resourceType: matched.resourceType,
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
        emergencyNumber,
        isFallback: true,
        fallbackReason: reason,
    };
}

/**
 * Enforces deterministic severity escalation when critical hazard keywords appear
 * in the incident description, even if an LLM returned a lower severity tier.
 *
 * Args:
 *     params ({ description: string, analysisPart: object }): Description and parsed AI output.
 *
 * Returns:
 *     object: Analysis payload guaranteed not to under-classify critical hazards.
 */
export function applyDeterministicEscalation({ description = '', analysisPart }) {
    const criticalRule = TRIAGE_RULES.find(
        (rule) => rule.severity === 'Critical' && rule.pattern.test(description)
    );
    if (!criticalRule || analysisPart.severity === 'Critical') {
        return analysisPart;
    }

    const mergedDoNotDo = Array.from(new Set([...analysisPart.doNotDo, ...criticalRule.doNotDo]));
    return {
        ...analysisPart,
        severity: 'Critical',
        doNotDo: mergedDoNotDo,
    };
}
