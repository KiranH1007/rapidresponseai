// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AdminConsolePage } from '../../frontend/src/pages/AdminConsolePage';
import type { EnterpriseApiClient } from '../../frontend/src/services/enterpriseApi';
import type {
  ShiftQrMintResult,
  SiteRecord,
  WebhookEndpointRecord,
  WorkerAllowlistRecord,
} from '../../frontend/src/types/enterprise';

const mockSite: SiteRecord = {
  id: 'site-1',
  orgId: 'org-1',
  name: 'Apex Plant B',
  lat: 12.9716,
  lng: 77.5946,
  geofenceRadiusM: 500,
  emergencyNumber: '112',
  qrSecretVersion: 1,
  createdAt: '2026-12-20T00:00:00.000Z',
};

const initialWorker: WorkerAllowlistRecord = {
  id: 'wl-1',
  orgId: 'org-1',
  siteId: 'site-1',
  phoneMasked: '+91••••3210',
  displayName: 'Ramesh Kumar',
  contractorOrg: 'Metro Maintenance',
  active: true,
  revokedAt: null,
  createdAt: '2026-12-20T00:00:00.000Z',
};

const rotatedQr: ShiftQrMintResult = {
  token: 'eyJvcmdJZCI6Im9yZy0xIn0.abc123signatureXYZ',
  payload: {
    orgId: 'org-1',
    siteId: 'site-1',
    secretVersion: 2,
    shiftLabel: 'Shift A',
    issuedAt: 1700000000,
    expiresAt: 1700028800,
    nonce: 'nonce-2',
  },
  intakeUrl: 'https://app.example.com/intake?qr=eyJvcmdJZCI6Im9yZy0xIn0.abc123signatureXYZ',
  expiresAt: '2026-12-20T18:00:00.000Z',
};

const mockWebhook: WebhookEndpointRecord = {
  id: 'wh-1',
  orgId: 'org-1',
  siteId: 'site-1',
  channel: 'slack',
  targetHost: 'hooks.slack.com',
  active: true,
  createdAt: '2026-12-20T00:00:00.000Z',
};

describe('AdminConsolePage', () => {
  it('supports instant worker allowlist revoke and rotating Shift QR generation', async () => {
    const user = userEvent.setup();
    const api = {
      revokeAllowlistWorker: vi.fn().mockResolvedValue({
        ...initialWorker,
        active: false,
        revokedAt: '2026-12-20T12:00:00.000Z',
      }),
      rotateShiftQr: vi.fn().mockResolvedValue(rotatedQr),
      testWebhook: vi.fn().mockResolvedValue({
        endpointId: 'wh-1',
        channel: 'slack',
        delivered: true,
        statusCode: 200,
        attempts: 1,
        latencyMs: 120,
      }),
    } as unknown as EnterpriseApiClient;

    render(
      <AdminConsolePage
        orgId="org-1"
        orgName="Apex Manufacturing"
        sites={[mockSite]}
        activeSiteId="site-1"
        api={api}
        initialAllowlist={[initialWorker]}
        initialWebhooks={[mockWebhook]}
        skipInitialLoad
      />
    );

    // Worker allowlist instant revoke
    expect(screen.getByText('Ramesh Kumar')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /revoke ramesh kumar/i }));
    expect(api.revokeAllowlistWorker).toHaveBeenCalledWith('wl-1');
    expect(await screen.findByText('Revoked')).toBeInTheDocument();

    // Rotate Shift QR tab
    await user.click(screen.getByRole('tab', { name: /shift qr & pin/i }));
    expect(screen.getByText(/primary \$0 hardware byod access/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /rotate secret & qr/i }));
    expect(api.rotateShiftQr).toHaveBeenCalledWith('site-1', 'Shift A');
    expect(await screen.findByText(/secret v2/i)).toBeInTheDocument();

    // Shared bay kiosks disclaimer
    await user.click(screen.getByRole('tab', { name: /shared bay kiosks/i }));
    expect(
      screen.getByText(/optional: 1–2 shared wall tablets for no-phone zones only/i)
    ).toBeInTheDocument();

    // Webhooks display host-only + secret protection + test trigger
    await user.click(screen.getByRole('tab', { name: /outbound webhooks/i }));
    expect(screen.getByText('hooks.slack.com')).toBeInTheDocument();
    expect(screen.getByText(/secret protected/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /send test/i }));
    expect(api.testWebhook).toHaveBeenCalledWith('wh-1');
    expect(await screen.findByText(/test delivered/i)).toBeInTheDocument();
  });
});
