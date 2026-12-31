/**
 * Rapid Response AI — Express Application Factory
 *
 * Builds the configured Express application cleanly separated from network
 * binding so integration tests can exercise routes in-process via Supertest.
 */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import {
    apiRateLimiter,
    authRateLimiter,
    correlationId,
    globalErrorHandler,
    logger as defaultLogger,
    requestLogger,
    type RequestWithCorrelation,
} from './middleware/index.js';
import {
    analyzeRequestSchema,
    chatRequestSchema,
    validateRequest,
    type AnalyzeRequestBody,
    type ChatRequestBody,
} from './schemas/validation.js';
import {
    applyDeterministicEscalation,
    applyReportModePolicy,
    buildDeterministicFallback,
    DEFAULT_CHAT_TIMEOUT_MS,
    resolveEmergencyNumber,
    resolvePlantSopReference,
    withTimeout,
} from './services/triageRules.js';
import type { AuthenticatedActor, EnterpriseAppHooks } from './types/enterprise.js';
import type {
    AiUsageMetrics,
    AnalysisResult,
    CreateAppOptions,
    NearbyResource,
    TriageAnalysisPart,
} from './types/triage.js';

export interface ExtendedCreateAppOptions extends CreateAppOptions {
    enterprise?: EnterpriseAppHooks;
}

/**
 * Reads the package version from root `package.json` so `/api/health` never drifts.
 *
 * Returns:
 *     string: Semantic version string, or `'0.0.0'` if unreadable.
 */
function readPackageVersion(): string {
    try {
        const currentDir = path.dirname(fileURLToPath(import.meta.url));
        const pkgPath = path.resolve(currentDir, '../../package.json');
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
        return pkg.version || '0.0.0';
    } catch {
        return '0.0.0';
    }
}

const APP_VERSION = readPackageVersion();

/**
 * Builds and configures the Express application instance.
 *
 * Args:
 *     options (ExtendedCreateAppOptions): Dependency overrides (`aiService`, `logger`, `enableRateLimit`, `chatTimeoutMs`, `staticDir`, `enterprise`).
 *
 * Returns:
 *     Express: Configured Express application.
 */
