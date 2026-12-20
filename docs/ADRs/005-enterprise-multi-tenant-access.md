# ADR-005: Multi-Tenant Enterprise Architecture & Zero-Public-Abuse Access Model

- **Status:** Accepted
- **Date:** 2026-12-20
- **Owners:** Kiran Hiremath & Engineering

## Context
Moving Rapid Response AI from a stateless single-plant demo to a pilot-ready B2B EHS platform introduces three hard risks:
1. An open static QR code allows anyone outside a plant gate to spam fake emergencies, drain LLM budgets, or leak site SOPs.
2. Per-seat SaaS pricing or issuing a tablet per worker blocks frontline/contractor adoption in mid-market industrial plants.
3. CI and local development must run with zero live PostgreSQL or paid third-party OTP/email/webhook credentials.

## Decision
1. **3-Layer Zero-Public-Abuse Access Model:**
   - *Console:* Email/Password (`scrypt`), Magic Link, or pluggable OIDC/SAML with SHA-256 hashed HTTP-only `Secure` `SameSite=Lax` sessions and `org_id` + `site_id` RBAC guards.
   - *Frontline (BYOD primary, `$0` hardware):* Signed Rotating Shift QR (`HMAC-SHA256`, `qr_secret_version`) + 4-digit PIN + Haversine GPS geofence **and/or** pre-approved Phone OTP (`worker_allowlist`, instant revoke, 30-day session). Shared wall-mounted bay kiosks (`kiosk_devices`) are restricted to optional no-phone zones.
   - *Life-Safety Escape Hatch:* Offline native `tel:112 / 911 / 999 / 000` links remain accessible across auth and intake screens even if sessions expire or APIs are unreachable.
2. **PostgreSQL + Drizzle ORM with Repository Port:** All 12 tenant-isolated tables use `org_id` foreign keys and indexes, with an injectable in-memory repository fallback when `DATABASE_URL` is unset so unit/integration tests require zero live DB.
3. **Pluggable Ports & Defensive Integrations:** OTP, email, SSO, AI failover (`GeminiProvider` + `OpenAICompatibleProvider` + circuit breaker), and HMAC-SHA256 outbound webhooks (`AES-256-GCM` URLs, SSRF guard, `redirect: 'manual'`) all expose safe dev/console drivers for CI.
4. **Auth Brute-Force & PII Controls:** Dedicated `authRateLimiter` (`20 req/min/IP`) protects `/api/auth`; Pino redacts `image`, `audio`, `description`, `location`, `password`, `pin`, `otp`, `phone`, and `token`; `audit_logs` are append-only with hashed/masked PII.

## Consequences
- Outsiders and revoked contractors are rejected (`401`/`403`) before invoking any LLM.
- Zero new native crypto dependencies (built-in `node:crypto` `scrypt`, `AES-256-GCM`, `HMAC-SHA256`).
- Follow-up work tracked in [`docs/ROADMAP.md`](../ROADMAP.md): wire Drizzle stores for SOPs/webhooks, invoke `sopLookup`/`webhookDispatcher` inside `POST /api/analyze`, mount `EnterpriseShell` in `frontend/src/App.tsx`, persist SSO `state`, and add DNS-resolution SSRF checks.
