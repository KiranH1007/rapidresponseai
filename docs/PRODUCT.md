# Product Specification — Rapid Response AI

> **Related:** [Docs Hub](./README.md) · [Architecture](./ARCHITECTURE.md) · [Roadmap](./ROADMAP.md) · [Safety Rules](../AGENTS.md#4-safety-first-ai-engineering-rules-non-negotiable)

## 1. Product Positioning & Market Wedge

**Rapid Response AI** is a **global, multilingual AI emergency triage and incident-response middleware** built for workplaces, industrial sites, and commercial facilities.

- **Target Buyer & Wedge (B2B SaaS + Responder Console):** Environment, Health & Safety (EHS) teams, plant safety officers, and facility medical desks across global operations.
- **Why General-Purpose AI Fails Here:** Out-of-the-box conversational AI systems lack deterministic emergency escalation (`112`, `911`, `999`, `108`, and site medics), noisy-environment multilingual panic triage, site-specific SOP grounding, bounded `< 5s` offline fallbacks, and audit-ready incident logs.
- **Defensible Moat:** Multilingual voice triage accuracy, deterministic safety rules, and closed-loop *incident → triage → responder outcome* calibration data.

> **Non-Negotiable Boundary:** This product is **not** a regulated medical device, clinical diagnostic tool, medication prescriber, or replacement for statutory emergency services (`112` / `911` / `999` / `108`). Life-threatening inputs or `Critical` severity must always escalate deterministically.

---

## 2. Target Personas

| Persona | Context | Core Need |
|---|---|---|
| **Frontline Worker / Bystander** | Witnessing a worksite injury, chemical/fire hazard, or collapse in noisy conditions | Zero-typing **multilingual voice/photo triage**, 3–5 imperative stabilization steps, "What NOT to Do" warnings, 1-tap emergency/site-medic call |
| **Site EHS Officer / Plant Medic** | Managing multi-contractor shifts, compliance, and dispatch handoff | Pre-arrival structured severity brief, grounded nearest hospital route, automated EHS incident summary & audit log |
| **Engineering / Safety Reviewer** | Maintaining triage safety, unit economics, and uptime | Deterministic escalation rules, strict Zod schemas, eval-gated prompt/model swaps, zero PII leakage |

---

## 3. Capabilities & Delivery Status

| Domain | Capability | Status | Canonical Code |
|---|---|---|---|
| **Input Capture** | Free-text, hybrid multilingual voice (`en-IN` / `hi-IN` Web Speech + 15s compressed audio fallback for Hinglish), `Emergency` vs `Near-Miss` mode, 5 icon-coded EHS cards | ✅ Shipped | [`frontend/src/components/EmergencyForm.tsx`](../frontend/src/components/EmergencyForm.tsx) |
| **Image & Geo** | JPEG/PNG/WebP (`<= 50 MB`), compressed audio (`<= 15s`), browser GPS, manual lat/lng & Plant B GPS | ✅ Shipped | [`backend/src/schemas/validation.ts`](../backend/src/schemas/validation.ts) |
| **AI Triage** | 4-tier severity (`Critical`/`Severe`/`Moderate`/`Minor`), `hazardCategory`, transcript/language detection, summary, steps, `whatNotToDo`, `resourceType` | ✅ Shipped | [`backend/src/services/aiService.ts`](../backend/src/services/aiService.ts) |
| **Safety Engine** | Deterministic critical EHS/medical escalation, low-confidence safety floor, grounded Apex Plant B SOP lookup, timeout fallback | ✅ Shipped | [`backend/src/services/triageRules.ts`](../backend/src/services/triageRules.ts) |
| **Geo Grounding** | Nearby hospitals, fire stations, and police from verified geospatial lookups (`5s` non-blocking cap) | ✅ Shipped | [`backend/src/app.ts`](../backend/src/app.ts) |
| **Follow-Up Chat** | Contextual, location-aware Q&A with 1-tap clarifying question quick-reply chips | ✅ Shipped | [`frontend/src/components/FollowUpChat.tsx`](../frontend/src/components/FollowUpChat.tsx) |
| **Security & Ops** | Helmet CSP, restricted CORS, `30 req/min/IP` rate limit, Pino PII redaction, `/api/health` | ✅ Shipped | [`backend/src/middleware/index.ts`](../backend/src/middleware/index.ts) |
| **Confidence & Eval** | `confidence` badge + `clarifyingQuestions` chips, 1-click EHS Incident Report export, token/cost telemetry, Golden EHS safety eval suite | ✅ Shipped | [`frontend/src/components/AnalysisDisplay.tsx`](../frontend/src/components/AnalysisDisplay.tsx) |
| **EHS Console & SOP** | Shift incident & near-miss ledger (`EHS Control Room`), live eval/cost KPI strip, deterministic Plant SOP matching; external webhook & vector RAG next | ✅ UI & SOP Shipped / 🗓️ Webhook Next | [`frontend/src/components/EhsControlRoom.tsx`](../frontend/src/components/EhsControlRoom.tsx) |

---

## 4. Explicit Non-Goals

- **No Medical Diagnosis or Prescriptions:** Never prescribe medications, dosages, or clinical treatments.
- **No Unbounded PII Persistence:** Incidents and scene photos are processed statelessly in-memory in v1; future B2B audit exports require explicit tenant opt-in and privacy-compliant retention controls.
- **Zero Fabricated Facilities:** Nearby hospitals and responder stations must come strictly from verified geospatial lookups, never model memory.
- **No Client-Side AI Keys:** All model API keys remain strictly server-side ([ADR-001](./ADRs/001-server-side-ai-proxy.md)).

---

## 5. Service Level Objectives, Guardrails & Unit Economics

| Metric | Target | Enforcement / Guardrail |
|---|---|---|
| **Triage Timeout Ceiling** | `< 5,000 ms` P95; `8,000 ms` hard AI cap | Deterministic fallback returns actionable guidance on timeout ([`backend/src/services/triageRules.ts`](../backend/src/services/triageRules.ts)) |
| **Grounding Timeout Ceiling** | `5,000 ms` non-blocking cap | Triage succeeds with empty `nearbyResources` if geospatial lookup fails |
| **Chat Timeout Ceiling** | `< 2,000 ms` initial response target; `8,000 ms` hard cap | Graceful retry prompt without losing chat history |
| **Critical Escalation Recall** | `100%` on critical trauma, cardiac, electrical, chemical, and fire cases | Pre- and post-AI deterministic rule checks ([ADR-002](./ADRs/002-deterministic-safety-escalation.md)) |
| **Schema & Confidence Guard** | `100%` Zod-validated API boundaries | Zod validation on all requests/AI JSON + safe escalation on low confidence |
| **Unit Economics Target** | `< $0.01` AI COGS per triage (`> 85%` target SaaS margin) | Deterministic pre-screening + lightweight model routing + `estimateTokenCostUsd` telemetry |
| **Test & Release Gate** | CI green (`typecheck`, `test:coverage`, `build`) + Eval Gate | Vitest + Supertest + RTL ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) |
