/**
 * Enterprise Authentication, Authorization & Frontline Access Exports
 */

export {
    constantTimeEqualHex,
    generateNumericOtp,
    generateSecureToken,
    hashOpaqueToken,
    hashPii,
    hashSecret,
    maskPhone,
    normalizePhone,
    verifySecret,
} from './password.js';

export {
    ADMIN_SESSION_TTL_MS,
    clearSessionCookie,
    extractSessionToken,
    issueSession,
    KIOSK_SESSION_TTL_MS,
    KIOSK_TOKEN_HEADER,
    resolveActorFromKioskToken,
    resolveActorFromToken,
    resolveCookieSecure,
    SESSION_COOKIE_NAME,
    setSessionCookie,
    SHIFT_QR_SESSION_TTL_MS,
    toAuthenticatedActor,
    WORKER_OTP_SESSION_TTL_MS,
    type CookieSecurityOptions,
    type IssuedSession,
    type IssueSessionInput,
} from './sessions.js';

export {
    calculateHaversineDistanceM,
    checkSiteGeofence,
    DEFAULT_SHIFT_QR_TTL_MINUTES,
    MAX_SHIFT_QR_TTL_MINUTES,
    MIN_SHIFT_QR_TTL_MINUTES,
    mintShiftQrToken,
    peekShiftQrPayload,
    verifyShiftQrToken,
    type ShiftQrVerifyErrorCode,
    type ShiftQrVerifyOutcome,
} from './shiftQr.js';

export {
    ADMIN_ROLES,
    createAuthGuards,
    isWithinTenantScope,
    MANAGEMENT_ROLES,
    recordAuditLog,
    SUPERVISOR_ROLES,
    VIEWER_ROLES,
    type AuthenticatedRequest,
    type AuthMiddlewareOptions,
    type TenantTarget,
} from './guards.js';

export {
    createConsoleEmailProvider,
    createConsoleOtpProvider,
    createUnconfiguredSsoProvider,
    type ConsoleEmailProvider,
    type ConsoleOtpProvider,
} from './adapters.js';
