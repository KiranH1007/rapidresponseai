# Enterprise Architecture & Parallel Build Plan — Rapid Response AI

**Author:** Kiran Hiremath
**Stack:** PostgreSQL + Drizzle ORM · Built-in HTTP-only Session Auth (`Email/Password + Magic Link/OTP`, pluggable SSO/SAML interface) · **Worker's Own Phone / BYOD (`$0` hardware)**: Signed Rotating Shift QR + 4-digit PIN + Geofence **and/or** Pre-Approved Phone OTP *(optional 1–2 shared bay tablets ONLY for no-phone zones)* · App-Only First (marketing site deferred)

---

## 1. Security Fix: Why Open Static QR Is Rejected (Enterprise Access Model)

**Never ship a static, unauthenticated public QR code.** Anyone outside the gate could spam emergencies, spoof critical alerts, drain LLM budget, or expose internal site SOPs.

**Replacement: 3-Layer Zero-Public-Abuse Access Model**

| Layer | Who | How They Access | Abuse / Privacy Control |
|---|---|---|---|
| **A. Enterprise Console** | Org Admin, Site EHS Officer, Shift Supervisor | Authenticated login (`Email + Password/OTP` or enterprise `SSO/OIDC`) with HTTP-only `Secure`, `SameSite=Lax` sessions | Strict `org_id` + `site_id` tenant scoping + RBAC middleware + audit log on every read/write |
| **B. Frontline Worker Intake** | Shop-floor workers & contractors (**on their own phones — `$0` hardware**) | **(1) Primary (BYOD): Signed Rotating Shift QR + 4-digit Shift PIN** *or* **Pre-Approved Phone OTP** (allowlisted roster, 30-day session) · **(2) Optional only for "no-phone" hazardous zones:** 1–2 *shared* wall-mounted bay tablets per plant *(never 1 per worker)* | HMAC-SHA256 rotating token + PIN + GPS geofence + allowlisted phone revoke + per-device rate limit. Forwarded WhatsApp links or outsiders get `401` **before** touching the LLM |
| **C. Life-Safety Escape Hatch** | Anyone in immediate danger | Offline `tel:112` / `tel:911` / `tel:999` / `tel:000` banner | Always works even if session expires or server is down (safety > auth lockout) |

---

## 2. Multi-Tenant Enterprise Architecture

```mermaid
flowchart TB
    Auth["App Entry: Login / Signup / OTP (/login, /signup)"] --> Admin["Org Admin Console\n(Companies, Sites, Users, Roles, Allowlist, Kiosks, Shift Tokens)"]
    Kiosk["Worker Phone (Shift QR+PIN / OTP) or Shared Bay Tablet"] --> Worker["Hardened Field Intake (/intake)\n(Voice / Photo / Hazard Card)"]
    Admin --> API["Hardened Express API\n(Helmet, CORS, Pino Redact, Tenant+RBAC Guards)"]
    Worker --> API
    EHS["EHS Control Room (/console)\n(Real-Time Queue, Dispatch, Export)"] --> API
    API --> Safety["Deterministic Safety Engine\n(EN + HI/Hinglish Rules + Eval Gate)"]
    API --> AI["Multi-Provider AI Adapter\n(Primary + Failover, 8s/5s Caps)"]
    API --> DB[("PostgreSQL + Drizzle ORM\norgs, sites, users, allowlist,\nkiosks, sops, incidents, audit_logs")]
    API --> Hook["Signed Outbound Webhooks\n(Teams / Slack / Email / WhatsApp)"]
```

### Core Data Model (Tenant-Isolated via `org_id`)
- **`organizations`**: `id`, `name`, `industry`, `plan_tier` (`trial`|`site`|`enterprise`), `retention_days`, `created_at`
- **`sites`**: `id`, `org_id`, `name`, `lat`, `lng`, `geofence_radius_m`, `emergency_number`, `shift_pin_hash`, `qr_secret_version`
- **`users`**: `id`, `email`, `phone`, `password_hash` *(Argon2id/scrypt)*, `mfa_enabled`, `status`
- **`memberships`**: `user_id`, `org_id`, `site_id` *(nullable = all sites)*, `role` (`org_admin`|`ehs_officer`|`shift_supervisor`|`viewer`)
- **`kiosk_devices`**: `id`, `org_id`, `site_id`, `label`, `device_token_hash`, `revoked_at`, `last_seen_at`
- **`worker_allowlist`**: `id`, `org_id`, `site_id`, `phone_hash`, `display_name`, `contractor_org`, `active`, `revoked_at`, `created_at` *(pre-approved BYOD phone OTP roster; instant revoke on contractor exit)*
- **`sops`**: `id`, `org_id`, `site_id`, `hazard_category`, `code`, `title`, `directive`, `version`, `approved_by`, `approved_at`
- **`incidents`**: `id`, `org_id`, `site_id`, `reporter_type` (`user`|`kiosk`|`shift_qr`|`otp_worker`), `report_mode`, `severity`, `hazard_category`, `confidence`, `sop_id`, `summary`, `actions_json`, `do_not_do_json`, `status` (`open`|`dispatched`|`resolved`), `latency_ms`, `cost_usd`, `created_at`
- **`webhook_endpoints`**: `id`, `org_id`, `site_id`, `channel` (`slack`|`teams`|`webhook`), `target_url_encrypted`, `signing_secret_hash`, `active`
- **`audit_logs`**: `id`, `org_id`, `actor_id`, `action`, `resource_type`, `resource_id`, `ip_hash`, `created_at` *(append-only, zero raw audio/image PII)*

---

## 3. Parallel `/swarm` Execution Plan (Step 0 Lock + 5 Authors + 1 Verifier)

Per `AGENTS.md` (no direct pushes to `main`; Conventional Commits; PR per branch; tests + docs gate).

