-- Rapid Response AI — Enterprise Multi-Tenant Init Migration
-- Matches backend/src/db/schema.ts exactly. Safe to re-run (idempotent DDL).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─── Enumerations ────────────────────────────────────────────────────────────

DO $$ BEGIN
    CREATE TYPE plan_tier AS ENUM ('trial', 'site', 'enterprise');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE member_role AS ENUM ('org_admin', 'ehs_officer', 'shift_supervisor', 'viewer');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE user_status AS ENUM ('active', 'invited', 'disabled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE reporter_type AS ENUM ('user', 'kiosk', 'shift_qr', 'otp_worker');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE actor_kind AS ENUM ('user', 'kiosk', 'shift_qr', 'otp_worker', 'system');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE report_mode AS ENUM ('emergency', 'near_miss');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE severity_level AS ENUM ('Critical', 'Severe', 'Moderate', 'Minor');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE hazard_category AS ENUM (
        'Thermal_Fire',
        'Chemical_Hazmat',
        'Electrical',
        'Machinery_Crush',
        'Fall_Trauma',
        'Medical_Cardiac',
        'Security_Threat',
        'General'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE confidence_level AS ENUM ('high', 'medium', 'low');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE incident_status AS ENUM ('open', 'dispatched', 'resolved');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE webhook_channel AS ENUM ('slack', 'teams', 'webhook');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE otp_purpose AS ENUM ('worker_login', 'admin_mfa', 'magic_link');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─── Tenant & Site Tables ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS organizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    industry text NOT NULL DEFAULT 'general',
    plan_tier plan_tier NOT NULL DEFAULT 'trial',
    retention_days integer NOT NULL DEFAULT 90,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_organizations_created_at ON organizations (created_at);

CREATE TABLE IF NOT EXISTS sites (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name text NOT NULL,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    geofence_radius_m integer NOT NULL DEFAULT 500,
    emergency_number text NOT NULL DEFAULT '112',
    shift_pin_hash text NOT NULL,
    qr_secret_version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sites_org_id ON sites (org_id);
CREATE INDEX IF NOT EXISTS idx_sites_created_at ON sites (created_at);

-- ─── Identity & RBAC Tables ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL,
    phone text,
    password_hash text,
    mfa_enabled boolean NOT NULL DEFAULT false,
    status user_status NOT NULL DEFAULT 'active',
    display_name text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users (created_at);

CREATE TABLE IF NOT EXISTS memberships (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    site_id uuid REFERENCES sites(id) ON DELETE CASCADE,
    role member_role NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_memberships_user_org ON memberships (user_id, org_id);
CREATE INDEX IF NOT EXISTS idx_memberships_org_id ON memberships (org_id);
CREATE INDEX IF NOT EXISTS idx_memberships_site_id ON memberships (site_id);

-- ─── Frontline Access Tables ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS kiosk_devices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    label text NOT NULL,
    device_token_hash text NOT NULL,
    revoked_at timestamptz,
    last_seen_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kiosk_devices_token_hash ON kiosk_devices (device_token_hash);
CREATE INDEX IF NOT EXISTS idx_kiosk_devices_org_site ON kiosk_devices (org_id, site_id);

CREATE TABLE IF NOT EXISTS worker_allowlist (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    phone_hash text NOT NULL,
    phone_masked text NOT NULL,
    display_name text NOT NULL,
    contractor_org text,
    active boolean NOT NULL DEFAULT true,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_worker_allowlist_org_site_phone
    ON worker_allowlist (org_id, site_id, phone_hash);
CREATE INDEX IF NOT EXISTS idx_worker_allowlist_org_site ON worker_allowlist (org_id, site_id);
CREATE INDEX IF NOT EXISTS idx_worker_allowlist_created_at ON worker_allowlist (created_at);

-- ─── SOPs, Incidents & Webhooks ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS sops (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    site_id uuid REFERENCES sites(id) ON DELETE CASCADE,
    hazard_category hazard_category NOT NULL,
    code text NOT NULL,
    title text NOT NULL,
    directive text NOT NULL,
    version integer NOT NULL DEFAULT 1,
    approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
    approved_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sops_org_site_hazard ON sops (org_id, site_id, hazard_category);
CREATE INDEX IF NOT EXISTS idx_sops_created_at ON sops (created_at);

CREATE TABLE IF NOT EXISTS incidents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    reporter_type reporter_type NOT NULL,
    reporter_label text,
    report_mode report_mode NOT NULL DEFAULT 'emergency',
    severity severity_level NOT NULL,
    hazard_category hazard_category NOT NULL,
    confidence confidence_level NOT NULL,
    sop_id uuid REFERENCES sops(id) ON DELETE SET NULL,
    sop_code text,
    summary text NOT NULL,
    actions_json jsonb NOT NULL,
    do_not_do_json jsonb NOT NULL,
    status incident_status NOT NULL DEFAULT 'open',
    latency_ms integer,
    cost_usd double precision,
    lat double precision,
    lng double precision,
    is_fallback boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_incidents_org_created ON incidents (org_id, created_at);
CREATE INDEX IF NOT EXISTS idx_incidents_org_site_status ON incidents (org_id, site_id, status);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    site_id uuid REFERENCES sites(id) ON DELETE CASCADE,
    channel webhook_channel NOT NULL,
    target_url_encrypted text NOT NULL,
    target_host text NOT NULL,
    signing_secret_hash text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_org_site ON webhook_endpoints (org_id, site_id);
CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_created_at ON webhook_endpoints (created_at);

-- ─── Append-Only Audit Logs, Sessions & OTP Challenges ───────────────────────

CREATE TABLE IF NOT EXISTS audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    actor_id text NOT NULL,
    actor_kind actor_kind NOT NULL,
    action text NOT NULL,
    resource_type text NOT NULL,
    resource_id text,
    ip_hash text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created ON audit_logs (org_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON audit_logs (resource_type, resource_id);

CREATE TABLE IF NOT EXISTS sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash text NOT NULL,
    actor_kind reporter_type NOT NULL,
    actor_id text NOT NULL,
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    site_id uuid REFERENCES sites(id) ON DELETE CASCADE,
    role member_role,
    email text,
    display_name text,
    contractor_org text,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sessions_token_hash ON sessions (token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_org_actor ON sessions (org_id, actor_kind, actor_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS otp_challenges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    site_id uuid REFERENCES sites(id) ON DELETE CASCADE,
    purpose otp_purpose NOT NULL,
    target_hash text NOT NULL,
    code_hash text NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_lookup ON otp_challenges (org_id, purpose, target_hash);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_expires_at ON otp_challenges (expires_at);
