// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SetupWizardPage } from '../../frontend/src/pages/SetupWizardPage';
import type { EnterpriseApiClient } from '../../frontend/src/services/enterpriseApi';
import type { OrganizationRecord, SiteRecord } from '../../frontend/src/types/enterprise';

const mockOrg: OrganizationRecord = {
  id: 'org-100',
  name: 'Apex Manufacturing',
  industry: 'Manufacturing',
  planTier: 'site',
  retentionDays: 90,
  createdAt: '2026-12-20T00:00:00.000Z',
};

const mockSite: SiteRecord = {
  id: 'site-200',
  orgId: 'org-100',
  name: 'Apex Plant B',
  lat: 12.9716,
  lng: 77.5946,
  geofenceRadiusM: 500,
  emergencyNumber: '112',
  qrSecretVersion: 1,
  createdAt: '2026-12-20T00:00:00.000Z',
};

describe('SetupWizardPage', () => {
  it('validates 4-digit Shift PIN and creates org + site across steps', async () => {
    const user = userEvent.setup();
    const api = {
      createOrganization: vi.fn().mockResolvedValue(mockOrg),
      createSite: vi.fn().mockResolvedValue(mockSite),
    } as unknown as EnterpriseApiClient;
    const onComplete = vi.fn();

    render(<SetupWizardPage api={api} onComplete={onComplete} />);

    // Step 1
    await user.type(screen.getByLabelText(/organization name/i), 'Apex Manufacturing');
    await user.click(screen.getByRole('button', { name: /continue/i }));

    // Step 2: Reject invalid 2-digit PIN first
    await user.type(screen.getByLabelText(/primary site \/ plant name/i), 'Apex Plant B');
    await user.type(screen.getByLabelText(/4-digit shift pin/i), '12');
    await user.click(screen.getByRole('button', { name: /continue/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/exactly 4 digits/i);

    await user.clear(screen.getByLabelText(/4-digit shift pin/i));
    await user.type(screen.getByLabelText(/4-digit shift pin/i), '4829');
    await user.click(screen.getByRole('button', { name: /continue/i }));

    // Step 3: Confirm & submit
    expect(screen.getByText(/apex manufacturing/i)).toBeInTheDocument();
    expect(screen.getByText(/apex plant b/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /create organization & site/i }));

    expect(api.createOrganization).toHaveBeenCalledWith({
      name: 'Apex Manufacturing',
      industry: 'Manufacturing',
      planTier: 'site',
      retentionDays: 90,
    });
    expect(api.createSite).toHaveBeenCalledWith({
      orgId: 'org-100',
      name: 'Apex Plant B',
      lat: 12.9716,
      lng: 77.5946,
      geofenceRadiusM: 500,
      emergencyNumber: '112',
      shiftPin: '4829',
    });
    expect(onComplete).toHaveBeenCalledWith({ organization: mockOrg, site: mockSite });
  });
});
