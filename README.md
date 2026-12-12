# 🚨 Rapid Response AI

**Multimodal, safety-first AI emergency triage and response guidance.**

[![CI Pipeline](https://github.com/KiranH1007/rapidresponseai/actions/workflows/ci.yml/badge.svg)](https://github.com/KiranH1007/rapidresponseai/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Release](https://img.shields.io/badge/Version-1.0.0-green.svg)](./CHANGELOG.md)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Gemini 2.5 Flash](https://img.shields.io/badge/AI-Gemini%202.5%20Flash-4285F4?logo=google&logoColor=white)](https://ai.google.dev/)
[![Conventional Commits](https://img.shields.io/badge/Commits-Conventional-FE5196?logo=conventionalcommits&logoColor=white)](./CONTRIBUTING.md)

> ⚠️ **Safety Notice:** Rapid Response AI provides **informational first-response bystander guidance**—it is **not** a substitute for professional emergency dispatch, medical diagnosis, or legal advice. In any life-threatening emergency, contact local emergency services (`112`, `911`, `999`, `108`) immediately.

---

## 🎯 Overview

Rapid Response AI transforms unstructured emergency inputs—**text descriptions, voice dictation, scene photos, and GPS coordinates**—into immediate, structured, safety-first guidance:

- **4-Tier Severity Classification:** `Critical` · `Severe` · `Moderate` · `Minor`
- **Prioritized Action Checklist & Safety Warnings:** Ordered immediate stabilization steps, explicit "What NOT to Do" warnings, and 1-tap emergency call (`tel:`) / location share triggers
- **2-Tap Quick Triage & Offline Fallback:** Quick-select scenario tags, Demo GPS/manual coordinates, and deterministic safety fallback if AI times out or is unavailable
- **Geospatial Resource Discovery:** Grounded nearby hospitals, fire stations, police stations, and ambulance services via Google Maps grounding
- **Location-Aware Follow-Up Chat:** Context-aware Q&A with local emergency numbers and informational guidance

---

## 🏗️ Architecture Overview

The application uses a **client-server architecture** where the React frontend sends requests to `/api/*` on a stateless Express backend. API keys (`GEMINI_API_KEY`) stay strictly server-side.

```mermaid
flowchart LR
    Browser["React 19 + Vite + Tailwind\n(Text / Voice / Image / GPS)"] -->|"/api/analyze\n/api/chat\n/api/health"| Server["Express API Server\n(Helmet, CORS, Pino, Rate Limit, Zod)"]
    Server --> AIService["AI Service Abstraction\n(server/aiService.mjs)"]
    AIService -->|"Structured JSON\nresponseSchema"| Gemini["Google Gemini 2.5 Flash"]
    AIService -->|"Maps Grounding\n(Graceful Fallback)"| Maps["Nearby Emergency Facilities"]
```

- **Documentation Hub:** [`docs/README.md`](./docs/README.md)
- **Product & Architecture:** [`docs/PRODUCT.md`](./docs/PRODUCT.md) · [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) · [`docs/ROADMAP.md`](./docs/ROADMAP.md)
- **Architecture Decision Records:** [`docs/ADRs/`](./docs/ADRs/README.md)

---

## 📁 Repository Structure

```text
rapidresponseai/
├── AGENTS.md                 # Authoritative engineering, git, and AI-safety governance
├── .agents/skills/           # Reusable agent skills (repo-doc-sync, product-spec-hygiene, release-manager, k8s-deploy-guard)
├── .github/workflows/        # CI (ci.yml) and tag-based Release (release.yml) pipelines
├── docs/
│   ├── README.md             # Documentation index and ownership standards
│   ├── PRODUCT.md            # Concise product spec, personas, capabilities & SLOs
│   ├── ARCHITECTURE.md       # System architecture & safety pipeline
│   ├── ROADMAP.md            # Delivery phases & AI safety evaluation gates
│   └── ADRs/                 # Architecture Decision Records (001–004)
├── backend/                  # Phase 2 modular backend target (active runtime in server.mjs + server/)
├── frontend/                 # Phase 2 modular frontend target (active UI in root App.tsx, components/, src/)
├── infra/k8s/                # Deferred Kubernetes manifest placeholders (empty; unused in CI)
├── server.mjs & server/      # Active Express backend, Zod validation, Pino logging, Gemini adapter, triage safety fallback
├── components/ & services/   # Active React UI components and frontend API client
├── tests/                    # Vitest unit, Supertest API integration, and React component tests
├── Dockerfile                # Multi-stage Node 20 Alpine production container
├── CHANGELOG.md              # Keep a Changelog release history
├── CONTRIBUTING.md           # Branching, Conventional Commits, and PR checklist
└── SECURITY.md               # Vulnerability disclosure & security practices
```

---

## 🚀 Local Quickstart

### Prerequisites
- [Node.js](https://nodejs.org/) **v20+**
- [pnpm](https://pnpm.io/) **v9+** (`corepack enable`)
- A [Google Gemini API Key](https://aistudio.google.com/apikey)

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
Add your key to `.env` (never commit `.env`):
```env
GEMINI_API_KEY=your_gemini_api_key_here
```

### 3. Run Locally (Development)
```bash
# Starts Vite dev server (http://localhost:5173) and Express backend (http://localhost:3000)
pnpm run dev
```
Open **http://localhost:5173** in your browser.

### 4. Test, Typecheck & Build
```bash
pnpm run typecheck      # TypeScript compiler check
pnpm run test           # Vitest unit, API integration, and React component tests
pnpm run test:coverage  # Vitest run with v8 coverage report
pnpm run build          # TypeScript check + Vite production bundle
```
*(On Windows PowerShell if `pnpm`/`npm.ps1` execution policy is restricted, use `npm.cmd test`, `npm.cmd run test:coverage`, and `npm.cmd run dev`.)*

### 5. Run with Docker (Optional, No Kubernetes Required)
```bash
docker build -t rapidresponseai .
docker run --rm -p 3000:3000 -e GEMINI_API_KEY="your_key_here" rapidresponseai
```
Open **http://localhost:3000** (health probe available at `GET /api/health`).

---

## 🛡️ Engineering & Agent Governance

All human contributors and AI agents must follow [`AGENTS.md`](./AGENTS.md):
- **Code Documentation:** Google-style docstrings and *why-focused* inline comments on all files.
- **Git & Commits:** Feature-branch PR workflow targeting `main` with Conventional Commits (`feat:`, `fix:`, `docs:`, `infra:`, `test:`).
- **Safety-First AI Rules:** Strict `< 5s` triage latency budget, schema-validated structured JSON outputs, deterministic emergency-services escalation (`112`/`911`/`108`/`999`) for critical trauma/fire, and zero hallucinated medical/legal claims.
- **Definition of Done:** Every code change must update tests and documentation before completion.

---

## 🗺️ Roadmap

See [`docs/ROADMAP.md`](./docs/ROADMAP.md) for exit criteria and AI safety evaluation gates:

- **Phase 1 — Repository & Agent Governance (Complete):** `AGENTS.md`, `.agents/skills/`, `docs/ARCHITECTURE.md`, `docs/ADRs/`, CI/Release workflows, and Phase 2+ directory scaffolding (`backend/`, `frontend/`, deferred `infra/k8s/`).
- **Phase 2 — Core Safety Hardening & Testing (Complete):** Deterministic emergency-services escalation and fallback (`server/triageRules.mjs`), bounded timeouts (`8s`/`5s`/`8s`), strict Zod AI validation, 2-tap triage UX, and 34 Vitest/Supertest/Testing Library tests.
- **Phase 3 — Modularization & Safety Evals (Next):** Strangler-fig migration into `backend/` and `frontend/`, golden safety evaluation dataset, and stage-latency telemetry.
- **Phase 4 — Multi-Provider Resilience & Kubernetes (Planned):** Secondary AI provider failover, hardened `infra/k8s/` activation (`k8s-deploy-guard`), and production SLO alerting.

---

## 📜 License

MIT License — see [LICENSE](./LICENSE).
