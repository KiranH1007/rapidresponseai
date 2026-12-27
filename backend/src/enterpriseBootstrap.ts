/**
 * Enterprise Multi-Tenant Bootstrap & Dependency Wiring
 *
 * Composes the database repository (PostgreSQL/Drizzle when `DATABASE_URL` is
 * set, in-memory fallback otherwise), pluggable auth/OTP/email/SSO adapters,
 * tenant-scoped SOP and HMAC webhook services, and all 9 enterprise Express
 * routers into the `EnterpriseAppHooks` contract consumed by `createApp()`.
 */

import { randomBytes } from 'node:crypto';
import type { Request } from 'express';
import {
    createConsoleEmailProvider,
    createConsoleOtpProvider,
    createUnconfiguredSsoProvider,
    extractSessionToken,
    KIOSK_TOKEN_HEADER,
    resolveActorFromKioskToken,
    resolveActorFromToken,
    SESSION_COOKIE_NAME,
    type CookieSecurityOptions,
} from './auth/index.js';
import {
    createDatabaseClient,
    createDrizzleRepository,
    createDrizzleSopStore,
    createDrizzleWebhookStore,
    createInMemoryRepository,
    type EnterpriseRepository,
} from './db/index.js';
import { createAllowlistRouter } from './routes/allowlist.js';
import { createAuthRouter } from './routes/auth.js';
import { createIncidentsRouter } from './routes/incidents.js';
import { createKiosksRouter } from './routes/kiosks.js';
import { createOrgsRouter } from './routes/orgs.js';
import { createSitesRouter } from './routes/sites.js';
import { createSopsRouter } from './routes/sops.js';
import { createUsersRouter } from './routes/users.js';
import { createWebhooksRouter } from './routes/webhooks.js';
import { createSopService } from './services/sopService.js';
import { createWebhookService } from './services/webhookService.js';
import type { AuthenticatedActor, EnterpriseAppHooks } from './types/enterprise.js';
import type { AppLogger } from './types/triage.js';

export interface EnterpriseBootstrapOptions {
    logger?: AppLogger;
    databaseUrl?: string;
    shiftQrSecret?: string;
    piiHashSecret?: string;
    webhookEncryptionKey?: string;
    webhookDeliveryMode?: 'http' | 'console';
    cookieOptions?: CookieSecurityOptions;
    enforceGeofence?: boolean;
    softGeofence?: boolean;
    requireTriageAuth?: boolean;
    /** Explicit repository injection for deterministic integration tests. */
    repo?: EnterpriseRepository;
}

export interface EnterpriseBootstrapResult {
    hooks: EnterpriseAppHooks;
    persistenceMode: 'postgres' | 'memory';
    repo: EnterpriseRepository;
    close: () => Promise<void>;
}

/**
 * Resolves a required secret from environment or generates a non-persistent
 * ephemeral secret outside production so CI/local runs need zero hardcoded keys.
 */
function resolveRuntimeSecret(envValue: string | undefined, label: string, isProd: boolean, logger?: AppLogger): string {
    const trimmed = envValue?.trim();
    if (trimmed && trimmed.length >= 16) {
        return trimmed;
    }
    if (isProd) {
        logger?.warn(
            { action: 'enterprise_ephemeral_secret', secret: label },
            `${label} is missing or shorter than 16 chars in production; generating an ephemeral process secret (sessions/QR tokens will invalidate on restart)`
        );
    }
    return randomBytes(32).toString('hex');
}

/**
 * Builds an `AuthenticatedActor` resolver backed by the shared session/kiosk repository.
 */
function buildActorResolver(
    repo: EnterpriseRepository,
    cookieName: string
): (req: Request) => Promise<AuthenticatedActor | null> {
    return async (req: Request): Promise<AuthenticatedActor | null> => {
        const rawToken = extractSessionToken(req, cookieName);
        if (rawToken) {
            const sessionActor = await resolveActorFromToken(repo, rawToken);
            if (sessionActor) return sessionActor;
        }
        const kioskHeader = req.headers[KIOSK_TOKEN_HEADER.toLowerCase()];
        if (typeof kioskHeader === 'string' && kioskHeader.trim().length > 0) {
            return resolveActorFromKioskToken(repo, kioskHeader.trim());
        }
        return null;
    };
}

/**
 * Instantiates and wires all enterprise services and Express routers.
 *
 * Args:
 *     options (EnterpriseBootstrapOptions): Optional env/dependency overrides.
 *
 * Returns:
 *     EnterpriseBootstrapResult: Wired `hooks`, active persistence mode, and `close()` shutdown hook.
 */
