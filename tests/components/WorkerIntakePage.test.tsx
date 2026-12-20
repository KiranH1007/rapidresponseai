// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { WorkerIntakePage } from '../../frontend/src/pages/WorkerIntakePage';
import type { EnterpriseApiClient } from '../../frontend/src/services/enterpriseApi';
import type { AuthSessionResponse } from '../../frontend/src/types/enterprise';

const shiftSession: AuthSessionResponse = {
  actor: {
    sessionId: 'qr-sess-1',
    kind: 'shift_qr',
    actorId: 'shift-a',
    orgId: 'org-1',
    siteId: 'site-1',
    role: null,
    expiresAt: '2026-12-20T22:00:00.000Z',
  },
  activeSite: {
    id: 'site-1',
    orgId: 'org-1',
    name: 'Apex Plant B',
    lat: 12.9716,
    lng: 77.5946,
    geofenceRadiusM: 500,
    emergencyNumber: '112',
    qrSecretVersion: 1,
    createdAt: '2026-12-20T00:00:00.000Z',
  },
};

describe('WorkerIntakePage', () => {
  it('rejects empty or static QR tokens while keeping offline emergency dial bar usable', async () => {
    const user = userEvent.setup();
    const api = {
      verifyShiftQr: vi.fn(),
    } as unknown as EnterpriseApiClient;

    render(<WorkerIntakePage api={api} onSubmitIncident={vi.fn()} />);

    expect(screen.getByRole('link', { name: /call emergency services 112/i })).toHaveAttribute(
      'href',
      'tel:112'
    );
    expect(screen.queryByRole('button', { name: /get help now/i })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/signed shift qr token/i), 'static-plant-b');
    await user.type(screen.getByLabelText(/4-digit shift pin/i), '4829');
    await user.click(screen.getByRole('button', { name: /unlock incident intake/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/static or empty qr rejected/i);
    expect(api.verifyShiftQr).not.toHaveBeenCalled();
  });

  it('unlocks EmergencyForm after valid signed Shift QR + 4-digit PIN verification', async () => {
    const user = userEvent.setup();
    const api = {
      verifyShiftQr: vi.fn().mockResolvedValue(shiftSession),
    } as unknown as EnterpriseApiClient;

    const validToken = 'eyJvcmdJZCI6Im9yZy0xIn0.validSig12345678';
    render(
      <WorkerIntakePage
        api={api}
        initialQrToken={validToken}
        onSubmitIncident={vi.fn()}
      />
    );

    await user.type(screen.getByLabelText(/4-digit shift pin/i), '4829');
    await user.click(screen.getByRole('button', { name: /unlock incident intake/i }));

    expect(api.verifyShiftQr).toHaveBeenCalledWith({
      token: validToken,
      pin: '4829',
      lat: undefined,
      lng: undefined,
    });
    expect(await screen.findByText(/verified byod session/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /get help now/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /call emergency services 911/i })).toHaveAttribute(
      'href',
      'tel:911'
    );
  });
});
