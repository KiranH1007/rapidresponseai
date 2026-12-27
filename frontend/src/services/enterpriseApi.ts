/**
 * Typed Enterprise API Client
 *
 * Centralizes authenticated HTTP-only cookie requests, bounded timeouts, and
 * normalized error reporting for auth, onboarding, admin console, BYOD worker
 * intake, and persistent incident management. Zero secrets live in client code.
 */
import type {
  AddAllowlistWorkerInput,
  AuthSessionResponse,
  CreateIncidentRequest,
  CreateOrgInput,
  CreateSiteInput,
  CreateSopInput,
  CreateWebhookInput,
  IncidentRecordDto,
  IncidentStatus,
  InviteUserInput,
  KioskDeviceRecord,
  MemberRole,
  MembershipRecord,
  OrganizationRecord,
  ShiftQrMintResult,
  ShiftQrVerifyInput,
  SiteRecord,
  SopRecord,
  UserRecord,
  WebhookEndpointRecord,
  WebhookTestResult,
  WorkerAllowlistRecord,
} from '../types/enterprise';

const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Typed HTTP error returned by enterprise API calls with status preservation.
 */
export class EnterpriseApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'EnterpriseApiError';
    this.status = status;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  timeoutMs?: number;
}

/**
 * Performs a timeout-bounded JSON request carrying HTTP-only session cookies.
 *
 * Args:
 *     path (string): Relative API path under `/api`.
 *     options (RequestOptions): HTTP method, optional JSON payload, and timeout cap.
 *
 * Returns:
 *     Promise<T>: Parsed JSON response body.
 *
 * Raises:
 *     EnterpriseApiError: On non-2xx responses, network failures, or timeouts.
 */
async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  const controller = new AbortController();
  // Bound every enterprise API call so unreachable servers never stall emergency UX.
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(path, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    if (!response.ok) {
      let message = `Request failed (${response.status})`;
      try {
        const errorBody = (await response.json()) as { error?: string; message?: string };
        message = errorBody.error || errorBody.message || message;
      } catch {
        // Keep generic status message when response body is not JSON.
      }
      throw new EnterpriseApiError(message, response.status);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof EnterpriseApiError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new EnterpriseApiError('Server timed out. Use the emergency call bar if urgent.', 504);
    }
    throw new EnterpriseApiError(
      'Unable to reach server. Offline emergency call numbers remain active above.',
      0
    );
  } finally {
    clearTimeout(timer);
  }
}

export interface UserWithMembership {
  user: UserRecord;
  membership: MembershipRecord;
}

export interface EnterpriseApiClient {
  getSession(): Promise<AuthSessionResponse>;
  login(email: string, password: string): Promise<AuthSessionResponse>;
  signup(input: {
    email: string;
    password: string;
    displayName?: string;
    orgName?: string;
    industry?: string;
  }): Promise<AuthSessionResponse>;
  logout(): Promise<void>;
  requestMagicLink(email: string, orgId?: string): Promise<{ sent: boolean; message?: string }>;
  requestPhoneOtp(phone: string, orgId?: string, siteId?: string): Promise<{ sent: boolean; message?: string }>;
  verifyPhoneOtp(phone: string, code: string, siteId?: string, orgId?: string): Promise<AuthSessionResponse>;
  verifyShiftQr(input: ShiftQrVerifyInput): Promise<AuthSessionResponse>;

  createOrganization(input: CreateOrgInput): Promise<OrganizationRecord>;
  listOrganizations(): Promise<OrganizationRecord[]>;
  createSite(input: CreateSiteInput): Promise<SiteRecord>;
  listSites(orgId: string): Promise<SiteRecord[]>;
  mintShiftQr(siteId: string, shiftLabel: string): Promise<ShiftQrMintResult>;
  rotateShiftQr(siteId: string, shiftLabel: string): Promise<ShiftQrMintResult>;

  listUsers(orgId: string): Promise<UserWithMembership[]>;
  inviteUser(orgId: string, input: InviteUserInput): Promise<UserWithMembership>;
  updateUserRole(orgId: string, membershipId: string, role: MemberRole): Promise<MembershipRecord>;

