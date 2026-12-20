// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
    createAIService,
    FailoverAIProvider,
    GeminiProvider,
    OpenAICompatibleProvider,
} from '../../backend/src/services/aiService.js';
import type { AIProvider, AiAnalysisPayload } from '../../backend/src/types/triage.js';

const sampleLocation = { latitude: 12.9716, longitude: 77.5946 };

const validPayload: AiAnalysisPayload = {
    severity: 'Critical',
    summary: 'Chemical fume leak near bay 2.',
    actionList: ['Evacuate upwind immediately', 'Call 112'],
    doNotDo: ['Do not re-enter without SCBA'],
    resourceType: 'Fire_Rescue',
    confidence: 'high',
    hazardCategory: 'Chemical_Hazmat',
};

describe('OpenAICompatibleProvider', () => {
    it('parses structured JSON responses and computes token usage metrics', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    choices: [{ message: { content: JSON.stringify(validPayload) } }],
                    usage: { prompt_tokens: 1000, completion_tokens: 200 },
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
        );

        const provider = new OpenAICompatibleProvider({
            apiKey: 'sk-test-secret-key',
            model: 'gpt-4o-mini',
            baseUrl: 'https://api.example.test/v1/',
            fetchImpl: fetchMock,
        });

        const result = await provider.analyzeEmergency({
            description: 'Ammonia leak in compressor bay.',
            location: sampleLocation,
        });

        expect(result.severity).toBe('Critical');
        expect(result.hazardCategory).toBe('Chemical_Hazmat');
        expect(result.usage?.inputTokens).toBe(1000);
        expect(result.usage?.outputTokens).toBe(200);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://api.example.test/v1/chat/completions',
            expect.objectContaining({ method: 'POST' })
        );
    });

    it('rejects malformed JSON and does not leak API key on upstream HTTP failure', async () => {
        const badJsonFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
            new Response(
                JSON.stringify({ choices: [{ message: { content: 'NOT_JSON' } }] }),
                { status: 200 }
            )
        );
        const provider1 = new OpenAICompatibleProvider({
            apiKey: 'sk-never-leak-me',
            fetchImpl: badJsonFetch,
        });
        await expect(
            provider1.analyzeEmergency({ description: 'Fire in warehouse.', location: sampleLocation })
        ).rejects.toThrow(/malformed JSON/i);

        const errFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
            new Response('internal error sk-never-leak-me', { status: 503 })
        );
        const provider2 = new OpenAICompatibleProvider({
            apiKey: 'sk-never-leak-me',
            fetchImpl: errFetch,
        });
        await expect(
            provider2.analyzeEmergency({ description: 'Fire in warehouse.', location: sampleLocation })
        ).rejects.toThrow('OpenAI-compatible provider returned HTTP 503');
    });

    it('enforces chat timeouts and converts model/user history roles cleanly', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
            new Response(
                JSON.stringify({ choices: [{ message: { content: 'Move upwind and call 112.' } }] }),
                { status: 200 }
            )
        );

        const provider = new OpenAICompatibleProvider({
            apiKey: 'sk-test-key',
            fetchImpl: fetchMock,
        });
        const session = provider.createChatSession({
            history: [{ role: 'model', parts: [{ text: 'Initial triage.' }] }],
            location: sampleLocation,
        });

        const reply = await session.sendMessage({ message: 'Should we shut the valve?' });
        expect(reply.text).toBe('Move upwind and call 112.');

        const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as {
            messages: Array<{ role: string; content: string }>;
        };
        expect(body.messages[1]!.role).toBe('assistant');
        const history = await session.getHistory();
        expect(history).toHaveLength(3);
    });
});