export function createEnterpriseBootstrap(
    options: EnterpriseBootstrapOptions = {}
): EnterpriseBootstrapResult {
    const logger = options.logger;
    const isProd = process.env.NODE_ENV === 'production';
    const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;

    let repo: EnterpriseRepository;
    let sopStore;
    let webhookStore;
    let persistenceMode: 'postgres' | 'memory' = 'memory';
    let close = async (): Promise<void> => {};

    if (options.repo) {
        repo = options.repo;
        persistenceMode = 'memory';
    } else if (databaseUrl && databaseUrl.trim().length > 0) {
        const dbClient = createDatabaseClient({ connectionString: databaseUrl.trim() });
        repo = createDrizzleRepository(dbClient.db);
        sopStore = createDrizzleSopStore(dbClient.db);
        webhookStore = createDrizzleWebhookStore(dbClient.db);
        persistenceMode = 'postgres';
        close = dbClient.close;
        logger?.info({ action: 'enterprise_db_init', mode: 'postgres' }, 'Enterprise PostgreSQL repository initialized');
    } else {
        repo = createInMemoryRepository();
        persistenceMode = 'memory';
        logger?.warn(
            { action: 'enterprise_db_init', mode: 'memory' },
            'DATABASE_URL not set — using ephemeral in-memory enterprise store'
        );
    }

    const shiftQrSecret = resolveRuntimeSecret(
        options.shiftQrSecret ?? process.env.SHIFT_QR_SECRET,
        'SHIFT_QR_SECRET',
        isProd,
        logger
    );
    const piiHashSecret = resolveRuntimeSecret(
        options.piiHashSecret ?? process.env.SESSION_SECRET,
        'SESSION_SECRET',
        isProd,
        logger
    );
    const cookieName = options.cookieOptions?.cookieName ?? SESSION_COOKIE_NAME;
    const cookieSecure = options.cookieOptions?.secure ?? (process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd);
    const cookieOptions: CookieSecurityOptions = {
        cookieName,
        secure: cookieSecure,
    };

    const otpProvider = createConsoleOtpProvider();
    const emailProvider = createConsoleEmailProvider();
    const ssoProvider = createUnconfiguredSsoProvider();
    const resolveActor = buildActorResolver(repo, cookieName);

    const sopService = createSopService(sopStore ? { store: sopStore } : undefined);
    const webhookEncryptionKey = resolveRuntimeSecret(
        options.webhookEncryptionKey ?? process.env.WEBHOOK_ENCRYPTION_KEY,
        'WEBHOOK_ENCRYPTION_KEY',
        isProd,
        logger
    );
    const webhookDeliveryMode = options.webhookDeliveryMode
        ?? (process.env.WEBHOOK_DELIVERY_MODE === 'http' ? 'http' : 'console');
    const webhookService = createWebhookService({
        store: webhookStore,
        encryptionKey: webhookEncryptionKey,
        deliveryMode: webhookDeliveryMode,
        timeoutMs: Number(process.env.WEBHOOK_TIMEOUT_MS || 5000),
        allowPrivateUrls: process.env.WEBHOOK_ALLOW_PRIVATE_URLS === 'true',
        logger,
    });

    const requireTriageAuth = options.requireTriageAuth ?? process.env.REQUIRE_TRIAGE_AUTH === 'true';
    const softGeofence = options.softGeofence ?? process.env.SOFT_GEOFENCE === 'true';

    const hooks: EnterpriseAppHooks = {
        routes: {
            auth: createAuthRouter({
                repo,
                shiftQrSecret,
                piiHashSecret,
                otpProvider,
                emailProvider,
                ssoProvider,
                cookieOptions,
                enforceGeofence: options.enforceGeofence ?? true,
                softGeofence,
            }),
            orgs: createOrgsRouter({ repo, piiHashSecret, cookieName }),
            sites: createSitesRouter({ repo, shiftQrSecret, piiHashSecret, cookieName }),
            users: createUsersRouter({ repo, piiHashSecret, emailProvider, cookieName }),
            kiosks: createKiosksRouter({ repo, piiHashSecret, cookieName }),
            allowlist: createAllowlistRouter({ repo, piiHashSecret, cookieName }),
            incidents: createIncidentsRouter({ repo, piiHashSecret, cookieName }),
            sops: createSopsRouter({ sopService, resolveActor, logger }),
            webhooks: createWebhooksRouter({ webhookService, resolveActor, logger }),
        },
        sopLookup: sopService,
        webhookDispatcher: webhookService,
        resolveActor,
        requireTriageAuth,
    };

    return { hooks, persistenceMode, repo, close };
}