  listAllowlist(siteId: string): Promise<WorkerAllowlistRecord[]>;
  addAllowlistWorker(input: AddAllowlistWorkerInput): Promise<WorkerAllowlistRecord>;
  revokeAllowlistWorker(id: string): Promise<WorkerAllowlistRecord>;

  listKiosks(siteId: string): Promise<KioskDeviceRecord[]>;
  createKiosk(siteId: string, label: string): Promise<{ kiosk: KioskDeviceRecord; deviceToken?: string }>;
  revokeKiosk(id: string): Promise<KioskDeviceRecord>;

  listSops(siteId?: string | null): Promise<SopRecord[]>;
  createSop(input: CreateSopInput): Promise<SopRecord>;
  uploadSopsBulk(content: string, format: 'json' | 'markdown', siteId?: string | null): Promise<SopRecord[]>;

  listWebhooks(siteId?: string | null): Promise<WebhookEndpointRecord[]>;
  createWebhook(input: CreateWebhookInput): Promise<WebhookEndpointRecord>;
  testWebhook(id: string): Promise<WebhookTestResult>;
  toggleWebhook(id: string, active: boolean): Promise<WebhookEndpointRecord>;

  listIncidents(siteId?: string | null): Promise<IncidentRecordDto[]>;
  createIncident(input: CreateIncidentRequest): Promise<IncidentRecordDto>;
  updateIncidentStatus(id: string, status: IncidentStatus): Promise<IncidentRecordDto>;
}

/**
 * Default browser API client pointing to same-origin `/api/*` endpoints.
 */
