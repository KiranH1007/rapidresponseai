# Architecture Overview — Rapid Response AI

> **Related Documents:** [Docs Hub](./README.md) · [Product Spec](./PRODUCT.md) · [Security Architecture](./SECURITY_ARCHITECTURE.md) · [Roadmap](./ROADMAP.md) · [ADRs](./ADRs/README.md) · [Engineering Governance](../AGENTS.md)

---

## 1. Architectural Principles

1. **Safety-First Determinism:** Life-threatening emergencies trigger deterministic emergency-services escalation (`112`/`911`/`999`/`000`/`108`) in code — never relying solely on probabilistic LLM output ([ADR-002](./ADRs/002-deterministic-safety-escalation.md)).
2. **Zero-Public-Abuse Access:** No static unauthenticated QR codes. Every request is gated by enterprise sessions, rotating Shift QR + 4-digit PIN + GPS geofence, allowlisted Phone OTP, or optional shared bay kiosk tokens — with an offline `tel:` life-safety escape hatch always accessible.
3. **Strict Latency & Graceful Degradation:** Triage targets `< 5s` P95 (`8s` AI, `5s` geospatial, `8s` chat hard caps). Enrichment failures never block primary safety guidance.
4. **Structured Contracts & Tenant Isolation:** Every API boundary enforces runtime Zod validation, `org_id` + `site_id` tenant scoping, and RBAC checks before calling AI providers or querying data.
5. **Model-Agnostic Port/Adapter Boundary:** Provider SDKs and delivery channels (AI, OTP, email, SSO, webhooks, persistence) sit behind typed interfaces with zero-paid-key dev/console drivers for CI.

---

## 2. Three-Layer Access Model

| Layer | Who | Access Mechanism | Abuse / Privacy Control |
|---|---|---|---|
| **A. Enterprise Console** | `org_admin`, `ehs_officer`, `shift_supervisor`, `viewer` | Email/Password (`scrypt`), Magic Link, or pluggable OIDC/SAML with HTTP-only `Secure`, `SameSite=Lax` SHA-256 sessions | Strict `org_id` + `site_id` scoping, RBAC guards, `/api/auth` IP rate limit (`20 req/min/IP`), append-only audit log |
| **B. Frontline Worker Intake** | Workers & contractors (BYOD phone — `$0` hardware) | **Primary:** Signed Rotating Shift QR + 4-digit PIN + Haversine GPS geofence **and/or** Pre-Approved Phone OTP (30-day session). **Optional:** 1–2 shared bay tablets for no-phone zones only | HMAC-SHA256 rotating token (`qr_secret_version`), instant allowlist/kiosk revocation; outsiders receive `401`/`403` before touching the LLM |
| **C. Life-Safety Escape Hatch** | Anyone in immediate danger | Offline native `tel:112` / `tel:911` / `tel:999` / `tel:000` banner ([`LifeSafetyBanner.tsx`](../frontend/src/components/LifeSafetyBanner.tsx)) | Works even when sessions expire or the backend is unreachable |

---

## 3. Multi-Tenant System Architecture

```mermaid
flowchart TB
    Auth["Enterprise Auth (/api/auth)\nLogin, Signup, Magic Link, OTP, Shift QR, Kiosk, SSO"] --> Admin["Admin Console & Setup Wizard\n(Orgs, Sites, Users, Allowlist, Kiosks, SOPs, Webhooks)"]
    Worker["BYOD Worker Phone / Shared Bay Tablet\n(LifeSafetyBanner always active)"] --> Intake["Field Intake & Triage\n(/api/analyze, /api/chat)"]
    EHS["EHS Control Room\n(Persistent Queue, Dispatch, Export)"] --> API
    Admin --> API["Hardened Express API (backend/src/app.ts)\nHelmet CSP, CORS, Rate Limits, Pino Redact, Zod, RBAC"]
    Intake --> API
    API --> Safety["Deterministic Safety Engine\n(EN + Hindi/Devanagari + Hinglish Lexicons)"]
    API --> AI["Failover AI Adapter\n(Gemini + OpenAI-Compatible + Circuit Breaker)"]
    API --> DB[("PostgreSQL + Drizzle ORM\n(12 Tenant-Isolated Tables; In-Memory Dev Fallback)")]
    API --> Hook["Outbound Webhooks\n(HMAC-SHA256, AES-256-GCM URLs, SSRF Guard)"]
```

---

## 4. Core Data Model (`backend/src/db/`)

Schema defined in [`backend/src/db/schema.ts`](../backend/src/db/schema.ts) and [`0000_enterprise_init.sql`](../backend/src/db/migrations/0000_enterprise_init.sql). All tenant rows are isolated by `org_id` (and `site_id` where site-scoped):

