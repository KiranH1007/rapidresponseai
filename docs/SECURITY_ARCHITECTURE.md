# Security Architecture — Rapid Response AI

**Status:** Active Enterprise Baseline  
**Scope:** Multi-tenant backend API, frontline BYOD intake, admin console, outbound webhooks, AI triage adapters, and production container runtime.  
**Related Specs:** [AGENTS.md](../AGENTS.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [SECURITY.md](../SECURITY.md)

---

## 1. 3-Layer Zero-Public-Abuse Access Model

Static, unauthenticated public QR codes are **prohibited**. Outsiders holding a forwarded photo or WhatsApp link must never spam emergency queues, trigger false dispatches, drain LLM budgets, or expose internal site SOPs.

| Layer | Users | Access Mechanism | Abuse & Safety Controls |
|---|---|---|---|
| **A. Enterprise Console** | `org_admin`, `ehs_officer`, `shift_supervisor`, `viewer` | Email/Password + optional OTP/Magic Link, or pluggable enterprise `SSO` (`OIDC`/`SAML`). HTTP-only `Secure`, `SameSite=Lax` cookie session. | Strict `org_id` + `site_id` tenant scoping, RBAC guard before handler logic, audit log on every mutation/read. |
| **B. Frontline Worker Intake** | Plant workers & contractors (**BYOD — `$0` hardware**) | **Primary:** Signed Rotating Shift QR (`HMAC-SHA256`, `qr_secret_version`, expiry, nonce) + 4-digit Shift PIN + Haversine GPS geofence **and/or** Pre-Approved Phone OTP (`worker_allowlist`, 30-day session). **Optional (no-phone hazardous zones only):** 1–2 *shared* wall-mounted bay tablets (`kiosk_devices`). | Invalid, expired, rotated, wrong-PIN, out-of-geofence, or revoked credentials return `401`/`403` **before** calling any AI provider. Per-device/IP rate limiting (`RATE_LIMIT_MAX`). |
| **C. Life-Safety Escape Hatch** | Anyone in immediate danger | Offline-capable `tel:112` / `tel:911` / `tel:999` / `tel:000` quick-dial banner rendered on auth and intake screens. | Always works even when a session expires, credentials fail, or the server/network is unreachable. **Life safety overrides auth lockout.** |

---

## 2. Tenant Isolation & RBAC Matrix

Every enterprise table carries `org_id` (and `site_id` where site-scoped). Authorization middleware derives tenant scope strictly from the server-verified `AuthenticatedActor` session—**never** from client-supplied `orgId`, `siteId`, or `role` fields. Cross-tenant lookups return `403`/`404` without leaking record existence.

| Capability | `org_admin` | `ehs_officer` | `shift_supervisor` | `viewer` | Frontline (`shift_qr` / `otp_worker` / `kiosk`) |
|---|---|---|---|---|---|
| Manage org settings & retention | ✅ | ❌ | ❌ | ❌ | ❌ |
| Manage sites, Shift PIN & QR secret rotation | ✅ | ✅ (assigned site) | ❌ | ❌ | ❌ |
| Manage users & role memberships | ✅ | ❌ | ❌ | ❌ | ❌ |
| Manage `worker_allowlist` & instant revoke | ✅ | ✅ (assigned site) | View / revoke site | ❌ | ❌ |
| Provision / revoke shared bay `kiosk_devices` | ✅ | ✅ (assigned site) | ❌ | ❌ | ❌ |
| Create / upload / update tenant SOPs | ✅ | ✅ | Read-only | Read-only | Read-only (via triage grounding) |
| Manage outbound webhooks & `/test` trigger | ✅ | ✅ | ❌ | ❌ | ❌ |
| Submit emergency / near-miss intake | ✅ | ✅ | ✅ | ❌ | ✅ (scoped site only) |
| View & export incidents / dispatch queue | ✅ | ✅ | ✅ (assigned site) | Read-only | ❌ |
| Transition incident status (`open` → `dispatched` → `resolved`) | ✅ | ✅ | ✅ (assigned site) | ❌ | ❌ |

---

## 3. Credential Hashing & Session Security

- **Password & Shift PIN Hashing:** Passwords and 4-digit Shift PINs are hashed using Node's built-in `node:crypto` `scrypt` with a unique per-record random salt. Verification uses constant-time `crypto.timingSafeEqual` to prevent timing side channels.
- **Session Cookies:** Opaque random session tokens are stored **hashed (`SHA-256`)** server-side in PostgreSQL (`sessions`), never in plaintext. Browser cookies are set `HttpOnly`, `SameSite=Lax`, and `Secure` whenever served over HTTPS / production (`COOKIE_SECURE=true`; overridden to `false` only for localhost HTTP Compose development).
- **Rotation & Instant Revocation:**
  - Incrementing `sites.qr_secret_version` immediately invalidates every previously printed or forwarded Shift QR token for that site.
  - Revoking a contractor phone in `worker_allowlist` (`revoked_at`) or a shared tablet in `kiosk_devices` (`revoked_at`) immediately blocks subsequent requests and invalidates active sessions.
  - Signing out deletes the hashed session record immediately.
- **Secrets Management:** API keys and cryptographic secrets (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `DATABASE_URL`, `SESSION_SECRET`, `SHIFT_QR_SECRET`, `WEBHOOK_ENCRYPTION_KEY`) are read server-side from environment variables / Cloud Secret Manager only. Zero secrets are exposed to Vite (`dist/`), committed to Git, or baked into Docker layers.

---

## 4. Pino PII Redaction & Append-Only Audit Logs

- **Structured Logging Redaction:** Pino is configured with `censor: '[REDACTED]'` across sensitive HTTP headers and body/nested fields, including:
  - `req.headers.authorization`, `req.headers.cookie`
  - `req.body.image`, `req.body.description`, `req.body.audio`, `req.body.location`
  - `*.image`, `*.description`, `*.inlineData`, `*.audio`, `*.location`, `*.password`, `*.pin`, `*.otp`, `*.phone`, `*.token`
- **Health Check Noise Suppression:** `/api/health` is excluded from request access logs.
- **Append-Only Audit Trail (`audit_logs`):** Records security-relevant actions with `org_id`, `actor_id`, `actor_kind`, `action`, `resource_type`, `resource_id`, `ip_hash`, and `created_at`. Audit logs store **zero** raw audio, images, free-text incident descriptions, or raw phone numbers (masked phone or salted hash only).
- **Sanitized Error Responses:** `globalErrorHandler` returns generic error messages plus `correlationId` (`x-request-id`), never exposing stack traces, internal file paths, or upstream SDK errors.

---

## 5. Outbound Webhook Security & SSRF Protections

- **Payload Signing:** Every delivery is signed with **HMAC-SHA256** and includes:
  - `X-RapidResponse-Timestamp: <unix_ts>`
  - `X-RapidResponse-Signature-256: t=<unix_ts>,v1=<hex_hmac>`
- **Encryption at Rest:** Target webhook URLs are encrypted with **`AES-256-GCM`** using `WEBHOOK_ENCRYPTION_KEY`. Signing secrets are hashed at rest. API projections return only a redacted `targetHost`—never the full URL or signing secret.
- **SSRF Blocklist & DNS Rebinding Guard:** Outbound deliveries enforce `https:`, `redirect: 'manual'`, and reject loopback, link-local, RFC 1918 private ranges, cloud metadata endpoints, and IPv6 loopback (`localhost`, `127.*`, `10.*`, `172.16-31.*`, `192.168.*`, `169.254.*`, `::1`). Before real HTTP deliveries, `assertHostnameResolvesPublic` resolves DNS and blocks any hostname resolving to disallowed private/metadata IPs. Only explicit local test setups may override this via `WEBHOOK_ALLOW_PRIVATE_URLS=true` (must stay `false` in production).
- **Triage & Auth Abuse Controls:** `REQUIRE_TRIAGE_AUTH=true` gates `/api/analyze` and `/api/chat` behind session authentication to stop unauthenticated LLM budget drain. `POST /api/incidents` re-runs deterministic safety escalation server-side and strips client-supplied `costUsd`/`sopCode` for worker sessions. Shift QR PIN verification enforces a per-site lockout (`10` wrong PINs → `5m` cooldown + audit log), optional `SOFT_GEOFENCE=true` flags indoor/missing-GPS scans without blocking emergencies, and SSO callbacks consume single-use CSRF `state` tokens.
- **Bounded Delivery:** Enforces `WEBHOOK_TIMEOUT_MS` (default `5000 ms`) via `AbortController`, with exponential backoff retry up to 3 attempts on `5xx`/network failures and **no retry** on `4xx` responses.

---

## 6. AI Timeout/Failover Bounds & Deterministic Safety Escalation

- **Strict Timeout Budgets:**
  - `AI_ANALYZE_TIMEOUT_MS`: `8000 ms` default (end-to-end triage target `< 5,000 ms` P95).
  - `AI_GROUNDING_TIMEOUT_MS`: `5000 ms` default (non-fatal; primary guidance returns even if Maps grounding fails).
  - `AI_CHAT_TIMEOUT_MS`: `8000 ms` default (follow-up chat target `< 2,000 ms` first response).
- **Multi-Provider Failover:** Primary `AIProvider` (`gemini`) can wrap an optional secondary provider (e.g., `OPENAI_API_KEY` adapter) behind a circuit breaker so upstream outages fail over cleanly or drop into deterministic guidance.
- **Structured Validation:** Provider JSON output must pass both the model `responseSchema` and strict server-side Zod parsing (`aiAnalysisResponseSchema`). Malformed output never crashes the server or renders raw unparsed text as triage.
- **Deterministic Escalation:** High-risk English, Hindi (Devanagari), and transliterated Hinglish triggers deterministically force `Critical` escalation and resolve the local emergency number (`112`, `911`, `999`, `000`) from coordinates—never relying solely on probabilistic LLM wording. Guidance is strictly informational first-response guidance (no medical diagnosis, medication dosages, or fabricated hospital details).

---

## 7. Data Retention (DPDP Act / GDPR) & Deployment Posture

- **Retention & Minimization:** `organizations.retention_days` governs per-tenant incident retention policies so scheduled purge/anonymization jobs can remove expired incident records to satisfy India's **DPDP Act 2023** and **GDPR** storage limitation duties. Raw media/voice blobs are not persisted in `audit_logs`.
- **Cloud Run Container Posture:**
  - Multi-stage `node:20-alpine` build with pinned `pnpm@9` (`--frozen-lockfile`).
  - Runtime stage installs `--prod --ignore-scripts`, removes package caches, runs `tini` as PID 1, drops to non-root `USER node`, exposes `8080`, and defines a `HEALTHCHECK` against `/api/health`.
  - Runs cleanly with `--read-only` root filesystem, `tmpfs` `/tmp` (`noexec,nosuid`), `--cap-drop ALL`, and `no-new-privileges:true`.
  - TLS termination and HSTS are enforced at the Cloud Run / Google Front End edge (`trust proxy = 1`).
  - Security headers are applied via `helmet` with CSP restricting `img-src` to `'self' data: blob:`.
- **Kubernetes (`infra/k8s/`) — Deferred:** Per `AGENTS.md`, `infra/k8s/` remains intentionally empty/deferred and is **not** wired into `.github/workflows/ci.yml`. When activated, apply full hardening (`runAsNonRoot: true`, `readOnlyRootFilesystem: true`, `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`, CPU/memory requests & limits, startup/liveness/readiness probes on `/api/health`, HPA, PDB, and External Secrets).
