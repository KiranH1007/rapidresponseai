// @vitest-environment node
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../backend/src/app.js';
import { createAIService } from '../../backend/src/services/aiService.js';
import type { AIProvider, AppLogger } from '../../backend/src/types/triage.js';

const silentLogger: AppLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
};

const sampleLocation = { latitude: 12.9716, longitude: 77.5946 };

describe('Express API Integration', () => {
    describe('GET /api/health', () => {
        it('returns healthy when AI service is connected', async () => {
            const mockAi: AIProvider = {
                name: 'Gemini (mock)',
                analyzeEmergency: vi.fn(),
                createChatSession: vi.fn(),
            };
            const app = createApp({ aiService: mockAi, logger: silentLogger, enableRateLimit: false });

            const res = await request(app).get('/api/health');
            expect(res.status).toBe(200);
            expect(res.body.status).toBe('healthy');
            expect(res.body.dependencies.ai.status).toBe('connected');
        });

        it('returns degraded when AI service is not initialized', async () => {
            const app = createApp({ aiService: null, logger: silentLogger, enableRateLimit: false });

            const res = await request(app).get('/api/health');
            expect(res.status).toBe(200);
            expect(res.body.status).toBe('degraded');
            expect(res.body.dependencies.ai.status).toBe('error');
        });
    });

    describe('POST /api/analyze', () => {
        it('rejects malformed requests with 400 and field errors', async () => {
            const app = createApp({ aiService: null, logger: silentLogger, enableRateLimit: false });

            const res = await request(app)
                .post('/api/analyze')
                .send({
                    description: 'short',
                    location: { latitude: 200, longitude: 77 },
                    image: { inlineData: { data: 'abc', mimeType: 'image/gif' } },
                });

            expect(res.status).toBe(400);
            expect(res.body.error).toBe('Validation failed');
            expect(res.body.details.length).toBeGreaterThanOrEqual(3);
        });

        it('returns validated AI analysis and nearby resources on success', async () => {
            const mockClient = {
                models: {
                    generateContent: vi
                        .fn()
                        .mockResolvedValueOnce({
                            text: JSON.stringify({
                                severity: 'Critical',
                                summary: 'Severe collision with smoke.',
                                actionList: ['Call 112', 'Keep clear of smoke'],
                                doNotDo: ['Do not move injured victims unless fire spreads'],
                                resourceType: 'Ambulance',
                            }),
                        })
                        .mockResolvedValueOnce({
                            candidates: [
                                {
                                    groundingMetadata: {
                                        groundingChunks: [
                                            { maps: { title: 'City General Hospital', uri: 'https://maps.google.com/?q=1' } },
                                        ],
                                    },
                                },
                            ],
                        }),
                },
                chats: { create: vi.fn() },
            };

            const aiService = createAIService({ aiClient: mockClient });
            const app = createApp({ aiService, logger: silentLogger, enableRateLimit: false });

            const res = await request(app)
                .post('/api/analyze')
                .send({
                    description: 'Highway car accident with heavy smoke and one injured driver.',
                    location: sampleLocation,
                });

            expect(res.status).toBe(200);
            expect(res.body.analysis.severity).toBe('Critical');
            expect(res.body.analysis.doNotDo).toContain('Do not move injured victims unless fire spreads');
            expect(res.body.analysis.nearbyResources).toHaveLength(1);
            expect(res.body.analysis.isFallback).toBe(false);
            expect(res.body.analysis.emergencyNumber).toBe('112');
        });

        it('falls back to deterministic safety rules when AI times out', async () => {
            const mockClient = {
                models: {
                    generateContent: vi.fn().mockImplementation(
                        () => new Promise((resolve) => setTimeout(() => resolve({ text: '{}' }), 120))
                    ),
                },
                chats: { create: vi.fn() },
            };

            const aiService = createAIService({
                aiClient: mockClient,
                analyzeTimeoutMs: 25,
                groundingTimeoutMs: 25,
            });
            const app = createApp({ aiService, logger: silentLogger, enableRateLimit: false });

            const res = await request(app)
                .post('/api/analyze')
                .send({
                    description: 'Person unconscious and bleeding heavily after fall.',
                    location: { latitude: 37.7749, longitude: -122.4194 },
                });

            expect(res.status).toBe(200);
            expect(res.body.analysis.isFallback).toBe(true);
            expect(res.body.analysis.fallbackReason).toBe('AI timeout');
            expect(res.body.analysis.severity).toBe('Critical');
            expect(res.body.analysis.emergencyNumber).toBe('911');
            expect(res.body.analysis.doNotDo.length).toBeGreaterThan(0);
        });

        it('falls back cleanly when AI returns malformed JSON', async () => {
            const mockClient = {
                models: {
                    generateContent: vi
                        .fn()
                        .mockResolvedValueOnce({ text: 'NOT_VALID_JSON' })
                        .mockRejectedValueOnce(new Error('grounding unavailable')),
                },
                chats: { create: vi.fn() },
            };

            const aiService = createAIService({ aiClient: mockClient });
            const app = createApp({ aiService, logger: silentLogger, enableRateLimit: false });

            const res = await request(app)
                .post('/api/analyze')
                .send({
                    description: 'Building fire with thick smoke in stairwell.',
                    location: sampleLocation,
                });

            expect(res.status).toBe(200);
            expect(res.body.analysis.isFallback).toBe(true);
            expect(res.body.analysis.severity).toBe('Critical');
            expect(res.body.analysis.resourceType).toBe('Fire_Rescue');
            expect(res.body.analysis.nearbyResources).toEqual([]);
        });

        it('does not log raw description or base64 image payload', async () => {
            const spyLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() };
            const app = createApp({ aiService: null, logger: spyLogger, enableRateLimit: false });

            await request(app)
                .post('/api/analyze')
                .send({
                    description: 'SECRET_USER_NAME injured at private home address',
                    location: sampleLocation,
                    image: { inlineData: { data: 'BASE64_SENSITIVE_DATA', mimeType: 'image/png' } },
                });

            const loggedStrings = JSON.stringify(spyLogger.info.mock.calls) + JSON.stringify(spyLogger.warn.mock.calls);
            expect(loggedStrings).not.toContain('SECRET_USER_NAME');
            expect(loggedStrings).not.toContain('BASE64_SENSITIVE_DATA');
        });
    });

    describe('POST /api/chat', () => {
        it('returns 503 when AI service is unavailable', async () => {
            const app = createApp({ aiService: null, logger: silentLogger, enableRateLimit: false });
            const res = await request(app)
                .post('/api/chat')
                .send({ message: 'What number should I call?', aiHistory: [], location: sampleLocation });

            expect(res.status).toBe(503);
        });

        it('returns 504 when chat exceeds timeout', async () => {
            const mockAi: AIProvider = {
                name: 'mock',
                analyzeEmergency: vi.fn(),
                createChatSession: () => ({
                    sendMessage: () => new Promise((resolve) => setTimeout(() => resolve({ text: 'late' }), 100)),
                    getHistory: async () => [],
                }),
            };
            const app = createApp({ aiService: mockAi, logger: silentLogger, enableRateLimit: false, chatTimeoutMs: 20 });

            const res = await request(app)
                .post('/api/chat')
                .send({ message: 'Should I move him?', aiHistory: [], location: sampleLocation });

            expect(res.status).toBe(504);
            expect(res.body.error).toMatch(/timed out/i);
        });
    });

    describe('Security middleware', () => {
        it('rejects disallowed CORS origins with 403', async () => {
            const app = createApp({ aiService: null, logger: silentLogger, enableRateLimit: false });
            const res = await request(app)
                .get('/api/health')
                .set('Origin', 'https://evil.example.com');

            expect(res.status).toBe(403);
        });
    });
});
