// @vitest-environment node
import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestWithCorrelation } from '../../backend/src/middleware/index.js';

const capturedChunks: string[] = [];
const captureStream = {
    write(chunk: string) {
        capturedChunks.push(chunk);
    },
};

vi.mock('pino', async () => {
    const actual = await vi.importActual<typeof import('pino')>('pino');
    const createPino = actual.default;
    const wrapped = (opts?: import('pino').LoggerOptions) => {
        const cleanOpts = { ...opts };
        delete cleanOpts.transport;
        return createPino(cleanOpts, captureStream);
    };
    return { default: wrapped, pino: wrapped };
});

const { correlationId, globalErrorHandler, logger } = await import(
    '../../backend/src/middleware/index.js'
);

describe('middleware', () => {
    beforeEach(() => {
        capturedChunks.length = 0;
    });

    describe('Pino PII & credential redaction', () => {
        it('redacts req.body media/location and nested auth/PII secrets from serialized logs', () => {
            // vitest.config.ts sets LOG_LEVEL=silent globally; enable info just to inspect serialized output.
            const previousLevel = logger.level;
            logger.level = 'info';
            try {
                logger.info(
                    {
                        req: {
                            headers: {
                                authorization: 'Bearer secret-jwt',
                                cookie: 'session=secret-cookie',
                            },
                            body: {
                                image: 'base64-photo-blob',
                                audio: 'base64-audio-blob',
                                description: 'Worker collapsed near Bay 2',
                                location: { latitude: 12.9716, longitude: 77.5946 },
                            },
                        },
                        payload: {
                            image: 'nested-image',
                            audio: 'nested-audio',
                            location: { latitude: 12.97, longitude: 77.59 },
                            inlineData: { data: 'raw-inline-blob' },
                            password: 'super-secret-password',
                            pin: '4829',
                            otp: '913742',
                            phone: '+919876543210',
                            token: 'eyJhbGciOiJIUzI1NiJ9',
                        },
                        safeField: 'retain-me',
                    },
                    'redaction check'
                );
            } finally {
                logger.level = previousLevel;
            }

            const rawOutput = capturedChunks.join('');
            const parsed = JSON.parse(rawOutput.trim()) as Record<string, unknown>;

            // Assert exact redacted structure
            const req = parsed.req as { headers: Record<string, unknown>; body: Record<string, unknown> };
            expect(req.headers.authorization).toBe('[REDACTED]');
            expect(req.headers.cookie).toBe('[REDACTED]');
            expect(req.body.image).toBe('[REDACTED]');
            expect(req.body.audio).toBe('[REDACTED]');
            expect(req.body.description).toBe('[REDACTED]');
            expect(req.body.location).toBe('[REDACTED]');

            const payload = parsed.payload as Record<string, unknown>;
            expect(payload.image).toBe('[REDACTED]');
            expect(payload.audio).toBe('[REDACTED]');
            expect(payload.location).toBe('[REDACTED]');
            expect(payload.inlineData).toBe('[REDACTED]');
            expect(payload.password).toBe('[REDACTED]');
            expect(payload.pin).toBe('[REDACTED]');
            expect(payload.otp).toBe('[REDACTED]');
            expect(payload.phone).toBe('[REDACTED]');
            expect(payload.token).toBe('[REDACTED]');

            expect(parsed.safeField).toBe('retain-me');

            // Ensure none of the sensitive raw values leaked anywhere in the JSON string
            for (const secret of [
                'secret-jwt',
                'secret-cookie',
                'base64-photo-blob',
                'base64-audio-blob',
                'Worker collapsed near Bay 2',
                '12.9716',
                '77.5946',
                'nested-audio',
                'nested-image',
                'raw-inline-blob',
                'super-secret-password',
                '4829',
                '913742',
                '+919876543210',
                'eyJhbGciOiJIUzI1NiJ9',
            ]) {
                expect(rawOutput).not.toContain(secret);
            }
        });
    });

    describe('correlationId', () => {
        it('forwards incoming x-request-id header and sets response header', () => {
            const setHeader = vi.fn();
            const next = vi.fn() as unknown as NextFunction;
            const req = { headers: { 'x-request-id': 'req-123' } } as unknown as RequestWithCorrelation;
            const res = { setHeader } as unknown as Response;

            correlationId(req, res, next);
            expect(req.correlationId).toBe('req-123');
            expect(setHeader).toHaveBeenCalledWith('x-request-id', 'req-123');
            expect(next).toHaveBeenCalledOnce();
        });
    });

    describe('globalErrorHandler', () => {
        it('returns sanitized 500 without leaking internal error details or stack trace', () => {
            const status = vi.fn().mockReturnThis();
            const json = vi.fn();
            const req = {
                correlationId: 'cid-99',
                method: 'POST',
                url: '/api/analyze',
            } as unknown as RequestWithCorrelation;
            const res = { status, json } as unknown as Response;
            const next = vi.fn() as unknown as NextFunction;

            globalErrorHandler(new Error('secret db string'), req as Request, res, next);
            expect(status).toHaveBeenCalledWith(500);
            expect(json).toHaveBeenCalledWith({
                error: 'An internal error occurred. Please try again.',
                correlationId: 'cid-99',
            });
        });
    });
});
