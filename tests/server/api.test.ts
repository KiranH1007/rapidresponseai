// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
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
                    audio: { inlineData: { data: '', mimeType: 'audio/mp3' } },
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
                                confidence: 'high',
                                hazardCategory: 'Thermal_Fire',
                                clarifyingQuestions: ['Is anyone trapped inside the vehicle?'],
                            }),
                            usageMetadata: {
                                promptTokenCount: 1200,
                                candidatesTokenCount: 250,
                            },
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

            const spyLogger: AppLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() };
            const aiService = createAIService({ aiClient: mockClient });
            const app = createApp({ aiService, logger: spyLogger, enableRateLimit: false });

            const res = await request(app)
                .post('/api/analyze')
                .send({
                    description: 'Highway car accident with heavy smoke and one injured driver.',
                    location: sampleLocation,
                });

            expect(res.status).toBe(200);
            expect(res.body.analysis.severity).toBe('Critical');
            expect(res.body.analysis.confidence).toBe('high');
            expect(res.body.analysis.hazardCategory).toBe('Thermal_Fire');
            expect(res.body.analysis.clarifyingQuestions).toEqual(['Is anyone trapped inside the vehicle?']);
            expect(res.body.analysis.usage).toBeUndefined();
            expect(res.body.analysis.doNotDo).toContain('Do not move injured victims unless fire spreads');
            expect(res.body.analysis.nearbyResources).toHaveLength(1);
            expect(res.body.analysis.isFallback).toBe(false);
            expect(res.body.analysis.emergencyNumber).toBe('112');
            expect(res.body.analysis.sopReference?.code).toBe('SOP-FIRE-01');
            expect(typeof res.body.analysis.latencyMs).toBe('number');
            expect(spyLogger.info).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'analyze_complete',
                    inputTokens: 1200,
                    outputTokens: 250,
                    fallbackUsed: false,
                }),
                expect.any(String)
            );
        });

        it('accepts multilingual voice audio without text description and resolves transcript + SOP', async () => {
            const mockAi: AIProvider = {
                name: 'mock',
                analyzeEmergency: vi.fn().mockResolvedValueOnce({
                    severity: 'Critical',
                    summary: 'Toxic ammonia leak reported in Hinglish near scrubber bay.',
                    actionList: ['Evacuate upwind immediately.'],
                    doNotDo: ['Do NOT enter without SCBA.'],
                    resourceType: 'Fire_Rescue',
                    confidence: 'high',
                    hazardCategory: 'Chemical_Hazmat',
                    detectedLanguage: 'Hinglish',
                    transcript: 'Bay 2 mein gas leak hai, two workers coughing.',
                }),
                createChatSession: vi.fn(),
            };
            const app = createApp({ aiService: mockAi, logger: silentLogger, enableRateLimit: false });

            const res = await request(app)
                .post('/api/analyze')
                .send({
                    description: '',
                    audio: { inlineData: { data: 'UklGRg==', mimeType: 'audio/webm' } },
                    language: 'hinglish',
                    reportMode: 'emergency',
                    location: sampleLocation,
                });

            expect(res.status).toBe(200);
            expect(res.body.analysis.detectedLanguage).toBe('Hinglish');
            expect(res.body.analysis.transcript).toContain('gas leak');
            expect(res.body.analysis.sopReference?.code).toBe('SOP-CHEM-04');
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

        it('returns clean multi-turn aiHistory across consecutive chat requests', async () => {
            const sendMessageMock = vi
                .fn()
                .mockResolvedValueOnce({ text: 'Keep clear of the panel.' })
                .mockResolvedValueOnce({ text: 'Lay the person flat and keep warm.' });
            const mockAi: AIProvider = {
                name: 'mock',
                analyzeEmergency: vi.fn(),
                createChatSession: () => ({
                    sendMessage: sendMessageMock,
                    // Simulate SDK returning non-text/empty history so app must construct clean text-only turns
                    getHistory: async () => [],
                }),
            };
            const app = createApp({ aiService: mockAi, logger: silentLogger, enableRateLimit: false });

            const turn1 = await request(app)
                .post('/api/chat')
                .send({ message: 'Power is off?', aiHistory: [], location: sampleLocation });

            expect(turn1.status).toBe(200);
            expect(turn1.body.aiHistory).toHaveLength(2);

            const turn2 = await request(app)
                .post('/api/chat')
                .send({
                    message: 'one person in shock',
                    aiHistory: turn1.body.aiHistory,
                    location: sampleLocation,
                });

            expect(turn2.status).toBe(200);
            expect(turn2.body.text).toBe('Lay the person flat and keep warm.');
            expect(turn2.body.aiHistory).toHaveLength(4);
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

        it('allows same-origin POST requests matching the Host header', async () => {
            const app = createApp({ aiService: null, logger: silentLogger, enableRateLimit: false });
            const res = await request(app)
                .post('/api/analyze')
                .set('Host', 'rapidresponse.a.run.app')
                .set('Origin', 'https://rapidresponse.a.run.app')
                .send({
                    description: 'Vehicle collision on highway shoulder with injured passenger.',
                    location: sampleLocation,
                });

            expect(res.status).toBe(200);
            expect(res.body.analysis.isFallback).toBe(true);
        });
    });

    describe('Production static SPA serving', () => {
        const tempDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rrai-dist-'));
        fs.mkdirSync(path.join(tempDistDir, 'assets'), { recursive: true });
        fs.writeFileSync(path.join(tempDistDir, 'index.html'), '<!doctype html><html><body>SPA_ROOT</body></html>');
        fs.writeFileSync(path.join(tempDistDir, 'assets', 'app-abc123.js'), 'console.log("ok");');

        afterAll(() => {
            fs.rmSync(tempDistDir, { recursive: true, force: true });
        });

        it('serves index.html on / and client routes with CSP allowing blob: previews', async () => {
            const app = createApp({
                aiService: null,
                logger: silentLogger,
                enableRateLimit: false,
                staticDir: tempDistDir,
            });

            const rootRes = await request(app).get('/');
            expect(rootRes.status).toBe(200);
            expect(rootRes.text).toContain('SPA_ROOT');
            expect(rootRes.headers['cache-control']).toBe('no-cache');
            expect(rootRes.headers['content-security-policy']).toContain('blob:');

            const spaRes = await request(app).get('/triage/details');
            expect(spaRes.status).toBe(200);
            expect(spaRes.text).toContain('SPA_ROOT');
        });

        it('serves hashed assets with immutable caching and returns JSON 404 for unknown /api routes', async () => {
            const app = createApp({
                aiService: null,
                logger: silentLogger,
                enableRateLimit: false,
                staticDir: tempDistDir,
            });

            const assetRes = await request(app).get('/assets/app-abc123.js');
            expect(assetRes.status).toBe(200);
            expect(assetRes.headers['cache-control']).toBe('public, max-age=31536000, immutable');

            const api404Res = await request(app).get('/api/does-not-exist');
            expect(api404Res.status).toBe(404);
            expect(api404Res.body.error).toBe('API endpoint not found');
        });
    });
});
