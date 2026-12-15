// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '../frontend/src/App';

describe('App end-to-end B2B EHS flow', () => {
  it('submits Field Intake, displays SOP + follow-up chat, and switches to EHS Control Room', async () => {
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
              summary: 'Toxic ammonia spill near Scrubber Bay.',
              actionList: ['Evacuate upwind immediately.'],
              doNotDo: ['Do not enter without SCBA.'],
              resourceType: 'Fire_Rescue',
              confidence: 'high',
              hazardCategory: 'Chemical_Hazmat',
              sopReference: {
                code: 'SOP-CHEM-04',
                title: 'Chemical Spill & Scrubber Isolation (Apex Plant B)',
                directive: 'Evacuate upwind to Assembly Point B.',
              },
              emergencyNumber: '112',
              nearbyResources: [],
              isFallback: false,
              latencyMs: 1120,
            },
            initialHistory: [{ role: 'model', text: 'Analysis complete.' }],
            aiHistory: [{ role: 'user', parts: [{ text: 'init' }] }],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            text: 'Dial 112 and alert Plant B EHS desk.',
            aiHistory: [],
          }),
        })
    );

    render(<App />);

    // 2-tap submission: EHS hazard card + Plant B GPS -> Submit
    await user.click(screen.getByRole('button', { name: /chemical \/ gas/i }));
    await user.click(screen.getByRole('button', { name: /use plant b gps/i }));
    await user.click(screen.getByRole('button', { name: /get help now/i }));

    expect(await screen.findByText('Analysis Complete')).toBeInTheDocument();
    expect(screen.getByTestId('sop-reference')).toHaveTextContent('SOP-CHEM-04');

    // Send follow-up question
    await user.type(screen.getByPlaceholderText(/ask a question/i), 'Which number?');
    await user.click(screen.getByRole('button', { name: /send message/i }));
    expect(await screen.findByText('Dial 112 and alert Plant B EHS desk.')).toBeInTheDocument();

    // Jump straight into EHS Control Room and verify live incident logged
    await user.click(screen.getByRole('button', { name: /view in ehs control room/i }));
    expect(screen.getByRole('heading', { name: 'EHS Control Room' })).toBeInTheDocument();
    expect(screen.getByText('Toxic ammonia spill near Scrubber Bay.')).toBeInTheDocument();

    // Open and close help guide modal
    await user.click(screen.getByRole('button', { name: /how to use rapid response ai/i }));
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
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
    await user.click(screen.getByRole('button', { name: /fire \/ smoke/i }));
    await user.click(screen.getByRole('button', { name: /use plant b gps/i }));
    await user.click(screen.getByRole('button', { name: /get help now/i }));

    expect(await screen.findByText('Analysis Failed')).toBeInTheDocument();
    expect(screen.getByText('Backend offline')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(screen.getByText('Report an Incident')).toBeInTheDocument();
  });
});
