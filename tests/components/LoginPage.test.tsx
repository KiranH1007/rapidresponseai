// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LoginPage } from '../../frontend/src/pages/LoginPage';
import type { EnterpriseApiClient } from '../../frontend/src/services/enterpriseApi';
import type { AuthSessionResponse } from '../../frontend/src/types/enterprise';

const mockSession: AuthSessionResponse = {
  actor: {
    sessionId: 'sess-1',
    kind: 'user',
    actorId: 'usr-1',
    orgId: 'org-1',
    siteId: null,
    role: 'org_admin',
    email: 'admin@apex.example.com',
    expiresAt: '2026-12-21T00:00:00.000Z',
  },
};

function makeApi(overrides: Partial<EnterpriseApiClient> = {}): EnterpriseApiClient {
  return {
    login: vi.fn().mockResolvedValue(mockSession),
    signup: vi.fn().mockResolvedValue(mockSession),
    requestMagicLink: vi.fn().mockResolvedValue({ sent: true }),
    requestPhoneOtp: vi.fn().mockResolvedValue({ sent: true }),
    verifyPhoneOtp: vi.fn().mockResolvedValue(mockSession),
    ...overrides,
  } as unknown as EnterpriseApiClient;
}

describe('LoginPage', () => {
  it('renders offline emergency bar and submits email/password login', async () => {
    const user = userEvent.setup();
    const api = makeApi();
    const onAuthenticated = vi.fn();

    render(<LoginPage api={api} onAuthenticated={onAuthenticated} />);

    expect(screen.getByRole('link', { name: /call emergency services 112/i })).toHaveAttribute(
      'href',
      'tel:112'
    );

    await user.type(screen.getByLabelText(/work email/i), 'admin@apex.example.com');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass!123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(api.login).toHaveBeenCalledWith('admin@apex.example.com', 'StrongPass!123');
    expect(onAuthenticated).toHaveBeenCalledWith(mockSession);
  });

  it('supports magic link and phone OTP verification modes plus SSO disabled state', async () => {
    const user = userEvent.setup();
    const api = makeApi();
    const onAuthenticated = vi.fn();

    render(<LoginPage api={api} onAuthenticated={onAuthenticated} />);

    expect(
      screen.getByRole('button', { name: /enterprise sso \/ oidc \(not configured\)/i })
    ).toBeDisabled();

    await user.click(screen.getByRole('tab', { name: /magic link/i }));
    await user.type(screen.getByLabelText(/work email/i), 'officer@apex.example.com');
    await user.click(screen.getByRole('button', { name: /send magic link/i }));
    expect(api.requestMagicLink).toHaveBeenCalledWith('officer@apex.example.com');

    await user.click(screen.getByRole('tab', { name: /phone otp/i }));
    await user.type(screen.getByLabelText(/pre-approved mobile number/i), '+919876543210');
    await user.click(screen.getByRole('button', { name: /send phone otp/i }));
    expect(api.requestPhoneOtp).toHaveBeenCalledWith('+919876543210');

    await user.type(screen.getByLabelText(/one-time verification code/i), '482910');
    await user.click(screen.getByRole('button', { name: /verify otp & sign in/i }));
    expect(api.verifyPhoneOtp).toHaveBeenCalledWith('+919876543210', '482910');
    expect(onAuthenticated).toHaveBeenCalledWith(mockSession);
  });
});
