// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EhsControlRoom } from '../../frontend/src/components/EhsControlRoom';
import type { IncidentRecord } from '../../frontend/src/types';

const mockIncidents: IncidentRecord[] = [
  {
    id: 'INC-301',
    createdAt: '2026-12-13T19:00:00.000Z',
    description: 'Ammonia smell near compressor.',
    location: { latitude: 12.9716, longitude: 77.5946 },
    status: 'Open',
    chatHistory: [],
    result: {
      severity: 'Critical',
      summary: 'Ammonia vapor leak detected near Compressor Bay 2.',
      actionList: ['Evacuate upwind'],
      doNotDo: ['Do NOT enter without SCBA'],
      resourceType: 'Fire_Rescue',
      confidence: 'high',
      hazardCategory: 'Chemical_Hazmat',
      reportMode: 'emergency',
      detectedLanguage: 'Hinglish',
      sopReference: {
        code: 'SOP-CHEM-04',
        title: 'Chemical Spill & Scrubber Isolation (Apex Plant B)',
        directive: 'Evacuate upwind to Assembly Point B.',
      },
      nearbyResources: [],
      latencyMs: 1350,
    },
  },
];

describe('EhsControlRoom', () => {
  it('renders telemetry strip, incident details, SOP citation, and updates status on click', async () => {
    const user = userEvent.setup();
    const onUpdateStatus = vi.fn();
    const onNewFieldReport = vi.fn();

    render(
      <EhsControlRoom
        incidents={mockIncidents}
        onUpdateStatus={onUpdateStatus}
        onNewFieldReport={onNewFieldReport}
      />
    );

    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('1350 ms')).toBeInTheDocument();
    expect(screen.getByText(/sop-chem-04:/i)).toBeInTheDocument();
    expect(screen.getByText(/voice: hinglish/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /mark dispatched/i }));
    expect(onUpdateStatus).toHaveBeenCalledWith('INC-301', 'Dispatched');

    await user.click(screen.getByRole('button', { name: /\+ new field intake/i }));
    expect(onNewFieldReport).toHaveBeenCalledTimes(1);
  });

  it('renders clean empty state and dash KPIs when no telemetry exists', () => {
    render(
      <EhsControlRoom
        incidents={[]}
        onUpdateStatus={vi.fn()}
        onNewFieldReport={vi.fn()}
        isPersistent
      />
    );

    expect(screen.getByText(/no incidents logged for this shift yet/i)).toBeInTheDocument();
    expect(screen.getByText('Persistent DB')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.queryByText(/< \$0\.001/i)).not.toBeInTheDocument();
  });

  it('computes average AI unit cost from incident telemetry', () => {
    render(
      <EhsControlRoom
        incidents={[
          { ...mockIncidents[0], costUsd: 0.0004 },
          {
            ...mockIncidents[0],
            id: 'INC-302',
            costUsd: 0.0008,
            result: { ...mockIncidents[0].result, latencyMs: 1650 },
          },
        ]}
        onUpdateStatus={vi.fn()}
        onNewFieldReport={vi.fn()}
      />
    );

    expect(screen.getByText('1500 ms')).toBeInTheDocument();
    expect(screen.getByText('$0.0006 / triage')).toBeInTheDocument();
  });
});
