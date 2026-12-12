# Architecture Overview — Rapid Response AI

> **Related Documents:** [Docs Hub](./README.md) · [Product Spec](./PRODUCT.md) · [Roadmap](./ROADMAP.md) · [ADRs](./ADRs/README.md) · [Engineering Governance](../AGENTS.md)

---

## 1. Architectural Principles

Rapid Response AI is designed around five core principles codified in [`AGENTS.md`](../AGENTS.md):

1. **Safety-First Determinism:** Life-threatening emergencies must trigger deterministic emergency-services escalation (`112`/`911`/`999`/`108`) in code, never relying solely on probabilistic LLM output.
2. **Strict Latency & Graceful Degradation:** Incident triage targets `< 5s` end-to-end. Secondary enrichment (geospatial resource discovery) degrades gracefully without blocking primary triage guidance.
3. **Structured Output Contracts:** Primary incident analysis enforces provider `responseSchema` + runtime Zod validation (`severity`, `summary`, `actionList`, `resourceType`).
4. **Zero Client-Side Secret Exposure:** All AI provider keys (`GEMINI_API_KEY`) stay strictly server-side; the browser communicates only with `/api/*` endpoints.
5. **Model-Agnostic Port/Adapter Boundary:** Provider SDKs sit behind `server/aiService.mjs` (and future `backend/` adapters) so providers can be swapped or fall back cleanly.

---

## 2. Current Runtime Architecture (v1.x Active)

```mermaid
flowchart LR
    User["User Browser\n(React 19 + Vite + Tailwind)"] -->|"HTTPS /api/analyze\n/api/chat\n/api/health"| Express["Express Backend\n(server.mjs)"]
    subgraph Middleware["Middleware Pipeline (server/middleware.mjs & validation.mjs)"]
        Helmet["Helmet Headers"] --> CORS["Restricted CORS"]
        CORS --> CorrID["Correlation ID (x-request-id)"]
        CorrID --> Logger["Pino Structured Logger"]
        Logger --> RateLimit["Rate Limiter (30 req/min/IP)"]
        RateLimit --> Zod["Zod Schema Validator"]
    end
    Express --> Middleware
    Middleware --> AIService["AI Service Abstraction\n(server/aiService.mjs)"]
    AIService -->|"Structured JSON\nresponseSchema"| Gemini["Google Gemini 2.5 Flash"]
    AIService -->|"Google Maps Grounding\n(Graceful Fallback)"| Maps["Nearby Emergency Facilities"]
```

### Active Components (Root Layout)
- **Frontend:** `App.tsx`, `types.ts`, `index.html`, `src/`, `components/` (`EmergencyForm` with 1-tap quick-select tags & Demo GPS, `AnalysisDisplay` with "What NOT to Do" warnings & 1-tap `tel:`/share actions, `FollowUpChat`, `Header`, `ProjectInfo`, `PromptsModal`), `services/geminiService.ts`
- **Backend:** `server.mjs` + `server/` (`app.mjs` Express factory, `triageRules.mjs` bounded timeouts & deterministic fallback/escalation, `aiService.mjs`, `validation.mjs`, `middleware.mjs` with Pino PII/image redaction)
  - `GET /api/health` — Liveness/readiness probe reporting service and AI provider initialization status
  - `POST /api/analyze` — Validates text/location/image (`<= 50 MB`, JPEG/PNG/WebP), runs schema-validated Gemini triage under an `8s` timeout (falling back deterministically on timeout/error), optionally enriches with nearby facilities (`5s` timeout), enforces deterministic critical escalation, and returns `{ analysis, initialHistory, aiHistory }`
  - `POST /api/chat` — Stateless contextual follow-up Q&A (`8s` timeout) using `aiHistory` + GPS coordinates
- **Tests:** `vitest.config.ts` + `tests/` covering `server/triageRules.mjs`, Express routes via `supertest`, `services/geminiService.ts`, and React components via `@testing-library/react`.
- **Containerization:** Multi-stage `Dockerfile` (`node:20-alpine` builder + production image serving static `dist/` and Express on port `3000`/`PORT`).

---

## 3. Target Modular Layout (Phase 3+)

During Phases 1–2, the target modular directories remain scaffolded alongside the active root runtime so existing builds (`pnpm run build`) and deployments stay unbroken:

| Directory | Purpose | Current Status |
|---|---|---|
| `backend/` | Modular TypeScript Express backend, safety escalation engine, AI/Geo provider adapters, and unit/integration tests | Scaffolded (`server.mjs` + `server/` active; Phase 3 target) |
| `frontend/` | Modular React/Vite UI, voice/image capture, deterministic emergency CTA banners, and component tests | Scaffolded (root React files active; Phase 3 target) |
| `infra/k8s/` | Hardened Kubernetes manifests (`Deployment`, `Service`, `HPA`, `PDB`, `ConfigMap`) | **Empty placeholders — deferred until Phase 4** |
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
- **No-Hallucination Guard:** Facility names and links come strictly from grounded tool responses; guidance is framed as informational first-response assistance rather than clinical diagnosis or legal advice.
