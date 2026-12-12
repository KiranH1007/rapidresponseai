// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { startAnalysisChat } from '../../frontend/src/services/geminiService';

describe('geminiService API client', () => {
  it('posts to /api/analyze, normalizes analysis, and streams /api/chat', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          analysis: {
            severity: 'Critical',
            summary: 'Highway collision.',
            actionList: ['Call 112'],
            doNotDo: ['Do not move victim'],
            resourceType: 'Ambulance',
            nearbyResources: [],
          },
          initialHistory: [{ role: 'model', text: 'Analysis complete.' }],
          aiHistory: [{ role: 'user', parts: [{ text: 'init' }] }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          text: 'Keep airway clear.',
          aiHistory: [{ role: 'model', parts: [{ text: 'Keep airway clear.' }] }],
        }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const { analysis, chat, initialHistory } = await startAnalysisChat(
      'Car accident on highway',
      null,
      { latitude: 12.9716, longitude: 77.5946 }
    );

    expect(analysis.severity).toBe('Critical');
    expect(analysis.doNotDo).toEqual(['Do not move victim']);
    expect(initialHistory).toHaveLength(1);

    const chunks: string[] = [];
    for await (const chunk of chat.sendMessageStream({ message: 'What next?' })) {
      chunks.push(chunk.text);
    }
    expect(chunks).toEqual(['Keep airway clear.']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('surfaces backend error messages when /api/analyze fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Validation failed' }),
      })
    );

    await expect(
      startAnalysisChat('short', null, { latitude: 12.9716, longitude: 77.5946 })
    ).rejects.toThrow('Validation failed');
  });
});