export function createApp(options: ExtendedCreateAppOptions = {}): Express {
    const {
        aiService = null,
        logger = defaultLogger,
        enableRateLimit = true,
        chatTimeoutMs = Number(process.env.AI_CHAT_TIMEOUT_MS || DEFAULT_CHAT_TIMEOUT_MS),
        staticDir,
        enterprise,
    } = options;

    const app = express();

    // Trust Cloud Run's Google Front End proxy so req.ip and req.protocol stay accurate.
    app.set('trust proxy', 1);

    // ─── Security (Section 15.2) ────────────────────────────────────────────
    const defaultCspDirectives = helmet.contentSecurityPolicy.getDefaultDirectives();
    app.use(helmet({
        contentSecurityPolicy: {
            directives: {
                ...defaultCspDirectives,
                // Allow blob: URLs created by URL.createObjectURL() for scene photo previews.
                'img-src': ["'self'", 'data:', 'blob:'],
                // Avoid breaking local HTTP container runs; Cloud Run enforces HTTPS at the edge.
                'upgrade-insecure-requests': null,
            },
        },
    }));

    // ─── Body & Cookie Parsers ──────────────────────────────────────────────
    // Cap payload at 50 MB to reject oversized camera RAW uploads before base64 decoding.
    app.use(express.json({ limit: '50mb' }));
    app.use(cookieParser());

    // ─── CORS — restricted to known origins + same-origin SPA calls ─────────
    const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:3001')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

    app.use(cors((req, callback) => {
        const origin = req.headers.origin;
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, { origin: true });
            return;
        }

        // Browsers send an Origin header on same-origin POST requests; allow matching Host
        // so the SPA served by Express works on any Cloud Run URL without hardcoding it.
        const requestHost = req.headers.host;
        if (requestHost) {
            try {
                if (new URL(origin).host === requestHost) {
                    callback(null, { origin: true });
                    return;
                }
            } catch {
                // Fall through to reject malformed Origin headers.
            }
        }

        callback(new Error('Not allowed by CORS'));
    }));

    // ─── Correlation ID + Request Logging ───────────────────────────────────
    app.use(correlationId);
    app.use(requestLogger);

    // ─── Rate Limiting ──────────────────────────────────────────────────────
    if (enableRateLimit) {
        app.use('/api/analyze', apiRateLimiter);
        app.use('/api/chat', apiRateLimiter);
        app.use('/api/auth', authRateLimiter);
    }

    // ─── Health Check (FR-600) ──────────────────────────────────────────────
    app.get('/api/health', (_req, res: Response) => {
        res.json({
            status: aiService ? 'healthy' : 'degraded',
            version: APP_VERSION,
            timestamp: new Date().toISOString(),
            uptime: process.uptime(),
            dependencies: {
                ai: {
                    status: aiService ? 'connected' : 'error',
                    provider: aiService?.name || 'not initialized',
                },
            },
        });
    });

    // ─── Enterprise Route Mount Hooks (Step 0 — wired post-merge) ───────────
    const enterpriseRoutes = enterprise?.routes;
    if (enterpriseRoutes?.auth) app.use('/api/auth', enterpriseRoutes.auth);
    if (enterpriseRoutes?.orgs) app.use('/api/orgs', enterpriseRoutes.orgs);
    if (enterpriseRoutes?.sites) app.use('/api/sites', enterpriseRoutes.sites);
    if (enterpriseRoutes?.users) app.use('/api/users', enterpriseRoutes.users);
    if (enterpriseRoutes?.kiosks) app.use('/api/kiosks', enterpriseRoutes.kiosks);
    if (enterpriseRoutes?.allowlist) app.use('/api/allowlist', enterpriseRoutes.allowlist);
    if (enterpriseRoutes?.incidents) app.use('/api/incidents', enterpriseRoutes.incidents);
    if (enterpriseRoutes?.sops) app.use('/api/sops', enterpriseRoutes.sops);
    if (enterpriseRoutes?.webhooks) app.use('/api/webhooks', enterpriseRoutes.webhooks);

    // ─── Triage Auth Gate (opt-in via `REQUIRE_TRIAGE_AUTH=true`) ────────────
    const resolveTriageActor = async (req: Request): Promise<AuthenticatedActor | null> => {
        if (!enterprise?.resolveActor) return null;
        try {
            return await enterprise.resolveActor(req);
        } catch {
            return null;
        }
    };

    const enforceTriageAuth = async (
        req: RequestWithCorrelation & { actor?: AuthenticatedActor },
        res: Response,
        next: NextFunction
    ): Promise<void> => {
        const actor = await resolveTriageActor(req);
        if (actor) {
            req.actor = actor;
        }
        if (enterprise?.requireTriageAuth && !actor) {
            res.status(401).json({
                error: 'Authentication required. Verify shift QR + PIN, phone OTP, or console login.',
            });
            return;
        }
        next();
    };

    // ─── POST /api/analyze ──────────────────────────────────────────────────
    app.post(
        '/api/analyze',
        enforceTriageAuth,
        validateRequest(analyzeRequestSchema),
        async (req: RequestWithCorrelation, res: Response, next: NextFunction) => {
            const startTime = Date.now();

            try {
                const {
                    description = '',
                    location,
                    image,
                    audio,
                    language = 'auto',
                    reportMode = 'emergency',
                } = req.body as AnalyzeRequestBody;
                const emergencyNumber = resolveEmergencyNumber(location);

                // Log non-PII operational metadata only (never raw description, audio, image, or exact GPS)
                logger.info({
                    correlationId: req.correlationId,
                    action: 'analyze_start',
                    hasImage: Boolean(image),
                    hasAudio: Boolean(audio),
                    language,
                    reportMode,
                    hasLocation: true,
                    descriptionLength: description.length,
                }, 'Starting emergency analysis');

                let analysisPart: TriageAnalysisPart;
                let aiMs = 0;
                let usage: AiUsageMetrics | undefined;

                if (!aiService) {
                    analysisPart = buildDeterministicFallback({
                        description,
                        location,
                        reason: 'AI service not initialized',
                    });
                    logger.warn({
                        correlationId: req.correlationId,
                        action: 'analyze_fallback',
                        reason: 'ai_not_initialized',
                        severity: analysisPart.severity,
                    }, 'Using deterministic fallback because AI service is unavailable');
                } else {
                    const aiStart = Date.now();
                    try {
                        const aiResult = await aiService.analyzeEmergency({
                            description,
                            location,
                            imagePart: image,
                            audioPart: audio,
                            language,
                            reportMode,
                        });
                        aiMs = Date.now() - aiStart;
                        usage = aiResult.usage;
                        const modeAdjusted = applyReportModePolicy({
                            reportMode,
                            analysisPart: aiResult,
                        });
                        const escalated = applyDeterministicEscalation({
                            description: [description, aiResult.transcript].filter(Boolean).join(' '),
                            analysisPart: modeAdjusted,
                        });
                        analysisPart = {
                            severity: escalated.severity,
                            summary: escalated.summary,
                            actionList: escalated.actionList,
                            doNotDo: escalated.doNotDo,
                            resourceType: escalated.resourceType,
                            confidence: escalated.confidence ?? 'medium',
                            clarifyingQuestions: escalated.clarifyingQuestions ?? [],
                            hazardCategory: escalated.hazardCategory ?? 'General',
                            detectedLanguage: escalated.detectedLanguage,
                            transcript: escalated.transcript,
                            emergencyNumber,
                            isFallback: false,
                        };
                    } catch (aiError) {
                        aiMs = Date.now() - aiStart;
                        const err = aiError as Error & { code?: string };
                        const reason = err.code === 'ETIMEDOUT'
                            ? 'AI timeout'
                            : 'AI validation or provider error';
                        logger.warn({
                            correlationId: req.correlationId,
                            err: err.message,
                            action: 'analyze_fallback',
                            reason,
                            aiMs,
                            latencyMs: Date.now() - startTime,
                        }, 'AI analysis failed — applying deterministic safety fallback');

                        analysisPart = buildDeterministicFallback({
                            description,
                            location,
                            reason,
                        });
                    }
                }

                // Geospatial resource discovery (non-fatal if grounding times out or fails)
                let nearbyResources: NearbyResource[] = [];
                let groundingMs = 0;
                if (aiService && typeof aiService.discoverNearbyResources === 'function') {
                    const groundingStart = Date.now();
                    try {
                        nearbyResources = await aiService.discoverNearbyResources({
                            resourceType: analysisPart.resourceType,
                            location,
                        });
                    } catch (groundingError) {
                        const err = groundingError as Error;
                        logger.warn({
                            correlationId: req.correlationId,
                            err: err.message,
                            action: 'grounding_failed',
                        }, 'Resource discovery failed — returning empty resources');
                    } finally {
                        groundingMs = Date.now() - groundingStart;
                    }
                }

                const latencyMs = Date.now() - startTime;
                const reqActor = (req as RequestWithCorrelation & { actor?: AuthenticatedActor }).actor ?? null;
                let sopReference = resolvePlantSopReference(analysisPart.hazardCategory);
                if (reqActor && enterprise?.sopLookup) {
                    try {
                        const tenantSop = await enterprise.sopLookup.resolveForHazard({
                            orgId: reqActor.orgId,
                            siteId: reqActor.siteId,
                            hazardCategory: analysisPart.hazardCategory,
                        });
                        if (tenantSop) {
                            sopReference = {
                                code: tenantSop.code,
                                title: tenantSop.title,
                                directive: tenantSop.directive,
                            };
                        }
                    } catch (sopError) {
                        logger.warn({
                            correlationId: req.correlationId,
                            action: 'tenant_sop_lookup_failed',
                            err: sopError instanceof Error ? sopError.message : 'Unknown error',
                        }, 'Tenant SOP lookup failed — falling back to default reference');
                    }
                }
                const finalResult: AnalysisResult = {
                    severity: analysisPart.severity,
                    summary: analysisPart.summary,
                    actionList: analysisPart.actionList,
                    doNotDo: analysisPart.doNotDo,
                    resourceType: analysisPart.resourceType,
                    confidence: analysisPart.confidence,
                    clarifyingQuestions: analysisPart.clarifyingQuestions,
                    hazardCategory: analysisPart.hazardCategory,
                    reportMode,
                    sopReference,
                    ...(analysisPart.detectedLanguage ? { detectedLanguage: analysisPart.detectedLanguage } : {}),
                    ...(analysisPart.transcript ? { transcript: analysisPart.transcript } : {}),
                    latencyMs,
                    emergencyNumber: analysisPart.emergencyNumber || emergencyNumber,
                    nearbyResources,
                    isFallback: Boolean(analysisPart.isFallback),
                    ...(analysisPart.fallbackReason ? { fallbackReason: analysisPart.fallbackReason } : {}),
                };

                const initialHistory = [
                    { role: 'user', text: 'Submitted an emergency report.' },
                    {
                        role: 'model',
                        text: finalResult.isFallback
                            ? `Offline safety guidance generated. Call ${finalResult.emergencyNumber} immediately if anyone is in immediate danger.`
                            : 'Analysis complete. You can now ask follow-up questions.',
                    },
                ];

                const transcriptContext = finalResult.transcript
                    ? ` Voice transcript (${finalResult.detectedLanguage || language}): ${finalResult.transcript}`
                    : '';
                const aiHistory = [
                    { role: 'user', parts: [{ text: `Analyzed worksite incident (${reportMode}). Description: ${description || '(voice audio)'}${transcriptContext}` }] },
                    {
                        role: 'model',
                        parts: [{
                            text: `Initial analysis complete. Severity: ${finalResult.severity}. Matched SOP: ${sopReference.code}. The incident location is at Latitude ${location.latitude}, Longitude ${location.longitude}.`,
                        }],
                    },
                ];

                logger.info({
                    correlationId: req.correlationId,
                    action: 'analyze_complete',
                    severity: finalResult.severity,
                    resourceType: finalResult.resourceType,
                    confidence: finalResult.confidence,
                    hazardCategory: finalResult.hazardCategory,
                    isFallback: finalResult.isFallback,
                    fallbackUsed: finalResult.isFallback,
                    nearbyResourceCount: nearbyResources.length,
                    aiMs,
                    groundingMs,
                    latencyMs,
                    ...(usage
                        ? {
                              inputTokens: usage.inputTokens,
                              outputTokens: usage.outputTokens,
                              costUsd: usage.costUsd,
                          }
                        : {}),
                }, `Analysis complete in ${latencyMs}ms — Severity: ${finalResult.severity}`);

                // Fire-and-forget tenant webhook dispatch so slow receivers never block emergency triage.
                if (reqActor && enterprise?.webhookDispatcher) {
                    const eventType = finalResult.severity === 'Critical' ? 'incident.critical' : 'incident.created';
                    const targetSiteId = reqActor.siteId ?? 'org-wide';
                    void enterprise.webhookDispatcher
                        .dispatchEvent({
                            orgId: reqActor.orgId,
                            siteId: targetSiteId,
                            payload: {
                                event: eventType,
                                eventId: randomUUID(),
                                occurredAt: new Date().toISOString(),
                                orgId: reqActor.orgId,
                                siteId: targetSiteId,
                                incident: {
                                    id: req.correlationId || randomUUID(),
                                    severity: finalResult.severity,
                                    hazardCategory: finalResult.hazardCategory,
                                    reportMode,
                                    status: 'open',
                                    summary: finalResult.summary,
                                    sopCode: sopReference.code,
                                    reporterType: reqActor.kind,
                                    createdAt: new Date().toISOString(),
                                },
                            },
                        })
                        .catch((webhookError) => {
                            logger.warn({
                                correlationId: req.correlationId,
                                action: 'triage_webhook_dispatch_failed',
                                err: webhookError instanceof Error ? webhookError.message : 'Unknown error',
                            }, 'Triage webhook dispatch failed');
                        });
                }

                res.json({ analysis: finalResult, initialHistory, aiHistory });
            } catch (error) {
                next(error);
            }
        }
    );

    // ─── POST /api/chat ─────────────────────────────────────────────────────
    app.post(
        '/api/chat',
        enforceTriageAuth,
        validateRequest(chatRequestSchema),
        async (req: RequestWithCorrelation, res: Response, next: NextFunction) => {
            const startTime = Date.now();

            try {
                if (!aiService) {
                    res.status(503).json({
                        error: 'AI service is not available. Please call local emergency services directly if urgent.',
                    });
                    return;
                }

                const { message, aiHistory, location } = req.body as ChatRequestBody;

                logger.info({
                    correlationId: req.correlationId,
                    action: 'chat_start',
                    messageLength: message.length,
                    historyLength: aiHistory.length,
                }, 'Processing chat message');

                const chat = aiService.createChatSession({
                    history: aiHistory,
                    location,
                });

                const chatResponse = await withTimeout(
                    chat.sendMessage({ message }),
                    chatTimeoutMs,
                    'AI follow-up chat'
                );
                const modelReplyText =
                    chatResponse.text?.trim() ||
                    'Please contact local emergency services immediately if anyone is in danger.';
                // Build clean text-only history deterministically so SDK thought/metadata parts
                // never fail chatRequestSchema validation on subsequent follow-up turns.
                const updatedHistory = [
                    ...aiHistory,
                    { role: 'user' as const, parts: [{ text: message }] },
                    { role: 'model' as const, parts: [{ text: modelReplyText }] },
                ];

                const latencyMs = Date.now() - startTime;
                logger.info({
                    correlationId: req.correlationId,
                    action: 'chat_complete',
                    responseLength: modelReplyText.length,
                    latencyMs,
                }, `Chat response in ${latencyMs}ms`);

                res.json({ text: modelReplyText, aiHistory: updatedHistory });
            } catch (error) {
                const err = error as Error & { code?: string };
                if (err.code === 'ETIMEDOUT') {
                    res.status(504).json({
                        error: 'Follow-up chat timed out. If this is a life-threatening emergency, call emergency services immediately.',
                    });
                    return;
                }
                next(error);
            }
        }
    );

    // ─── Unmatched API Routes — return JSON 404 before SPA fallback ─────────
    app.use('/api', (_req, res: Response) => {
        res.status(404).json({ error: 'API endpoint not found' });
    });

    // ─── Production Static SPA Serving ──────────────────────────────────────
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const defaultStaticDir = path.resolve(currentDir, '../../dist');
    const resolvedStaticDir = staticDir === false
        ? null
        : (staticDir || (fs.existsSync(path.join(defaultStaticDir, 'index.html')) ? defaultStaticDir : null));

    if (resolvedStaticDir) {
        // Cache hashed Vite asset bundles long-term while forcing revalidation on index.html.
        app.use(express.static(resolvedStaticDir, {
            index: false,
            setHeaders: (res, filePath) => {
                if (filePath.endsWith(`${path.sep}index.html`) || filePath.endsWith('/index.html')) {
                    res.setHeader('Cache-Control', 'no-cache');
                } else if (filePath.includes(`${path.sep}assets${path.sep}`) || filePath.includes('/assets/')) {
                    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
                }
            },
        }));

        app.get('*', (_req, res: Response) => {
            res.setHeader('Cache-Control', 'no-cache');
            res.sendFile(path.join(resolvedStaticDir, 'index.html'));
        });
    }

    // ─── Global Error Handler — must be LAST middleware ──────────────────────
    app.use(globalErrorHandler);

    return app;
}