**Step 0 (Coordinator commits BEFORE fanning out workers — guarantees zero merge conflicts):**
- Add shared dependencies (`drizzle-orm`, `pg`, `cookie-parser`, dev types) to `package.json` / `pnpm-lock.yaml` once.
- Commit shared API contracts (`backend/src/types/enterprise.ts`) and empty route-mount hooks in `backend/src/app.ts`.
- **Hard rule:** Parallel workers NEVER edit `package.json`, `pnpm-lock.yaml`, `backend/src/app.ts`, `backend/src/types/triage.ts`, or `CHANGELOG.md`. OTP/email/webhook delivery uses pluggable interfaces with mock/console dev drivers so CI needs zero paid API keys.

| # | Worker / Branch | Role | Exact Files Owned (Zero Overlap) | Done Criteria |
|---|---|---|---|---|
| **1** | `feat/safety-multilingual-hardening` | Safety & Eval Engineer | `backend/src/services/triageRules.ts`, `backend/src/middleware/index.ts`, `tests/evals/*`, `tests/server/triageRules.test.ts` | Hindi/Hinglish fallback regexes, `req.body.audio` + `location` Pino redaction, `/api/health` version sync, **50+ golden eval cases** (`100%` critical recall) |
| **2** | `feat/enterprise-db-auth` | Backend & Security Architect | `backend/src/db/*` (Drizzle schema + migrations), `backend/src/auth/*` (sessions + pluggable SSO + dev OTP port), `backend/src/routes/{auth,orgs,sites,users,kiosks,allowlist,incidents}.ts`, `tests/server/auth*.test.ts` | PostgreSQL + Drizzle ORM schema & migrations (incl. `worker_allowlist`), Email/Password (Argon2id/scrypt) + Magic Link/OTP auth, HTTP-only `Secure` `SameSite=Lax` cookies, pluggable SSO/SAML interface, RBAC + `org_id` isolation, Rotating Shift QR+PIN+geofence verifier, persistent incidents |
| **3** | `feat/sop-webhooks-failover` | Platform Integrations Engineer | `backend/src/services/{sopService,webhookService,aiService}.ts`, `backend/src/routes/{sops,webhooks}.ts`, `tests/server/webhooks.test.ts` | Tenant-scoped SOP CRUD + upload, HMAC-signed outbound webhooks (Slack/Teams/generic, bounded timeout + retry + dev driver), secondary AI provider failover port |
| **4** | `feat/enterprise-web-ui` | Frontend Product Engineer | `frontend/src/pages/*`, `frontend/src/components/*`, `frontend/src/services/*`, `tests/components/*` | **App-only first**: Auth Login/Signup/OTP → Company/Site Setup Wizard → Users/Roles/Allowlist/Kiosks/Shift-QR/SOPs Admin Console → BYOD Worker Intake (Shift QR+PIN / Phone OTP) → Persistent EHS Control Room (remove `SEEDED_SHIFT_INCIDENTS`) |
| **5** | `infra/enterprise-ci-security` | DevOps & Release Engineer | `docker-compose.yml`, `.env.example`, `.github/workflows/ci.yml`, `Dockerfile`, `docs/SECURITY_ARCHITECTURE.md` | Local Postgres + app Compose stack, updated env docs, CI migration + typecheck + test + build + non-root container check |
| **6** | `verifier` *(read-only)* | Security & QA Verifier | No edits — reviews merged diff & runs gates | Checks `org_id` isolation, Pino PII redaction, zero secrets, runs `pnpm run typecheck && pnpm test && pnpm run build` before PRs open |

**Merge Sequence:**
1. Merge **Step 0** shared contracts + deps first.
2. Fan out **Workers 1–5** in parallel (`workspace:"share"`).
3. Coordinator wires route mounts in `backend/src/app.ts` and updates `CHANGELOG.md`.
4. **Worker 6 (`verifier`)** audits security + runs full test/build gates before PR creation.

---

## 4. `/swarm` Kickoff Prompt

```text
/swarm Act as System Architect + Staff Engineering Lead. Execute the Enterprise Build Plan for Rapid Response AI with zero direct pushes to main, Conventional Commits, and tests + docs updated per AGENTS.md.

First read:
- AGENTS.md
- docs/strategy/PRD.md
- docs/strategy/ENTERPRISE_ARCHITECTURE.md

Rules:
- Step 0 FIRST (Coordinator): install shared deps (drizzle-orm, pg, cookie-parser, dev types), commit shared API types (backend/src/types/enterprise.ts), and leave empty route-mount hooks in backend/src/app.ts.
- Workers NEVER edit package.json, pnpm-lock.yaml, backend/src/app.ts, backend/src/types/triage.ts, or CHANGELOG.md. Use pluggable dev/console adapters for OTP/email/webhooks so CI needs zero paid keys.
- Frontline Access: NO open static QR and NO per-worker tablets. Primary = Worker BYOD phones via Signed Rotating Shift QR + 4-digit PIN + geofence AND/OR Pre-Approved Phone OTP (worker_allowlist with instant revoke). Optional = 1-2 shared wall tablets for no-phone zones only. Life-safety tel:112/911/999/000 stays accessible offline.
- Spawn 5 parallel author workers (workspace:"share") + 1 read-only verifier:
  1. feat/safety-multilingual-hardening
  2. feat/enterprise-db-auth (incl. worker_allowlist)
  3. feat/sop-webhooks-failover
  4. feat/enterprise-web-ui (app-only first, no marketing site)
  5. infra/enterprise-ci-security
  6. verifier (audits org_id isolation, PII redaction, runs pnpm typecheck, test, build)

Wire routes + CHANGELOG.md after merge and report exact test/build outputs before opening PRs.
```
