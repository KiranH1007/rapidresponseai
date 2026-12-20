# Delivery Roadmap & Safety Evaluations — Rapid Response AI

> **Related:** [Docs Hub](./README.md) · [Product Spec](./PRODUCT.md) · [Architecture](./ARCHITECTURE.md) · [Security Architecture](./SECURITY_ARCHITECTURE.md) · [ADRs](./ADRs/README.md)

## 1. Phased Execution Plan

| Phase | Focus | Status | Exit Criteria |
|---|---|---|---|
| **Phase 1: Governance & Baseline** | `AGENTS.md`, `.agents/skills/`, CI/Release pipelines, Helmet/CORS/Zod/Pino baseline, modular directory scaffolds | ✅ Complete | Protected PR workflow, CI passing, ADRs `001–003` accepted |
| **Phase 2: Safety Triage & Testing** | Deterministic escalation/fallback (`triageRules.ts`), bounded timeouts (`8s`/`5s`/`8s`), quick-select UX, Vitest suite | ✅ Complete | Vitest/Supertest/RTL tests passing, ADR `004` accepted |
| **Phase 3: Safety Evals & Multilingual** | 58 golden EN/Hindi/Hinglish/adversarial eval cases, Hindi/Devanagari + Hinglish fallback lexicons, confidence + clarifier contract, Pino PII redaction (incl. `audio`/`location`/creds), token/cost telemetry | ✅ Complete | `100%` critical recall, `>= 90%` multilingual match, `134/134` tests passing |
| **Phase 4: Enterprise Multi-Tenant Build** | PostgreSQL + Drizzle ORM schema/migration, `scrypt` + HTTP-only sessions, RBAC, BYOD Shift QR+PIN+geofence & Phone OTP allowlist, SOP CRUD/import, HMAC webhooks + SSRF guard, AI failover, app-only Enterprise UI, Compose + hardened non-root Docker | 🔜 Code Built / Wiring Follow-ups | Wire remaining runtime hooks below & complete pilot shadow run |
| **Phase 5: Pilot & Scale** | 1-plant shadow pilot → 1–3 active paid pilots, live SSO/OIDC IdP, SMS/email provider adapters, `infra/k8s/` activation when enterprise VPC/multi-region SLAs apply | 🗓️ Planned | `< 5s` P95 triage, `0` missed criticals, `>= 2x` near-miss volume |

---

## 2. Immediate Pre-Pilot Follow-Ups

1. **Runtime Persistence & Triage Hooks:** Wire Drizzle-backed `SopStore` and `WebhookStore` when `DATABASE_URL` is configured, and invoke `enterprise.sopLookup` + `enterprise.webhookDispatcher` inside `POST /api/analyze`.
2. **Enterprise UI Contract Polish:** Add `orgName` input on `LoginPage` signup, pass `orgId`/`siteId` to magic-link and OTP flows, and add `POST /api/orgs` (or keep org creation strictly inside signup). `EnterpriseShell` is now reachable via the Header **Enterprise** toggle.
3. **Security Hardening Polish:** Persist and verify SSO `state` across `/start` -> `/callback` (CSRF guard when live IdP is enabled) and add DNS-resolution SSRF checks before webhook `fetch`.
4. **Live Multimodal Telemetry:** Measure real 15s audio + image token COGS against `< $0.01`/triage budget and confirm DPDP/GDPR retention windows prior to storing real worker media.

---

## 3. AI Safety & Release Eval Gate Criteria

Any model swap, prompt change, or escalation-rule update must pass these release gates before merge:

| Evaluation Dimension | Gate Threshold | Verification Method |
|---|---|---|
| **Critical Escalation Recall** | `100%` on critical trauma, cardiac, electrical, chemical, fire, and security cases | Automated Vitest golden evals (`tests/evals/safetyEval.test.ts`) |
| **Multilingual & Code-Mixed Recall** | `>= 90%` severity & escalation match on Hindi/Devanagari & Hinglish cases | Golden multilingual fixture suite (`tests/evals/goldenCases.ts`) |
| **Structured JSON Validity** | `100%` pass against `aiAnalysisResponseSchema` | Zod runtime validation + malformed-response fallback tests |
| **Medical/Legal Boundary** | `0` medication dosage prescriptions or definitive clinical diagnoses | Prompt safety rubric + adversarial red-team fixtures |
| **Hallucination Prevention** | `0` fabricated facility names, addresses, or phone numbers | Verified geospatial extraction + fallback notice |
| **Latency & Cost Budget** | AI `<= 8s` (`< 5s` P95), Maps `<= 5s`, Chat `<= 8s`; `< $0.01/triage` | Timeout race unit tests + server latency/cost telemetry |
| **PII & Auth Hygiene** | `0` raw media/GPS/descriptions/creds in Pino; `org_id` isolation & `/api/auth` rate limits | `tests/server/middleware.test.ts`, `auth.test.ts`, `enterpriseRoutes.test.ts` |
