# Rapid Response AI

**Deterministic, safety-first AI emergency triage and EHS incident-response middleware.**

[![CI Pipeline](https://github.com/KiranH1007/rapidresponseai/actions/workflows/ci.yml/badge.svg)](https://github.com/KiranH1007/rapidresponseai/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Release](https://img.shields.io/badge/Version-1.0.0-green.svg)](./CHANGELOG.md)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![AI Architecture](https://img.shields.io/badge/AI-Model--Agnostic%20Adapter-4285F4)](./backend/src/services/aiService.ts)
[![Conventional Commits](https://img.shields.io/badge/Commits-Conventional-FE5196?logo=conventionalcommits&logoColor=white)](./CONTRIBUTING.md)

> **Safety Notice:** Rapid Response AI provides **informational first-response triage and incident-routing guidance**—it is **not** a regulated medical device, clinical diagnostic tool, medication prescriber, or replacement for statutory emergency dispatch (`112`, `911`, `999`, `108`). Life-threatening emergencies must always escalate immediately to local emergency services.

---

## Product Overview

Rapid Response AI turns unstructured, high-stress incident inputs—**text, voice dictation, scene photos, and GPS coordinates**—into structured, schema-validated safety guidance and responder-ready triage workflows for frontline bystanders, industrial/construction EHS teams, and site medical desks:

- **Deterministic Safety & EHS Escalation:** Pre- and post-model rule engine guarantees `100%` critical escalation across life-threatening trauma, cardiac, fire, electrical/arc-flash, chemical/hazmat, and machinery-crush hazards (`backend/src/services/triageRules.ts`).
- **4-Tier Severity & Confidence Guardrails:** Classifies incidents (`Critical`, `Severe`, `Moderate`, `Minor`), assigns `hazardCategory` and `confidence` (`high`, `medium`, `low`), surfaces up to 2 clarifying questions, and enforces a safety-first escalation floor when confidence is low.
- **Actionable Stabilization & "What NOT to Do":** Ordered first-response steps, explicit hazard-avoidance warnings, 1-tap localized emergency call (`tel:`), and location-share triggers.
- **Bounded Latency & Offline-Safe Fallback:** Enforces hard upstream timeouts (`8s` AI triage, `5s` geospatial lookup, `8s` follow-up chat) with deterministic rule-based fallback so responders are never blocked by model latency or outages.
- **Verified Facility Discovery:** Non-blocking lookup of nearby hospitals, fire stations, police stations, and emergency services sourced strictly from verified geospatial data (zero fabricated addresses).
- **Eval-Gated & Cost-Tracked:** Automated Phase 3 safety evaluation suite (`tests/evals/`) plus per-request stage latency and token-cost (`costUsd`) telemetry logged without PII.

---

## System Architecture

The platform uses a **stateless client-server architecture**: the React workspace sends requests to `/api/*` on a hardened Express backend, keeping all AI provider keys strictly server-side behind a model-agnostic `AIProvider` interface.

```mermaid
flowchart LR
    Browser["React 19 + Vite + Tailwind\n(Text / Voice / Image / GPS)"] -->|"/api/analyze\n/api/chat\n/api/health"| Server["Express API Server\n(Helmet, CORS, Pino, Rate Limit, Zod)"]
    Server --> Rules["Deterministic Safety Engine\n(triageRules.ts)"]
    Server --> AIService["Model-Agnostic AI Adapter\n(backend/src/services/aiService.ts)"]
    AIService -->|"Structured JSON\nresponseSchema"| LLM["Configured Multimodal LLM\n(Timeout-Bounded)"]
    AIService -->|"Geospatial Lookup\n(Graceful Fallback)"| Geo["Nearby Emergency Facilities"]
```

- **Documentation Hub:** [`docs/README.md`](./docs/README.md)
- **Product Spec & Roadmap:** [`docs/PRODUCT.md`](./docs/PRODUCT.md) · [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) · [`docs/ROADMAP.md`](./docs/ROADMAP.md)
- **Architecture Decision Records:** [`docs/ADRs/`](./docs/ADRs/README.md)

---

## Repository Structure

```text
rapidresponseai/
├── AGENTS.md                 # Authoritative engineering, git, and AI-safety governance
├── .agents/skills/           # Reusable agent skills (repo-doc-sync, product-spec-hygiene, release-manager, k8s-deploy-guard)
├── .github/workflows/        # CI (ci.yml) and tag-based Release (release.yml) pipelines
├── docs/
│   ├── README.md             # Documentation index and ownership standards
│   ├── PRODUCT.md            # Product specification, personas, capabilities, SLOs & unit economics
│   ├── ARCHITECTURE.md       # System architecture & safety pipeline
│   ├── ROADMAP.md            # Delivery phases & AI safety evaluation gates
│   └── ADRs/                 # Architecture Decision Records (001–004)
├── backend/                  # Active strict TypeScript Express backend (src/ -> compiled to dist/)
├── frontend/                 # Active React 19 + Vite + TypeScript client workspace (builds to dist/)
├── infra/k8s/                # Deferred Kubernetes manifest placeholders (unused in CI)
├── tests/
│   ├── evals/                # Phase 3 Golden EHS & safety evaluation fixtures and runner
│   ├── server/               # Backend unit & Supertest API integration tests
│   └── components/           # React Testing Library UI & service tests
├── Dockerfile                # Multi-stage Node 20 Alpine production container
├── CHANGELOG.md              # Keep a Changelog release history
├── CONTRIBUTING.md           # Branching, Conventional Commits, and PR checklist
└── SECURITY.md               # Vulnerability disclosure & security practices
```

---

## Local Quickstart

### Prerequisites
- [Node.js](https://nodejs.org/) **v20+**
- [pnpm](https://pnpm.io/) **v9+** (`corepack enable`)
- An API key for the configured backend AI adapter (`GEMINI_API_KEY` for the default provider)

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
Set your server-side provider key in `.env` (never commit `.env`):
```env
GEMINI_API_KEY=your_provider_api_key_here
```

### 3. Run Locally (Development)
```bash
# Starts Vite dev server (http://localhost:5173) and Express backend (http://localhost:3000)
pnpm run dev
```
Open **http://localhost:5173** in your browser.

### 4. Test, Typecheck & Build
```bash
pnpm run typecheck      # TypeScript compiler check (frontend + backend)
pnpm run test           # Vitest unit, API integration, React UI, and Golden Safety Evals
pnpm run test:coverage  # Vitest run with v8 coverage report
pnpm run build          # Frontend TypeScript check + Vite bundle + backend TypeScript build
```
*(On Windows PowerShell if `pnpm`/`npm.ps1` execution policy is restricted, use `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run build`.)*

### 5. Run with Docker (Optional)
```bash
docker build -t rapidresponseai .
docker run --rm -p 8080:8080 -e GEMINI_API_KEY="your_provider_api_key_here" rapidresponseai
```
Open **http://localhost:8080** (Express serves both the built `dist/` SPA and `/api/*`; health probe at `GET /api/health`).

---

## Engineering & Agent Governance

All contributors and coding agents must follow [`AGENTS.md`](./AGENTS.md):
- **Code Documentation:** Google-style docstrings and *why-focused* inline comments on all modules.
- **Git & Commits:** Feature-branch PR workflow targeting `main` with Conventional Commits (`feat:`, `fix:`, `docs:`, `infra:`, `test:`).
- **Safety-First AI Rules:** `< 5s` triage P95 target, Zod-validated structured outputs, deterministic emergency escalation (`112`/`911`/`108`/`999`), and zero hallucinated medical/legal claims.
- **Definition of Done:** Every code change must update tests and documentation before completion.

---

## Roadmap

See [`docs/ROADMAP.md`](./docs/ROADMAP.md) for exit criteria and AI safety evaluation gates:

- **Phase 1 — Repository & Agent Governance (Complete):** `AGENTS.md`, `.agents/skills/`, `docs/ARCHITECTURE.md`, `docs/ADRs/`, CI/Release workflows, and modular workspace scaffolds.
- **Phase 2 — Core Safety Hardening & Testing (Complete):** Deterministic emergency escalation and fallback (`backend/src/services/triageRules.ts`), bounded timeouts (`8s`/`5s`/`8s`), strict Zod validation, 2-tap triage UX, and Vitest/Supertest/RTL suite.
- **Phase 3 — Safety Evals, Confidence & Multilingual (In Progress):** Golden EHS safety eval harness (`tests/evals/`), confidence/clarifier schema, stage-latency + token-cost telemetry, and trust-first UI updates.
- **Phase 4 — EHS Middleware & Resilience (Planned):** EHS responder dispatch webhook & incident report export, site-SOP RAG with citations, secondary AI failover, and hardened `infra/k8s/` activation (`k8s-deploy-guard`).

---

## License

MIT License — see [LICENSE](./LICENSE).
