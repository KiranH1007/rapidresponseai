// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '../frontend/src/App';

describe('App end-to-end flow', () => {
  it('submits emergency form, displays analysis + follow-up chat, and switches tabs', async () => {
    const user = userEvent.setup();

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            analysis: {
              severity: 'Critical',
              summary: 'Severe highway crash.',
              actionList: ['Call 112 immediately.'],
              doNotDo: ['Do not move injured passengers.'],
              resourceType: 'Ambulance',
              emergencyNumber: '112',
              nearbyResources: [],
              isFallback: false,
            },
            initialHistory: [{ role: 'model', text: 'Analysis complete.' }],
            aiHistory: [{ role: 'user', parts: [{ text: 'init' }] }],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            text: 'Dial 112 or 108 in India.',
            aiHistory: [],
          }),
        })
    );

    render(<App />);

    // 2-tap submission: scenario tag + Demo GPS -> Analyze
    await user.click(screen.getByRole('button', { name: 'Road Accident' }));
    await user.click(screen.getByRole('button', { name: /use demo gps/i }));
    await user.click(screen.getByRole('button', { name: /analyze situation/i }));

    expect(await screen.findByText('Analysis Complete')).toBeInTheDocument();
    expect(screen.getByText(/do not move injured passengers/i)).toBeInTheDocument();

    // Send follow-up question
    await user.type(screen.getByPlaceholderText(/ask a question/i), 'Which number?');
    await user.click(screen.getByRole('button', { name: /send message/i }));
    expect(await screen.findByText('Dial 112 or 108 in India.')).toBeInTheDocument();

    // Reset back to form
    await user.click(screen.getByRole('button', { name: /report another incident/i }));
    expect(screen.getByText('Emergency Report')).toBeInTheDocument();

    // Switch to How to Use tab
    await user.click(screen.getByRole('button', { name: /how to use/i }));
    expect(screen.getByRole('button', { name: /emergency ai/i })).toBeInTheDocument();
  });

  it('displays error panel and allows retry when backend fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Backend offline' }),
      })
    );

    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Fire / Smoke' }));
    await user.click(screen.getByRole('button', { name: /use demo gps/i }));
    await user.click(screen.getByRole('button', { name: /analyze situation/i }));

    expect(await screen.findByText('Analysis Failed')).toBeInTheDocument();
    expect(screen.getByText('Backend offline')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(screen.getByText('Emergency Report')).toBeInTheDocument();
  });
});
