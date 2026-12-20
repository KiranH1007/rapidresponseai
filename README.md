# Rapid Response AI

**Deterministic, multi-tenant AI emergency triage and EHS incident-response middleware.**

[![CI Pipeline](https://github.com/KiranH1007/rapidresponseai/actions/workflows/ci.yml/badge.svg)](https://github.com/KiranH1007/rapidresponseai/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Release](https://img.shields.io/badge/Version-1.0.0-green.svg)](./CHANGELOG.md)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![AI Architecture](https://img.shields.io/badge/AI-Failover%20Adapter-4285F4)](./backend/src/services/aiService.ts)
[![Conventional Commits](https://img.shields.io/badge/Commits-Conventional-FE5196?logo=conventionalcommits&logoColor=white)](./CONTRIBUTING.md)

> **Safety Notice:** Rapid Response AI provides **informational first-response triage and incident-routing guidance** — it is **not** a regulated medical device, clinical diagnostic tool, medication prescriber, or replacement for statutory emergency dispatch (`112`, `911`, `999`, `000`, `108`). Life-threatening emergencies must always escalate immediately to local emergency services.

---

## Product Overview

Rapid Response AI turns unstructured, high-stress incident inputs — **text, multilingual voice (`en-IN`, `hi-IN`, `Hinglish`), scene photos, and GPS coordinates** — into structured, schema-validated safety guidance, site-SOP citations, and responder dispatch workflows:

- **Zero-Public-Abuse Access Model:** No static open QRs. Enterprise consoles use HTTP-only `scrypt` sessions with `org_id`/`site_id` RBAC; frontline workers use their own phones (BYOD) via **Signed Rotating Shift QR + 4-digit PIN + GPS geofence** or **allowlisted Phone OTP** (instant revoke), with optional shared bay tablets for no-phone zones and an **always-active offline `tel:112 / 911 / 999 / 000` banner**.
- **Deterministic Multilingual Safety Engine:** Pre- and post-model rule engine with English, Hindi/Devanagari, and Hinglish lexicons enforces `100%` critical escalation across fire, chemical/hazmat, electrical, machinery/crush, fall, cardiac, and security threats ([`backend/src/services/triageRules.ts`](./backend/src/services/triageRules.ts)).
- **Bounded Latency & AI Failover:** Hard timeouts (`8s` AI, `5s` geospatial, `8s` chat), circuit-breaker failover (`GeminiProvider` + `OpenAICompatibleProvider`), and deterministic rule-based fallback so outages never stall emergency guidance.
- **Tenant SOPs & Signed Outbound Webhooks:** Tenant-scoped SOP CRUD + bounded JSON/Markdown import, plus HMAC-SHA256 outbound webhooks (`AES-256-GCM` URL encryption, SSRF guards, Slack/Teams/Generic payloads).
- **Eval-Gated & PII-Redacted:** 58-case golden safety evaluation suite (`tests/evals/`), Pino PII redaction (`image`, `audio`, `description`, `location`, `password`, `pin`, `otp`, `phone`, `token`), and append-only audit logs.

---

## System Architecture

```mermaid
flowchart TB
    Browser["React 19 + Vite + Tailwind\n(Auth, Setup, Admin, BYOD Intake, EHS Room)"] --> API["Hardened Express API (backend/src/app.ts)\nHelmet CSP, CORS, Rate Limits, Pino Redact, Zod, RBAC"]
    API --> Safety["Deterministic Safety Engine\n(EN + Hindi/Devanagari + Hinglish Lexicons)"]
    API --> AI["Failover AI Adapter\n(Gemini + OpenAI-Compatible + Circuit Breaker)"]
    API --> DB[("PostgreSQL + Drizzle ORM\n(12 Tenant-Isolated Tables; In-Memory Fallback)")]
    API --> Hook["Outbound Webhooks\n(HMAC-SHA256, AES-256-GCM, SSRF Guard)"]
```

- **Documentation Hub:** [`docs/README.md`](./docs/README.md)
- **Specs:** [`docs/PRODUCT.md`](./docs/PRODUCT.md) · [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) · [`docs/SECURITY_ARCHITECTURE.md`](./docs/SECURITY_ARCHITECTURE.md) · [`docs/ROADMAP.md`](./docs/ROADMAP.md)
- **Decisions (ADRs):** [`docs/ADRs/`](./docs/ADRs/README.md) (`001–005`)

---

## Repository Structure

```text
rapidresponseai/
├── AGENTS.md                 # Authoritative engineering, git, and AI-safety governance
├── .agents/skills/           # Reusable agent skills (repo-doc-sync, product-spec-hygiene, release-manager, k8s-deploy-guard)
├── .github/workflows/        # CI (ci.yml) and tag-based Release (release.yml) pipelines
├── .env.example              # Documented environment variable template (zero real secrets)
├── docker-compose.yml        # Local PostgreSQL 16 Alpine + hardened read-only app stack
├── Dockerfile                # Multi-stage Node 20 Alpine + tini + non-root USER node image
├── docs/
│   ├── README.md             # Documentation index and authoring standards
│   ├── PRODUCT.md            # Product hypothesis, personas, capabilities, AI bounds & SLOs
│   ├── ARCHITECTURE.md       # 3-layer access model, Drizzle schema & API surface
│   ├── SECURITY_ARCHITECTURE.md # RBAC, crypto, sessions, Pino PII, HMAC/SSRF & DPDP posture
│   ├── ROADMAP.md            # Delivery phases (1–5), follow-ups & safety eval gates
│   └── ADRs/                 # Architecture Decision Records (001–005)
├── backend/                  # Express + Drizzle + Auth + Routes + Safety/SOP/Webhook/AI services
├── frontend/                 # React 19 + Vite + Tailwind (triage UI, enterprise pages, API clients)
├── infra/k8s/                # Deferred Kubernetes manifest placeholders (unused in CI)
├── tests/
│   ├── evals/                # 58-case Golden EHS & multilingual safety eval suite
│   ├── server/               # Backend unit, auth, RBAC, SOP, webhook, AI failover & API tests
│   └── components/           # React Testing Library UI & enterprise screen tests
├── CHANGELOG.md              # Keep a Changelog release history
├── CONTRIBUTING.md           # Branching, Conventional Commits, and PR checklist
└── SECURITY.md               # External vulnerability disclosure policy & SLAs
```

---

## Local Quickstart

### Prerequisites
- [Node.js](https://nodejs.org/) **v20+**
- [pnpm](https://pnpm.io/) **v9+** (`corepack enable`)
- Optional: Docker & Docker Compose (for local PostgreSQL 16 or full container stack)
- Optional: `GEMINI_API_KEY` (app falls back cleanly to deterministic triage without a live key)

### 1. Clone & Install
```bash
git clone https://github.com/KiranH1007/rapidresponseai.git
cd rapidresponseai
pnpm install --frozen-lockfile
```

### 2. Configure Environment Variables
```bash
cp .env.example .env
```
Fill in `GEMINI_API_KEY` and change placeholder secrets (`SESSION_SECRET`, `SHIFT_QR_SECRET`, `WEBHOOK_ENCRYPTION_KEY`) for production deployments. Never commit `.env`. When `DATABASE_URL` is unset locally, the backend uses an ephemeral in-memory store with console OTP/email/webhook adapters so zero paid keys are required.

### 3. Run Locally (Development)
```bash
# Starts Vite dev server (http://localhost:5173) and Express backend (http://localhost:3000)
pnpm run dev
```
Open **http://localhost:5173**.

### 4. Test, Typecheck & Build
```bash
pnpm run typecheck      # TypeScript compiler check (frontend + backend)
pnpm run test           # Vitest unit, auth/RBAC, webhook, failover, UI & 58-case safety evals
pnpm run test:coverage  # Vitest run with v8 coverage report
pnpm run build          # Frontend TypeScript check + Vite bundle + backend TypeScript build
```
*(On Windows PowerShell if bare `pnpm` is not on PATH, use `corepack pnpm`.)*

### 5. Run with Docker Compose (App + PostgreSQL 16)
```bash
docker compose up --build
```
Starts `postgres:16-alpine` (localhost-only `127.0.0.1:5432`) and the hardened non-root app (`http://localhost:8080`, health probe at `GET /api/health`).

---

## Engineering & Agent Governance

All contributors and coding agents must follow [`AGENTS.md`](./AGENTS.md):
- **Code Documentation:** Google-style docstrings and *why-focused* inline comments on all modules.
- **Git & Commits:** Feature-branch PR workflow targeting `main` with Conventional Commits (`feat:`, `fix:`, `docs:`, `infra:`, `test:`).
- **Safety-First AI Rules:** `< 5s` triage P95 target, Zod-validated structured outputs, deterministic emergency escalation (`112`/`911`/`999`/`000`/`108`), and zero hallucinated medical/legal claims.
- **Definition of Done:** Every code change must update tests and affected documentation across the repository before completion.

---

## Roadmap

See [`docs/ROADMAP.md`](./docs/ROADMAP.md) for exit criteria and pre-pilot follow-ups:
- **Phase 1 — Governance & Baseline (Complete):** `AGENTS.md`, skills, CI/Release pipelines, ADRs `001–003`.
- **Phase 2 — Safety Triage & Testing (Complete):** Deterministic escalation/fallback, bounded timeouts, Vitest suite, ADR `004`.
- **Phase 3 — Safety Evals & Multilingual (Complete):** 58 golden EN/Hindi/Hinglish/adversarial evals, Hindi/Hinglish fallback lexicons, confidence/clarifier schema, Pino PII redaction, token/cost telemetry.
- **Phase 4 — Enterprise Multi-Tenant Build (Code Built / Wiring Follow-Ups):** PostgreSQL + Drizzle ORM, `scrypt` + HTTP-only sessions, RBAC, BYOD Shift QR+PIN+geofence & Phone OTP allowlist, SOP CRUD, HMAC webhooks + SSRF guard, AI failover, app-only Enterprise UI, Compose + hardened Docker, ADR `005`.
- **Phase 5 — Pilot & Scale (Planned):** Shadow pilot -> 1–3 paid plant pilots, live IdP/SMS/email adapters, `infra/k8s/` activation when required.

---

## License

MIT License — see [LICENSE](./LICENSE).
