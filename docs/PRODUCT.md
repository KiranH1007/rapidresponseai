# Product Specification — Rapid Response AI

> **Related:** [Docs Hub](./README.md) · [Architecture](./ARCHITECTURE.md) · [Roadmap](./ROADMAP.md) · [Safety Rules](../AGENTS.md#4-safety-first-ai-engineering-rules-non-negotiable)

## 1. Mission & Safety Boundary

Rapid Response AI converts high-stress emergency inputs—**text, voice dictation, scene photos, and GPS coordinates**—into structured, actionable **informational first-response bystander guidance**.

> **Non-Negotiable Boundary:** This product is **not** a medical device, clinical diagnostic tool, legal advisor, or replacement for emergency dispatch (`112` / `911` / `999` / `108`). Life-threatening inputs or `Critical` severity must always escalate deterministically to local emergency services.

---

## 2. Target Personas

| Persona | Context | Core Need |
|---|---|---|
| **Panicked Bystander** | Witnessing an accident, medical crisis, or fire | 2-tap triage, clear 3–5 step stabilization checklist, "What NOT to Do" warnings, 1-tap emergency call |
| **Off-Duty Responder** | First on scene without dispatch tools | Rapid severity check, grounded nearest hospital/trauma center navigation link |
| **Engineering / Safety Reviewer** | Maintaining triage quality and uptime | Deterministic fallbacks, strict schema validation, traceable logs without PII leakage |

---

## 3. Capabilities & Shipped Status

| Domain | Capability | Status | Canonical Code |
|---|---|---|---|
| **Input Capture** | Free-text description (`10–5,000` chars), Web Speech dictation, quick-select scenario tags | ✅ Shipped | [`frontend/src/components/EmergencyForm.tsx`](../frontend/src/components/EmergencyForm.tsx) |
| **Image & Geo** | Drag-and-drop/picker JPEG/PNG/WebP (`<= 50 MB`), browser GPS + manual lat/lng & Demo GPS | ✅ Shipped | [`backend/src/schemas/validation.ts`](../backend/src/schemas/validation.ts) |
| **AI Triage** | 4-tier severity (`Critical`/`Severe`/`Moderate`/`Minor`), summary, action steps, `whatNotToDo`, `resourceType` | ✅ Shipped | [`backend/src/services/aiService.ts`](../backend/src/services/aiService.ts) |
| **Safety Engine** | Deterministic critical-keyword escalation, country emergency number resolution, timeout fallback | ✅ Shipped | [`backend/src/services/triageRules.ts`](../backend/src/services/triageRules.ts) |
| **Geo Grounding** | Nearby emergency facilities via Google Maps grounding with non-blocking `5s` timeout fallback | ✅ Shipped | [`backend/src/app.ts`](../backend/src/app.ts) |
| **Follow-Up Chat** | Contextual, location-aware natural-language Q&A preserving initial incident history | ✅ Shipped | [`frontend/src/components/FollowUpChat.tsx`](../frontend/src/components/FollowUpChat.tsx) |
| **Security & Ops** | Helmet headers, restricted CORS, `30 req/min/IP` rate limit, Pino PII redaction, `/api/health` | ✅ Shipped | [`backend/src/middleware/index.ts`](../backend/src/middleware/index.ts) |
| **Backend TS** | Strict TypeScript modular backend (`backend/src/` -> `backend/dist/`) | ✅ Shipped | [`backend/README.md`](../backend/README.md) |
| **Frontend Modular** | Modular React + Vite + TypeScript client workspace (`frontend/` -> `dist/`) | ✅ Shipped | [`frontend/README.md`](../frontend/README.md) |
| **Eval Harness** | Automated labeled safety evaluation suite & multi-provider AI failover | 🔲 Phase 3–4 | [`docs/ROADMAP.md`](./ROADMAP.md) |

---

## 4. Explicit Non-Goals

- **No Medical Diagnosis or Prescriptions:** Never prescribe medications, dosages, or clinical treatments.
- **No Unbounded Persistence in v1/v2:** Incidents and images are processed statelessly in-memory without storing user PII.
- **No Unverified Facility Fabrication:** Nearby hospitals/stations must come strictly from grounded tool responses.
- **No Client-Side AI Keys:** `GEMINI_API_KEY` remains strictly server-side ([ADR-001](./ADRs/001-server-side-ai-proxy.md)).

---

## 5. Service Level Objectives & Guardrails

| Metric | Target | Enforcement / Guardrail |
|---|---|---|
| **Triage Timeout Ceiling** | `< 5,000 ms` P95 target; `8,000 ms` hard AI cap | Deterministic fallback returns actionable guidance on timeout ([`backend/src/services/triageRules.ts`](../backend/src/services/triageRules.ts)) |
| **Grounding Timeout Ceiling** | `5,000 ms` non-blocking cap | Triage still succeeds with empty `nearbyResources` if Maps fails |
| **Chat Timeout Ceiling** | `< 2,000 ms` initial response target; `8,000 ms` hard cap | Graceful retry prompt without losing chat history |
| **Critical Escalation Recall** | `100%` on explicit critical trauma/cardiac/fire keywords | Pre- and post-AI deterministic rule checks ([ADR-002](./ADRs/002-deterministic-safety-escalation.md)) |
| **Schema Compliance** | `100%` validated API boundaries | Zod validation on all requests and AI JSON responses |
| **Test Gate** | CI green (`typecheck`, `test:coverage`, `build`) | Vitest + Supertest + Testing Library ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) |
