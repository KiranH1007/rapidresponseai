# Architecture Overview — Rapid Response AI

> **Related Documents:** [Docs Hub](./README.md) · [Product Spec](./PRODUCT.md) · [Roadmap](./ROADMAP.md) · [ADRs](./ADRs/README.md) · [Engineering Governance](../AGENTS.md)

---

## 1. Architectural Principles

Rapid Response AI is designed around five core principles codified in [`AGENTS.md`](../AGENTS.md):

1. **Safety-First Determinism:** Life-threatening emergencies must trigger deterministic emergency-services escalation (`112`/`911`/`999`/`108`) in code, never relying solely on probabilistic LLM output.
2. **Strict Latency & Graceful Degradation:** Incident triage targets `< 5s` end-to-end. Secondary enrichment (geospatial resource discovery) degrades gracefully without blocking primary triage guidance.
3. **Structured Output Contracts:** Primary incident analysis enforces provider `responseSchema` + runtime Zod validation (`severity`, `summary`, `actionList`, `resourceType`).
4. **Zero Client-Side Secret Exposure:** All AI provider keys (`GEMINI_API_KEY`) stay strictly server-side; the browser communicates only with `/api/*` endpoints.
5. **Model-Agnostic Port/Adapter Boundary:** Provider SDKs sit behind `backend/src/services/aiService.ts` so providers can be swapped or fall back cleanly.

---

## 2. Current Runtime Architecture (v1.x Active)

```mermaid
flowchart LR
    User["User Browser\n(React 19 + Vite + Tailwind)"] -->|"HTTPS /api/analyze\n/api/chat\n/api/health"| Express["Express Backend\n(backend/src/server.ts)"]
    subgraph Middleware["Middleware Pipeline (backend/src/middleware & schemas)"]
        Helmet["Helmet Headers"] --> CORS["Restricted CORS"]
        CORS --> CorrID["Correlation ID (x-request-id)"]
        CorrID --> Logger["Pino Structured Logger"]
        Logger --> RateLimit["Rate Limiter (30 req/min/IP)"]
        RateLimit --> Zod["Zod Schema Validator"]
    end
    Express --> Middleware
    Middleware --> AIService["AI Service Abstraction\n(backend/src/services/aiService.ts)"]
    AIService -->|"Structured JSON\nresponseSchema"| LLM["Configured Multimodal LLM\n(Timeout-Bounded)"]
    AIService -->|"Geospatial Lookup\n(Graceful Fallback)"| Maps["Nearby Emergency Facilities"]
```

### Active Components
- **Frontend (`frontend/`):** `frontend/index.html`, `frontend/src/` (`App.tsx`, `main.tsx`, `index.css`, `types.ts`, `components/` including `EmergencyForm` with voice-first `en-IN`/`hi-IN` Web Speech + 15s audio clip fallback, `Emergency` vs `Near-Miss` mode, 5 icon-coded EHS cards, & Plant B GPS, `AnalysisDisplay` with matched Plant SOP citation, transcript display, confidence/hazard badges, "What NOT to Do" warnings & calm handoff/export actions, `EhsControlRoom` shift queue & eval/cost KPI strip, `FollowUpChat` with smart binary/open clarifying chips, `Header`, `ProjectInfo`, `services/geminiService.ts`, and `utils/incidentReport.ts`)
- **Backend (`backend/src/` -> `backend/dist/`):** `server.ts`, `app.ts` (Express factory with `trust proxy`, Helmet `blob:` image-preview CSP, same-origin CORS, and production `dist/` SPA static serving/fallback), `services/triageRules.ts` (bounded timeouts & deterministic fallback/escalation), `services/aiService.ts`, `schemas/validation.ts`, `middleware/index.ts` (Pino PII/image redaction), `types/triage.ts`
  - `GET /api/health` — Liveness/readiness probe reporting service and AI provider initialization status
  - `POST /api/analyze` — Validates text/location/image (`<= 50 MB`, JPEG/PNG/WebP), runs schema-validated Gemini triage under an `8s` timeout (falling back deterministically on timeout/error), optionally enriches with nearby facilities (`5s` timeout), enforces deterministic critical escalation, and returns `{ analysis, initialHistory, aiHistory }`
  - `POST /api/chat` — Stateless contextual follow-up Q&A (`8s` timeout) using `aiHistory` + GPS coordinates
- **Tests:** `vitest.config.ts` + `tests/` covering `backend/src/services/triageRules.ts`, Express routes via `supertest`, `frontend/src/services/geminiService.ts`, and React components via `@testing-library/react`.
- **Containerization:** Multi-stage `Dockerfile` (`node:20-alpine` builder with pinned `pnpm@9` via Corepack + hardened `NODE_ENV=production`, `PORT=8080`, `HEALTHCHECK`, and non-root `USER node` production image running `backend/dist/server.js`).

---

## 3. Workspace Layout Status

| Directory | Purpose | Current Status |
|---|---|---|
| `backend/` | Modular strict TypeScript Express backend, safety escalation engine, AI/Geo adapters | **Active** (`backend/src/` compiled to `backend/dist/`) |
| `frontend/` | Modular React/Vite UI, voice/image capture, deterministic emergency CTA banners | **Active** (`frontend/src/` built to `dist/`) |
| `infra/k8s/` | Hardened Kubernetes manifests (`Deployment`, `Service`, `HPA`, `PDB`, `ConfigMap`) | **Empty placeholders — deferred** |
| `docs/ADRs/` | Architecture Decision Records | Active |
| `.agents/skills/` | Reusable AI agent governance skills (`repo-doc-sync`, `release-manager`, `k8s-deploy-guard`) | Active |

---

## 4. Safety & Latency Pipeline (Target Phase 2 Hardening)

```mermaid
flowchart TD
    Input["Multimodal Input\n(Text / Voice Transcript / Image / GPS)"] --> Validate["Zod Validation & Payload Guard"]
    Validate --> FastEscalation["Deterministic Pre-Screen\n(Critical Trauma / Fire / Cardiac Keywords)"]
    Validate --> AI["Bounded AI Triage Call\n(Timeout + Strict JSON Schema)"]
    AI --> PostEscalation["Deterministic Post-Check\n(Severity == Critical/Severe -> Local 112/911/108/999 CTA)"]
    FastEscalation --> Merge["Safety-Verified Response Builder"]
    PostEscalation --> Merge
    AI -->|"Parallel / Optional"| Geo["Nearby Facility Grounding\n(Non-blocking fallback)"]
    Geo --> Merge
    Merge --> Client["Structured Triage UI\n+ Informational Disclaimer"]
```

### Latency & Resilience Targets
- **End-to-End Triage (`POST /api/analyze`):** `< 5,000 ms` P95 (with explicit upstream timeouts).
- **Follow-up Chat (`POST /api/chat`):** `< 2,000 ms` to initial response/first token.
- **No-Hallucination Guard:** Facility names and links come strictly from verified geospatial lookups; guidance is framed as informational first-response assistance rather than clinical diagnosis or legal advice.
