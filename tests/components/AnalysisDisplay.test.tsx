// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AnalysisDisplay } from '../../frontend/src/components/AnalysisDisplay';
import type { AnalysisResult } from '../../frontend/src/types';

const sampleResult: AnalysisResult = {
  severity: 'Critical',
  summary: 'Multi-car highway collision with smoke and suspected chest injury.',
  actionList: [
    'Call 112 immediately and state your exact highway marker.',
    'Keep bystanders uphill and upwind from smoke.',
  ],
  doNotDo: [
    'Do NOT move injured occupants unless fire threatens the vehicle.',
    'Do NOT remove helmets or give water to an injured person.',
  ],
  resourceType: 'Ambulance',
  emergencyNumber: '112',
  nearbyResources: [
    { title: 'Metro Trauma Center', uri: 'https://maps.google.com/?q=12.9716,77.5946' },
  ],
  isFallback: false,
};

describe('AnalysisDisplay', () => {
  it('renders severity, numbered steps, What NOT to Do warnings, and 1-tap call link', () => {
    render(
      <AnalysisDisplay
        result={sampleResult}
        location={{ latitude: 12.9716, longitude: 77.5946 }}
        onReset={vi.fn()}
        chatHistory={[]}
        onSendMessage={vi.fn()}
        isChatLoading={false}
      />
    );

    expect(screen.getByText('Critical')).toBeInTheDocument();
    expect(screen.getByText(/call 112 immediately/i)).toBeInTheDocument();
    expect(screen.getByText(/do not move injured occupants/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /call emergency \(112\)/i })).toHaveAttribute('href', 'tel:112');
    expect(screen.getByRole('link', { name: /metro trauma center/i })).toHaveAttribute(
      'href',
      'https://maps.google.com/?q=12.9716,77.5946'
    );
  });

  it('displays safety fallback banner when deterministic rules were used', () => {
    render(
      <AnalysisDisplay
        result={{ ...sampleResult, isFallback: true, fallbackReason: 'AI timeout' }}
        onReset={vi.fn()}
        chatHistory={[]}
        onSendMessage={vi.fn()}
        isChatLoading={false}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent(/safety fallback mode active/i);
    expect(screen.getByRole('status')).toHaveTextContent(/ai timeout/i);
  });

  it('shares or copies formatted location and summary on 1-tap Share click', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: undefined,
    });

    render(
      <AnalysisDisplay
        result={sampleResult}
        location={{ latitude: 12.9716, longitude: 77.5946 }}
        onReset={vi.fn()}
        chatHistory={[]}
        onSendMessage={vi.fn()}
        isChatLoading={false}
      />
    );

    await user.click(screen.getByRole('button', { name: /share location & summary/i }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('https://maps.google.com/?q=12.9716,77.5946'));
    expect(screen.getByRole('button', { name: /location & summary copied!/i })).toBeInTheDocument();
  });

  it('triggers onReset when Report Another Incident is clicked', async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    render(
      <AnalysisDisplay
        result={sampleResult}
        onReset={onReset}
        chatHistory={[]}
        onSendMessage={vi.fn()}
        isChatLoading={false}
      />
    );

    await user.click(screen.getByRole('button', { name: /report another incident/i }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('displays confidence badge, low-confidence escalation note, hazard tag, and exports EHS report', async () => {
    const user = userEvent.setup();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: undefined });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <AnalysisDisplay
        result={{
          ...sampleResult,
          confidence: 'low',
          hazardCategory: 'Chemical_Hazmat',
          clarifyingQuestions: ['Is the chemical leak contained?'],
        }}
        location={{ latitude: 12.9716, longitude: 77.5946 }}
        onReset={vi.fn()}
        chatHistory={[]}
        onSendMessage={vi.fn()}
        isChatLoading={false}
      />
    );

    expect(screen.getByTestId('confidence-badge')).toHaveTextContent('Confidence: Low — Escalate');
    expect(screen.getByTestId('hazard-badge')).toHaveTextContent('Hazard: Chemical / Hazmat');
    expect(screen.getByRole('note')).toHaveTextContent(/escalate to local emergency services/i);
    expect(screen.getByText('Is the chemical leak contained?')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /export ehs report/i }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Chemical / Hazmat'));
    expect(screen.getByRole('button', { name: /ehs report copied!/i })).toBeInTheDocument();
  });

  it('uses calm slate styling on Minor severity and amber border on Critical without loud red block', () => {
    const { rerender } = render(
      <AnalysisDisplay
        result={{ ...sampleResult, severity: 'Minor' }}
        onReset={vi.fn()}
        chatHistory={[]}
        onSendMessage={vi.fn()}
        isChatLoading={false}
      />
    );

    const minorLink = screen.getByRole('link', { name: /call emergency \(112\)/i });
    expect(minorLink).toHaveClass('bg-slate-700/80');
    expect(minorLink).not.toHaveClass('bg-red-600');
    expect(screen.getByText(/estimated from gps/i)).toBeInTheDocument();

    rerender(
      <AnalysisDisplay
        result={{ ...sampleResult, severity: 'Critical' }}
        onReset={vi.fn()}
        chatHistory={[]}
        onSendMessage={vi.fn()}
        isChatLoading={false}
      />
    );

    const criticalLink = screen.getByRole('link', { name: /call emergency \(112\)/i });
    expect(criticalLink).toHaveClass('bg-amber-500/15');
    expect(criticalLink).not.toHaveClass('bg-red-600');
  });

  it('displays grounded Site SOP card, voice transcript, and Control Room button', async () => {
    const user = userEvent.setup();
    const onOpenConsole = vi.fn();
    render(
      <AnalysisDisplay
        result={{
          ...sampleResult,
          detectedLanguage: 'Hinglish',
          transcript: 'Bay 2 mein gas leak hai',
          sopReference: {
            code: 'SOP-CHEM-04',
            title: 'Chemical Spill & Scrubber Isolation (Apex Plant B)',
            directive: 'Evacuate upwind to Assembly Point B.',
          },
        }}
        onReset={vi.fn()}
        onOpenConsole={onOpenConsole}
        chatHistory={[]}
        onSendMessage={vi.fn()}
        isChatLoading={false}
      />
    );

    expect(screen.getByText(/voice transcript \(hinglish\):/i)).toBeInTheDocument();
    expect(screen.getByTestId('sop-reference')).toHaveTextContent('SOP-CHEM-04');
    await user.click(screen.getByRole('button', { name: /view in ehs control room/i }));
    expect(onOpenConsole).toHaveBeenCalledTimes(1);
  });
});