export const enterpriseApi: EnterpriseApiClient = {
  getSession: () => apiRequest<AuthSessionResponse>('/api/auth/me'),
  login: (email, password) =>
    apiRequest<AuthSessionResponse>('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    }),
  signup: (input) =>
    apiRequest<AuthSessionResponse>('/api/auth/signup', {
      method: 'POST',
      body: input,
    }),
  logout: () => apiRequest<void>('/api/auth/logout', { method: 'POST' }),
  requestMagicLink: (email, orgId) =>
    apiRequest<{ sent: boolean; message?: string }>('/api/auth/magic-link/request', {
      method: 'POST',
      body: { email, ...(orgId ? { orgId } : {}) },
    }),
  requestPhoneOtp: (phone, orgId, siteId) =>
    apiRequest<{ sent: boolean; message?: string }>('/api/auth/otp/request', {
      method: 'POST',
      body: { phone, orgId, siteId },
    }),
  verifyPhoneOtp: (phone, code, siteId, orgId) =>
    apiRequest<AuthSessionResponse>('/api/auth/otp/verify', {
      method: 'POST',
      body: { phone, code, siteId, ...(orgId ? { orgId } : {}) },
    }),
  verifyShiftQr: (input) =>
    apiRequest<AuthSessionResponse>('/api/auth/shift-qr/verify', {
      method: 'POST',
      body: input,
    }),

  createOrganization: (input) =>
    apiRequest<{ organization: OrganizationRecord }>('/api/orgs', {
      method: 'POST',
      body: input,
    }).then((res) => res.organization),
  listOrganizations: () =>
    apiRequest<{ organizations: OrganizationRecord[] }>('/api/orgs').then(
      (res) => res.organizations
    ),
  createSite: (input) =>
    apiRequest<{ site: SiteRecord }>('/api/sites', { method: 'POST', body: input }).then(
      (res) => res.site
    ),
  listSites: (orgId) =>
    apiRequest<{ sites: SiteRecord[] }>(`/api/sites?orgId=${encodeURIComponent(orgId)}`).then(
      (res) => res.sites
    ),
  mintShiftQr: (siteId, shiftLabel) =>
    apiRequest<ShiftQrMintResult>(`/api/sites/${encodeURIComponent(siteId)}/shift-qr`, {
      method: 'POST',
      body: { shiftLabel },
    }),
  rotateShiftQr: async (siteId, shiftLabel) => {
    await apiRequest<{ site: SiteRecord; revokedSessions: number }>(
      `/api/sites/${encodeURIComponent(siteId)}/shift-qr/rotate`,
      { method: 'POST', body: {} }
    );
    return apiRequest<ShiftQrMintResult>(`/api/sites/${encodeURIComponent(siteId)}/shift-qr`, {
      method: 'POST',
      body: { shiftLabel },
    });
  },

  listUsers: (orgId) =>
    apiRequest<{ members: UserWithMembership[] }>(
      `/api/users?orgId=${encodeURIComponent(orgId)}`
    ).then((res) => res.members),
  inviteUser: (orgId, input) =>
    apiRequest<UserWithMembership>('/api/users/invite', {
      method: 'POST',
      body: { ...input, orgId },
    }),
  updateUserRole: (orgId, userId, role) =>
    apiRequest<{ membership: MembershipRecord }>(
      `/api/users/${encodeURIComponent(userId)}/role`,
      {
        method: 'PATCH',
        body: { orgId, role },
      }
    ).then((res) => res.membership),

  listAllowlist: (siteId) =>
    apiRequest<{ entries: WorkerAllowlistRecord[] }>(
      `/api/allowlist?siteId=${encodeURIComponent(siteId)}`
    ).then((res) => res.entries),
  addAllowlistWorker: (input) =>
    apiRequest<{ entry: WorkerAllowlistRecord }>('/api/allowlist', {
      method: 'POST',
      body: input,
    }).then((res) => res.entry),
  revokeAllowlistWorker: (id) =>
    apiRequest<{ entry: WorkerAllowlistRecord }>(
      `/api/allowlist/${encodeURIComponent(id)}/revoke`,
      { method: 'POST' }
    ).then((res) => res.entry),

  listKiosks: (siteId) =>
    apiRequest<{ kiosks: KioskDeviceRecord[] }>(
      `/api/kiosks?siteId=${encodeURIComponent(siteId)}`
    ).then((res) => res.kiosks),
  createKiosk: (siteId, label) =>
    apiRequest<{ kiosk: KioskDeviceRecord; deviceToken?: string }>('/api/kiosks', {
      method: 'POST',
      body: { siteId, label },
    }),
  revokeKiosk: (id) =>
    apiRequest<{ kiosk: KioskDeviceRecord }>(`/api/kiosks/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    }).then((res) => res.kiosk),

  listSops: (siteId) =>
    apiRequest<{ sops: SopRecord[] }>(
      siteId ? `/api/sops?siteId=${encodeURIComponent(siteId)}` : '/api/sops'
    ).then((res) => res.sops),
  createSop: (input) =>
    apiRequest<{ sop: SopRecord }>('/api/sops', { method: 'POST', body: input }).then(
      (res) => res.sop
    ),
  uploadSopsBulk: (content, format, siteId) =>
    apiRequest<{ sops?: SopRecord[]; imported?: SopRecord[] }>('/api/sops/import', {
      method: 'POST',
      body: { content, format, siteId: siteId ?? null },
    }).then((res) => res.sops ?? res.imported ?? []),

  listWebhooks: (siteId) =>
    apiRequest<{ webhooks: WebhookEndpointRecord[] }>(
      siteId ? `/api/webhooks?siteId=${encodeURIComponent(siteId)}` : '/api/webhooks'
    ).then((res) => res.webhooks),
  createWebhook: (input) =>
    apiRequest<{ webhook: WebhookEndpointRecord }>('/api/webhooks', {
      method: 'POST',
      body: input,
    }).then((res) => res.webhook),
  testWebhook: (id) =>
    apiRequest<{ result: WebhookTestResult }>(
      `/api/webhooks/${encodeURIComponent(id)}/test`,
      { method: 'POST' }
    ).then((res) => res.result),
  toggleWebhook: (id, active) =>
    apiRequest<{ webhook: WebhookEndpointRecord }>(`/api/webhooks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { active },
    }).then((res) => res.webhook),

  listIncidents: (siteId) =>
    apiRequest<{ incidents: IncidentRecordDto[] }>(
      siteId ? `/api/incidents?siteId=${encodeURIComponent(siteId)}` : '/api/incidents'
    ).then((res) => res.incidents),
  createIncident: (input) =>
    apiRequest<{ incident: IncidentRecordDto }>('/api/incidents', {
      method: 'POST',
      body: input,
    }).then((res) => res.incident),
  updateIncidentStatus: (id, status) =>
    apiRequest<{ incident: IncidentRecordDto }>(
      `/api/incidents/${encodeURIComponent(id)}/status`,
      { method: 'PATCH', body: { status } }
    ).then((res) => res.incident),
};