- **`organizations`**: `id`, `name`, `industry`, `plan_tier`, `retention_days`, `created_at`
- **`sites`**: `id`, `org_id`, `name`, `lat`, `lng`, `geofence_radius_m`, `emergency_number`, `shift_pin_hash`, `qr_secret_version`
- **`users`** & **`memberships`**: `scrypt` `password_hash`, `status`, org/site role (`org_admin`, `ehs_officer`, `shift_supervisor`, `viewer`)
- **`sessions`** & **`otp_challenges`**: SHA-256 hashed opaque session tokens, 30-day worker OTP / 8h Shift QR / 12h console TTLs, bounded OTP attempt counters
- **`worker_allowlist`**: pre-approved BYOD phone hashes (`phone_hash` + `phone_masked`), `contractor_org`, instant `revoked_at`
- **`kiosk_devices`**: optional shared bay tablets, hashed `device_token_hash`, `revoked_at`, `last_seen_at`
- **`sops`**: tenant/site SOP records by `hazard_category`, `code`, `title`, `directive`, `version`, approval metadata
- **`incidents`**: persistent queue with `reporter_type` (`user`|`kiosk`|`shift_qr`|`otp_worker`), `severity`, `hazard_category`, `confidence`, `status` (`open`|`dispatched`|`resolved`), `latency_ms`, `cost_usd`
- **`webhook_endpoints`**: `channel` (`slack`|`teams`|`webhook`), `AES-256-GCM` encrypted target URL, hashed signing secret
- **`audit_logs`**: append-only operational trail with `ip_hash` and zero raw audio, image, or phone PII

---

## 5. Active API Surface & Module Layout

| Route Group | Key Modules | Responsibility |
|---|---|---|
| `GET /api/health` | `backend/src/app.ts` | Liveness/readiness probe with dynamic `package.json` version |
| `POST /api/analyze`, `POST /api/chat` | `app.ts`, `triageRules.ts`, `aiService.ts` | Multimodal triage (`8s` AI / `5s` geo / `8s` chat), deterministic escalation, failover |
| `/api/auth` | `routes/auth.ts`, `auth/*` | Signup, login, logout, `/me`, magic link, phone OTP, Shift QR+PIN+geofence, kiosk activation, SSO hooks (`20 req/min/IP` limit) |
| `/api/orgs`, `/api/sites`, `/api/users` | `routes/{orgs,sites,users}.ts` | Org/audit-log read, site CRUD + Shift QR mint/rotate, member invite & role/status management |
| `/api/allowlist`, `/api/kiosks`, `/api/incidents` | `routes/{allowlist,kiosks,incidents}.ts` | BYOD phone roster + instant revoke, shared kiosk lifecycle, persistent incident lifecycle (`open` -> `dispatched` -> `resolved`) |
| `/api/sops`, `/api/webhooks` | `routes/{sops,webhooks}.ts`, `services/{sop,webhook}Service.ts` | Tenant SOP CRUD + bounded JSON/Markdown import; HMAC-signed webhooks + SSRF defense + test event |
| Bootstrap | `backend/src/enterpriseBootstrap.ts`, `server.ts` | Wires Postgres/Drizzle (when `DATABASE_URL` is set) or in-memory dev store, secrets, ports, and all 9 routers |

### Workspace & Container Status
- **`backend/`**: Strict TypeScript (`backend/src/` -> `backend/dist/`)
- **Persistence & Migrations:** [`backend/src/db/migrate.ts`](../backend/src/db/migrate.ts) applies `0000_enterprise_init.sql` and `0001_webhook_secret_encrypted.sql` idempotently. Drizzle stores back all enterprise routes — including SOPs (`drizzleSopStore.ts`) and encrypted webhooks (`drizzleWebhookStore.ts`) — whenever `DATABASE_URL` is configured.
- **Triage Hardening:** Setting `REQUIRE_TRIAGE_AUTH=true` (default in `docker-compose.yml` and `.env.example`) requires a valid session on `POST /api/analyze` and `POST /api/chat`. Authenticated triage calls resolve tenant SOPs and fire non-blocking outbound webhooks.
- **Frontend (`frontend/`):** React 19 + Vite + Tailwind CSS (`frontend/src/` -> `dist/`). Enterprise screens live in `frontend/src/pages/` and are accessible from the **Enterprise** toggle in [`Header.tsx`](../frontend/src/components/Header.tsx) / [`App.tsx`](../frontend/src/App.tsx).
- **Container & CI**: Multi-stage Node 20 Alpine `Dockerfile` (`tini`, non-root `USER node`, `HEALTHCHECK`), local `docker-compose.yml` (`postgres:16-alpine` + hardened read-only `app`), and `.github/workflows/ci.yml` (`typecheck`, `test:coverage`, `build`, SQL migration check, Docker non-root smoke test).
- **`infra/k8s/`**: Empty placeholders — **deferred** until multi-region SLA or enterprise VPC requirements trigger activation ([ADR-003](./ADRs/003-deferred-kubernetes-deployment.md)).
