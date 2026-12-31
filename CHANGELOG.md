# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Security & pre-pilot hardening (`feat/security-and-pilot-hardening`):
  - Opt-in `REQUIRE_TRIAGE_AUTH=true` gate on `POST /api/analyze` and `POST /api/chat` (`true` in `docker-compose.yml` & `.env.example`) preventing unauthenticated LLM budget drain, plus tenant SOP lookup and non-blocking webhook dispatch wired inside `POST /api/analyze` (`backend/src/app.ts`)
  - Server-side deterministic safety enforcement and client `costUsd`/`sopCode` stripping for non-console reporters on `POST /api/incidents` (`backend/src/routes/incidents.ts`)
  - Per-site failed Shift PIN lockout (`10` attempts → `5m` cooldown + audit log), optional `SOFT_GEOFENCE=true` flag for indoor/basement GPS dropouts, and single-use SSO CSRF `state` validation (`backend/src/routes/auth.ts`)
  - Drizzle-backed `SopStore` (`backend/src/db/drizzleSopStore.ts`) and `WebhookStore` (`backend/src/db/drizzleWebhookStore.ts` + additive migration `0001_webhook_secret_encrypted.sql`), idempotent SQL migration runner (`backend/src/db/migrate.ts`), and DNS-resolution SSRF defense (`assertHostnameResolvesPublic` in `backend/src/services/webhookService.ts`)
  - Pre-pilot UI polish: `orgName` signup input + `orgId`/`siteId` forwarding (`LoginPage.tsx`, `enterpriseApi.ts`), `"Initial 4-Digit Shift PIN (rotate anytime)"` label (`SetupWizardPage.tsx`), and automatic `?shiftToken=` URL query fill (`WorkerIntakePage.tsx`)
  - New regression suite `tests/server/securityHardening.test.ts` covering auth gating, SOP/webhook dispatch, PIN lockout, soft geofence, SSO state replay, incident severity/cost enforcement, and DNS SSRF blocking
