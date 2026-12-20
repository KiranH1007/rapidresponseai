/**
 * Express Middleware Stack
 *
 * FR-603: Structured JSON logging (Pino)
 * FR-604: Correlation ID per request
 * FR-602: Rate limiting
 * FR-605: Global error handler
 */

import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import pino from 'pino';
import { pinoHttp } from 'pino-http';

export interface RequestWithCorrelation extends Request {
    correlationId?: string;
}

// ─── Logger (FR-603) ─────────────────────────────────────────────────────────

export const logger = pino({
    level: process.env.LOG_LEVEL || 'info',
    // Never log raw PII, credentials/OTPs, media blobs, or exact GPS coordinates
    redact: {
        paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.body.image',
            'req.body.audio',
            'req.body.description',
            'req.body.location',
            '*.image',
            '*.description',
            '*.audio',
            '*.location',
            '*.inlineData',
            '*.password',
            '*.pin',
            '*.otp',
            '*.phone',
            '*.token',
        ],
        censor: '[REDACTED]',
    },
    ...(process.env.NODE_ENV !== 'production' && {
        transport: {
            target: 'pino/file',
            options: { destination: 1 }, // stdout
        },
    }),
});

// ─── Correlation ID Middleware (FR-604) ──────────────────────────────────────

/**
 * Attaches or forwards an `x-request-id` correlation ID on every request/response.
 *
 * Args:
 *     req (RequestWithCorrelation): Incoming Express request.
 *     res (Response): Outgoing Express response.
 *     next (NextFunction): Express continuation callback.
 */
export function correlationId(
    req: RequestWithCorrelation,
    res: Response,
    next: NextFunction
): void {
    const headerValue = req.headers['x-request-id'];
    const id = Array.isArray(headerValue) ? headerValue[0] : headerValue || randomUUID();
    req.correlationId = id;
    res.setHeader('x-request-id', id);
    next();
}

// ─── Request Logger Middleware (FR-603) ──────────────────────────────────────

export const requestLogger = pinoHttp({
    logger,
    genReqId: (req) => (req as unknown as RequestWithCorrelation).correlationId || randomUUID(),
    customLogLevel: (_req, res, err) => {
        if (res.statusCode >= 500 || err) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
    },
    serializers: {
        req: (req) => ({
            method: req.method,
            url: req.url,
            correlationId: (req.raw as RequestWithCorrelation | undefined)?.correlationId,
        }),
        res: (res) => ({
            statusCode: res.statusCode,
        }),
    },
    // Don't log health check requests to reduce noise
    autoLogging: {
        ignore: (req) => req.url === '/api/health',
    },
});

// ─── Rate Limiter (FR-602) ──────────────────────────────────────────────────

export const apiRateLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute window
    max: Number.parseInt(process.env.RATE_LIMIT_MAX || '30', 10), // 30 requests/minute/IP
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: 'Too many requests. Please wait a moment and try again.',
    },
    handler: (_req, res) => {
        res.status(429).json({
            error: 'Too many requests. Please wait a moment and try again.',
        });
    },
});

// Tighter per-IP cap on authentication endpoints to blunt password, OTP, and 4-digit PIN brute force.
export const authRateLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute window
    max: Number.parseInt(process.env.AUTH_RATE_LIMIT_MAX || '20', 10),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: 'Too many authentication attempts. Please wait a minute and try again.',
    },
    handler: (_req, res) => {
        res.status(429).json({
            error: 'Too many authentication attempts. Please wait a minute and try again.',
        });
    },
});

// ─── Global Error Handler (FR-605) ──────────────────────────────────────────

interface HttpError extends Error {
    type?: string;
}

/**
 * Catches unhandled exceptions and returns sanitized JSON error responses.
 *
 * Args:
 *     err (HttpError): Thrown error or middleware rejection.
 *     req (RequestWithCorrelation): Express request carrying `correlationId`.
 *     res (Response): Express response handle.
 *     _next (NextFunction): Unused Express next callback.
 */
export function globalErrorHandler(
    err: HttpError,
    req: RequestWithCorrelation,
    res: Response,
    _next: NextFunction
): void {
    const reqCorrelationId = req.correlationId || 'unknown';

    // Log the full error internally (for debugging)
    logger.error({
        err: {
            message: err.message,
            stack: err.stack,
            name: err.name,
        },
        correlationId: reqCorrelationId,
        method: req.method,
        url: req.url,
    }, 'Unhandled error');

    if (err.message === 'Not allowed by CORS') {
        res.status(403).json({ error: 'Origin not allowed' });
        return;
    }

    // Payload too large (>50 MB image)
    if (err.type === 'entity.too.large') {
        res.status(413).json({
            error: 'Payload too large. Image must be under 50 MB.',
        });
        return;
    }

    if (err.type === 'entity.parse.failed') {
        res.status(400).json({
            error: 'Invalid JSON in request body.',
        });
        return;
    }

    res.status(500).json({
        error: 'An internal error occurred. Please try again.',
        correlationId: reqCorrelationId,
    });
}