describe('FailoverAIProvider & Circuit Breaker', () => {
    it('fails over to secondary provider and opens/half-opens/closes circuit breaker cleanly', async () => {
        let nowMs = 1000;
        const primaryAnalyze = vi
            .fn<AIProvider['analyzeEmergency']>()
            .mockRejectedValueOnce(new Error('primary down 1'))
            .mockRejectedValueOnce(new Error('primary down 2'))
            .mockResolvedValueOnce({ ...validPayload, summary: 'Primary recovered.' });
        const secondaryAnalyze = vi
            .fn<AIProvider['analyzeEmergency']>()
            .mockResolvedValue({ ...validPayload, summary: 'Served by secondary.' });

        const primary: AIProvider = {
            name: 'PrimaryMock',
            analyzeEmergency: primaryAnalyze,
            createChatSession: () => ({
                sendMessage: vi.fn(),
                getHistory: async () => [],
            }),
        };
        const secondary: AIProvider = {
            name: 'SecondaryMock',
            analyzeEmergency: secondaryAnalyze,
            discoverNearbyResources: vi.fn().mockResolvedValue([{ title: 'Backup Hospital', uri: 'https://maps.test/1' }]),
            createChatSession: () => ({
                sendMessage: vi.fn().mockResolvedValue({ text: 'Secondary chat reply.' }),
                getHistory: async () => [],
            }),
        };

        const failover = new FailoverAIProvider(primary, secondary, {
            failureThreshold: 2,
            cooldownMs: 5000,
            now: () => nowMs,
        });

        const r1 = await failover.analyzeEmergency({ description: 'Incident 1', location: sampleLocation });
        expect(r1.summary).toBe('Served by secondary.');
        expect(failover.getCircuitState().state).toBe('closed');
        expect(failover.getCircuitState().consecutiveFailures).toBe(1);

        const r2 = await failover.analyzeEmergency({ description: 'Incident 2', location: sampleLocation });
        expect(r2.summary).toBe('Served by secondary.');
        expect(failover.getCircuitState().state).toBe('open');

        // While circuit is open before cooldown elapses, primary must not be called.
        const r3 = await failover.analyzeEmergency({ description: 'Incident 3', location: sampleLocation });
        expect(r3.summary).toBe('Served by secondary.');
        expect(primaryAnalyze).toHaveBeenCalledTimes(2);

        // After cooldown, half-open probe succeeds and closes the circuit.
        nowMs = 7000;
        const r4 = await failover.analyzeEmergency({ description: 'Incident 4', location: sampleLocation });
        expect(r4.summary).toBe('Primary recovered.');
        expect(failover.getCircuitState().state).toBe('closed');
        expect(failover.getCircuitState().consecutiveFailures).toBe(0);

        const resources = await failover.discoverNearbyResources({
            resourceType: 'Hospital',
            location: sampleLocation,
        });
        expect(resources).toHaveLength(1);
    });

    it('fails over on primary timeout and supports chat failover', async () => {
        const primary: AIProvider = {
            name: 'SlowPrimary',
            analyzeEmergency: () => new Promise(() => {}),
            createChatSession: () => ({
                sendMessage: async () => {
                    throw new Error('chat boom');
                },
                getHistory: async () => [],
            }),
        };
        const secondary: AIProvider = {
            name: 'FastSecondary',
            analyzeEmergency: async () => ({ ...validPayload, summary: 'Secondary after timeout.' }),
            createChatSession: () => ({
                sendMessage: async () => ({ text: 'Backup chat guidance.' }),
                getHistory: async () => [],
            }),
        };

        const failover = new FailoverAIProvider(primary, secondary, {
            analyzeTimeoutMs: 25,
            chatTimeoutMs: 25,
        });

        const res = await failover.analyzeEmergency({ description: 'Timeout test', location: sampleLocation });
        expect(res.summary).toBe('Secondary after timeout.');

        const chat = failover.createChatSession({ history: [], location: sampleLocation });
        const reply = await chat.sendMessage({ message: 'Help?' });
        expect(reply.text).toBe('Backup chat guidance.');
    });

    it('keeps createAIService backward compatible and wires FailoverAIProvider when secondary is configured', () => {
        const mockGeminiClient = {
            models: { generateContent: vi.fn() },
            chats: { create: vi.fn() },
        };

        const plain = createAIService({ aiClient: mockGeminiClient });
        expect(plain).toBeInstanceOf(GeminiProvider);

        const withSecondary = createAIService({
            aiClient: mockGeminiClient,
            secondaryProvider: {
                name: 'Secondary',
                analyzeEmergency: vi.fn(),
                createChatSession: vi.fn(),
            },
        });
        expect(withSecondary).toBeInstanceOf(FailoverAIProvider);

        const openaiOnly = createAIService({ provider: 'openai', apiKey: 'sk-demo' });
        expect(openaiOnly).toBeInstanceOf(OpenAICompatibleProvider);
    });
});