- Enterprise multi-tenant platform suite (`feat/enterprise-platform`):
  - **Safety & Evals (`feat/safety-multilingual-hardening`):** Added Hindi/Devanagari and transliterated Hinglish fallback lexicons across all 7 hazard categories (`backend/src/services/triageRules.ts`), expanded Pino PII redaction to `audio`, `location`, `password`, `pin`, `otp`, `phone`, and `token` (`backend/src/middleware/index.ts`), and grew the Golden EHS eval suite from 15 to 58 cases with `100%` critical recall and `>= 90%` multilingual match (`tests/evals/`)
  - **Enterprise DB, Auth & Routes (`feat/enterprise-db-auth`):** Added PostgreSQL + Drizzle ORM schema and initial migration (`backend/src/db/`), `scrypt` password/PIN hashing, SHA-256 hashed HTTP-only `SameSite=Lax` sessions, pluggable console OTP/email/SSO ports, rotating HMAC-SHA256 Shift QR + 4-digit PIN + Haversine geofence verifier, BYOD phone allowlist with instant revoke, shared bay kiosk tokens, append-only audit logs, and tenant-scoped Express routers (`/api/{auth,orgs,sites,users,kiosks,allowlist,incidents}`)
  - **SOPs, Webhooks & AI Failover (`feat/sop-webhooks-failover`):** Added tenant-scoped SOP CRUD + bounded JSON/Markdown import (`backend/src/services/sopService.ts`, `/api/sops`), HMAC-SHA256 outbound webhooks with `AES-256-GCM` URL encryption, SSRF guards, retry/timeout bounds, and console delivery mode (`backend/src/services/webhookService.ts`, `/api/webhooks`), plus `OpenAICompatibleProvider` and circuit-breaker `FailoverAIProvider` (`backend/src/services/aiService.ts`)
  - **Enterprise App-Only UI (`feat/enterprise-web-ui`):** Added offline `LifeSafetyBanner` (`tel:112 / 911 / 999 / 000`), `LoginPage`, `SetupWizardPage`, tabbed `AdminConsolePage` (users/roles, BYOD allowlist, rotating Shift QR+PIN, shared kiosks, SOPs, webhooks), hardened `WorkerIntakePage`, `EnterpriseShell` (ready to wire into `frontend/src/App.tsx`), and computed real KPIs in `EhsControlRoom.tsx`
  - **Infra, CI & Security Docs (`infra/enterprise-ci-security`):** Added `docker-compose.yml` (`postgres:16-alpine` + hardened app), `.env.example`, non-root `tini` `Dockerfile` with `HEALTHCHECK`, CI SQL migration + Docker non-root smoke checks (`.github/workflows/ci.yml`), and `docs/SECURITY_ARCHITECTURE.md`
  - **Bootstrap & Consolidated Docs:** Added `backend/src/types/enterprise.ts`, `backend/src/enterpriseBootstrap.ts` wired into `backend/src/server.ts`, cookie parsing, dynamic `package.json` version sync in `GET /api/health`, and consolidated product/architecture specs into `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, and `docs/SECURITY_ARCHITECTURE.md`

### Changed
- Upgraded `.github/workflows/release.yml` with an opt-in, cost-optimized Cloud Run deploy job triggered only on `v*.*.*` release tags (`min-instances=0`, `max-instances=3`, `512Mi`, `1 vCPU`, Workload Identity Federation) and documented the release-tag deployment flow in `README.md`
- Simplified UI copy across English and everyday Hindi across the entire app: removed jargon (`Zero-Login Field Kiosk`, `Electrical / Arc`, `BYOD`, `Geofence`, `Shared Bay Kiosks`, `Tenant SOPs`, `Outbound Webhooks`, textbook Hindi), renamed responder tab to `Control Room` (`कंट्रोल रूम`), and simplified the 5 hazard cards (`Gas or Chemical`, `Electric Shock`, `Machine Accident`, `Fire or Smoke`, `Injury or Collapse`)
- Added real-time `EN | हिन्दी` UI language switcher (`frontend/src/i18n/LanguageContext.tsx`, `translations.ts`) defaulting to English and persisting choice in `localStorage`; removed `Hinglish (Mix)` button from the browser UI while keeping backend Hinglish voice/fallback detection intact (`EmergencyForm.tsx`, `Header.tsx`, `ProjectInfo.tsx`, `AnalysisDisplay.tsx`, `LifeSafetyBanner.tsx`, `App.tsx`)
- Replaced stale consumer car-accident copy in `frontend/src/components/ProjectInfo.tsx` with the industrial EHS multilingual guide (matching live UI buttons, Hinglish walkthrough, safety boundary, and `tel:` links) and added a header **Enterprise** toggle in `Header.tsx` / `App.tsx` mounting `EnterpriseShell`
- Fixed multi-turn `/api/chat` history serialization (`backend/src/app.ts`), disabled hidden thinking token overhead (`thinkingBudget: 0`) to keep triage & chat latency bounded (`backend/src/services/aiService.ts`), and surfaced backend chat error messages in `frontend/src/services/geminiService.ts`
- Replaced loud red emergency CTA with a calm GPS-explained handoff bar (`AnalysisDisplay.tsx`), tightened output layout priority (Summary -> Actions -> What NOT to Do -> Handoff), added safe inline formatting and binary-vs-open clarifying question chip handling in `FollowUpChat`, and refined `GeminiProvider` prompts for symptom-specific bystander steps and plain-text chat replies (`backend/src/services/aiService.ts`)
- Upgraded `docs/PRODUCT.md` into an authoritative Technical PM specification focused on a global Industrial/Construction EHS & multilingual triage middleware wedge, confidence/HITL guardrails, and `< $0.01/triage` unit economics
- Refined `README.md`, `docs/PRODUCT.md`, and `docs/ROADMAP.md` to enforce vendor-neutral, model-agnostic product positioning, align Phase 3–4 with the Golden EHS safety eval harness and cost telemetry, and fix the stale `server/triageRules.mjs` reference in `README.md`

### Added
- B2B EHS Voice-First Intake & Control Room Console (`feat/phase3-ehs-voice-console`):
  - Hybrid multilingual voice capture (`en-IN` / `hi-IN` free browser Web Speech + 15s compressed `MediaRecorder` audio clip fallback for Hinglish/unsupported browsers) across `EmergencyForm.tsx`, `geminiService.ts`, `validation.ts`, `aiService.ts`, and `app.ts`
  - `Emergency` vs `Near-Miss / Hazard Log` intake modes (`reportMode`) and 5 icon-coded industrial EHS hazard cards (`Chemical / Gas`, `Electrical / Arc`, `Machinery / Crush`, `Fire / Smoke`, `Fall / Medical`) for Apex Plant B — Bengaluru
  - Grounded Apex Plant B SOP lookup (`resolvePlantSopReference` in `triageRules.ts`) displayed in `AnalysisDisplay.tsx`, `EhsControlRoom.tsx`, and Markdown EHS exports (`incidentReport.ts`)
  - `EhsControlRoom.tsx` responder dashboard with live safety-eval/unit-economics KPI strip, seeded + live shift incident queue, dispatch/resolve status controls, and header workspace switcher (`Header.tsx`, `App.tsx`)
- Phase 3 Slice 2 UI (`frontend/`): Confidence & hazard category badges with low-confidence escalation guidance and 1-click Markdown EHS Incident Report export (`AnalysisDisplay.tsx`, `utils/incidentReport.ts`), 1-tap clarifying question quick-reply chips (`FollowUpChat.tsx`), and 1-tap worksite EHS hazard presets (`EmergencyForm.tsx`)
- Phase 3 Golden EHS & Safety Evaluation Suite (`tests/evals/goldenCases.ts`, `tests/evals/safetyEval.test.ts`) verifying `100%` critical escalation recall, low-confidence escalation guard, malformed/adversarial safety recovery, and `< $0.01/triage` token cost bounds
- Confidence tier (`confidence`), up to 2 `clarifyingQuestions`, `hazardCategory`, and industrial EHS critical escalation rules (`Electrical`, `Chemical_Hazmat`, `Machinery_Crush`) across `backend/src/types/triage.ts`, `backend/src/schemas/validation.ts`, `backend/src/services/triageRules.ts`, `backend/src/services/aiService.ts`, and `frontend/src/types.ts`
- Per-request stage latency (`aiMs`, `groundingMs`, `latencyMs`) and token-cost (`inputTokens`, `outputTokens`, `costUsd`) telemetry in `POST /api/analyze` Pino logs (`backend/src/app.ts`) without exposing internal cost fields to clients
- Production static SPA serving and fallback (`dist/index.html`) in `backend/src/app.ts` with immutable asset caching, JSON `404` guard for unknown `/api/*` routes, and `staticDir` option in `CreateAppOptions`
- Supertest integration tests for static SPA serving, `blob:` image-preview CSP, `/api/*` 404 JSON handling, and same-origin `POST` CORS in `tests/server/api.test.ts`
- Modular frontend workspace under `frontend/` (`index.html`, `src/App.tsx`, `src/main.tsx`, `src/types.ts`, `src/components/`, `src/services/geminiService.ts`)
- Strict TypeScript modular backend under `backend/` (`tsconfig.json`, `src/server.ts`, `src/app.ts`, `src/schemas/validation.ts`, `src/services/triageRules.ts`, `src/services/aiService.ts`, `src/middleware/index.ts`, `src/types/triage.ts`) compiling to `backend/dist/`
- TypeScript server unit and API integration tests (`tests/server/triageRules.test.ts`, `tests/server/api.test.ts`)
- Lean documentation suite: `docs/README.md` (index & standards), `docs/PRODUCT.md` (product spec & SLOs), and `docs/ROADMAP.md` (phases & AI safety evaluation gates)
- `.agents/skills/product-spec-hygiene/` skill and reusable feature/phase RFC template (`references/rfc-template.md`)
- Phase 2 quick-select scenario tags, Demo GPS preset, and inline validation in `EmergencyForm`
- "What NOT to Do" warnings, numbered stabilization steps, fallback banner, and 1-tap `tel:` call & location share triggers in `AnalysisDisplay`
- Deterministic safety fallback engine, critical-severity escalation guard, and bounded timeouts (`8s` AI, `5s` Maps grounding, `8s` chat) in `server/triageRules.mjs`
- Strict Zod AI output validation (`aiAnalysisResponseSchema`) and testable Express factory (`server/app.mjs`)
- Vitest + Supertest + Testing Library unit, API integration, and React component test suite (34 tests)
- CI `typecheck`, `test:coverage`, and `build` gates in `.github/workflows/ci.yml`
- Phase 2 ADR (`docs/ADRs/004-phase2-triage-safety-and-vitest.md`)
- Repository engineering and safety governance contract (`AGENTS.md`)
- Reusable agent skills under `.agents/skills/` (`repo-doc-sync`, `release-manager`, `k8s-deploy-guard`)
- Architecture overview (`docs/ARCHITECTURE.md`) and initial ADRs (`docs/ADRs/001–003`)
- Phase 2 directory scaffolding (`backend/`, `frontend/`, and deferred empty placeholders in `infra/k8s/`)
- Tag-triggered GitHub Release workflow (`.github/workflows/release.yml`)
- Health check endpoint (`GET /api/health`) — FR-600
- Helmet security headers on backend — PRD Section 15.2
- CORS restricted to known origins (no more wildcard) — PRD Section 15.2
- Manual lat/lng coordinate entry as geolocation fallback — FR-105
- Actual drag-and-drop image upload support — FR-106
- Client-side image type validation (JPEG, PNG, WebP only) — FR-101
- Client-side image size validation (50 MB max) — Edge case
- Safe JSON parsing with malformed AI response handling — FR-208
- `.env.example` template for developer onboarding
- `SECURITY.md` vulnerability disclosure process
- `CHANGELOG.md` (this file)

### Changed
- Hardened `Dockerfile` and `.dockerignore` for Cloud Run (`corepack` pinned `pnpm@9`, `NODE_ENV=production`, `PORT=8080`/`EXPOSE 8080`, `--chown=node:node` artifact copies, Node `HEALTHCHECK`, and expanded `.dockerignore` cache exclusions)
- Configured `trust proxy`, Helmet `img-src 'self' data: blob:` CSP, and same-origin `Host`-matched `POST` CORS in `backend/src/app.ts`
- Configured `vite.config.ts` (`root: 'frontend'`, `outDir: '../dist'`), `tailwind.config.js`, `tsconfig.json`, `vitest.config.ts`, `tests/`, and docs for the `frontend/` workspace layout
- Updated `package.json`, `vitest.config.ts`, `Dockerfile` (non-root `USER node` + `backend/dist/server.js`), `.gitignore`, `.dockerignore`, `AGENTS.md`, `README.md`, `backend/README.md`, and `docs/` to use the compiled `backend/` TypeScript runtime
- Synchronized `README.md`, `docs/ARCHITECTURE.md`, `AGENTS.md`, and `.agents/skills/repo-doc-sync/SKILL.md` with the streamlined `docs/` structure and Phase 2 shipped status
- Updated `AGENTS.md` with strict agent Git workflow rule requiring `feat/<slug>` or `fix/<slug>` branches and `gh pr create` (no direct pushes to `main`)
- Updated `README.md`, `CONTRIBUTING.md`, and `.github/workflows/ci.yml` to align with Phase 1 governance and `pnpm` workflows
- Error responses no longer leak raw error objects — FR-605
- Image upload `accept` attribute restricted to `image/jpeg,image/png,image/webp`

### Security
- Installed and configured `helmet` for security headers
- CORS no longer allows wildcard origins
- API error responses sanitized (no stack traces or internal details)

### Removed
- Unused legacy `PromptsModal.tsx` (broken missing `XIcon` import) and duplicate `services/vite-env.d.ts` during `frontend/` migration
- Legacy untyped server modules (`server.mjs`, `server/*.mjs`) and `.mjs` server test files (`tests/server/*.test.mjs`) superseded by `backend/src/`
- Stale v0.1 spec dumps (`docs/PRD.md`, `docs/TDD.md`, `docs/FUTURE_SCOPE.md`) replaced by lean living docs (`docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`)
- `package-lock.json` (standardized on `pnpm-lock.yaml` to prevent conflicting lockfile installs)
- `.cursorrules` (superseded by `AGENTS.md` and `.agents/skills/` for Antigravity)
- `metadata.json` (unused legacy Google AI Studio manifest)

## [1.0.0] — 2026-05-30

### Added
- Initial release
- Multimodal emergency triage (text + image + GPS)
- AI-powered structured analysis (severity, summary, actions, resource type)
- 4-tier severity classification (Critical / Severe / Moderate / Minor)
- Geospatial resource discovery via Google Maps grounding
- Country-specific emergency number via chat
- Speech-to-text input (Web Speech API)
- Conversational follow-up chat with streaming responses
- Copy summary to clipboard
- Color-coded severity badges
- Docker containerization for cloud deployment
- CI pipeline (GitHub Actions)
