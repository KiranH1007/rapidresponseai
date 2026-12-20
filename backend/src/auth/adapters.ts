/**
 * Pluggable Dev/Console OTP, Email & SSO Adapters
 *
 * Provides zero-cost local drivers implementing the shared Step 0 ports
 * (`OtpProviderPort`, `EmailProviderPort`, `SsoProviderPort`) so CI and local
 * environments require zero paid SMS/email/IdP credentials.
 */

import { randomUUID } from 'node:crypto';
import type {
    EmailDeliveryMessage,
    EmailProviderPort,
    OtpDeliveryMessage,
    OtpProviderPort,
    SsoIdentityProfile,
    SsoProviderPort,
} from '../types/enterprise.js';
import { maskPhone } from './password.js';

export interface ConsoleOtpProvider extends OtpProviderPort {
    readonly sent: OtpDeliveryMessage[];
}

export interface ConsoleEmailProvider extends EmailProviderPort {
    readonly sent: EmailDeliveryMessage[];
}

/**
 * Creates a dev/test OTP provider that logs masked delivery metadata without
 * exposing raw phone numbers in production logs.
 *
 * Args:
 *     options.silent (boolean): Suppress stdout output (recommended for tests).
 *     options.captureMessages (boolean): Retain sent payloads in memory for test assertions.
 *
 * Returns:
 *     ConsoleOtpProvider: Pluggable `OtpProviderPort` driver.
 */
export function createConsoleOtpProvider(
    options: { silent?: boolean; captureMessages?: boolean } = {}
): ConsoleOtpProvider {
    const sent: OtpDeliveryMessage[] = [];
    const silent = options.silent ?? process.env.LOG_LEVEL === 'silent';
    const capture = options.captureMessages ?? process.env.NODE_ENV !== 'production';

    return {
        name: 'console-otp',
        sent,
        async sendOtp(message: OtpDeliveryMessage) {
            if (capture) sent.push(message);
            if (!silent) {
                console.info(
                    `[OTP:DEV] purpose=${message.purpose} org=${message.orgId} phone=${maskPhone(message.phone)} ttl=${message.expiresInSeconds}s`
                );
            }
            return { messageId: `dev-otp-${randomUUID()}`, delivered: true };
        },
    };
}

/**
 * Creates a dev/test email provider implementing `EmailProviderPort`.
 *
 * Args:
 *     options.silent (boolean): Suppress stdout output (recommended for tests).
 *     options.captureMessages (boolean): Retain sent payloads in memory for test assertions.
 *
 * Returns:
 *     ConsoleEmailProvider: Pluggable `EmailProviderPort` driver.
 */
export function createConsoleEmailProvider(
    options: { silent?: boolean; captureMessages?: boolean } = {}
): ConsoleEmailProvider {
    const sent: EmailDeliveryMessage[] = [];
    const silent = options.silent ?? process.env.LOG_LEVEL === 'silent';
    const capture = options.captureMessages ?? process.env.NODE_ENV !== 'production';

    return {
        name: 'console-email',
        sent,
        async sendEmail(message: EmailDeliveryMessage) {
            if (capture) sent.push(message);
            if (!silent) {
                console.info(`[EMAIL:DEV] purpose=${message.purpose} subject="${message.subject}"`);
            }
            return { messageId: `dev-email-${randomUUID()}`, delivered: true };
        },
    };
}

/**
 * Default pluggable SSO stub implementing `SsoProviderPort`.
 * Throws explicit configuration errors until an enterprise OIDC/SAML adapter is wired.
 */
export function createUnconfiguredSsoProvider(
    protocol: 'oidc' | 'saml' = 'oidc'
): SsoProviderPort {
    return {
        name: `unconfigured-${protocol}`,
        protocol,
        buildAuthorizationUrl(): string {
            throw new Error(`SSO (${protocol.toUpperCase()}) provider is not configured for this environment.`);
        },
        async handleCallback(): Promise<SsoIdentityProfile> {
            throw new Error(`SSO (${protocol.toUpperCase()}) provider is not configured for this environment.`);
        },
    };
}
