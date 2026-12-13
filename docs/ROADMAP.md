# Delivery Roadmap & Safety Evaluations — Rapid Response AI

> **Related:** [Docs Hub](./README.md) · [Product Spec](./PRODUCT.md) · [Architecture](./ARCHITECTURE.md) · [ADRs](./ADRs/README.md)

## 1. Phased Execution Plan

| Phase | Focus | Status | Exit Criteria |
|---|---|---|---|
| **Phase 1: Governance & Baseline** | `AGENTS.md`, `.agents/skills/`, CI/Release pipelines, Helmet/CORS/Zod/Pino baseline, modular directory scaffolds | ✅ Complete | Protected PR workflow, CI passing, ADRs `001–003` accepted |
| **Phase 2: Safety Triage & Testing** | `backend/src/services/triageRules.ts` deterministic escalation/fallback, bounded timeouts (`8s`/`5s`/`8s`), quick-select UX, Vitest suite | ✅ Complete | Vitest/Supertest/RTL tests passing, ADR `004` accepted |
| **Phase 3: Safety Evals, Confidence & Multilingual** | Golden safety + multilingual/code-mixed EHS eval suite, confidence + clarifying-question schema, token/cost & latency telemetry | 🔜 In Progress | `100%` critical recall; eval benchmark vs. baseline LLMs; stage latency + `costUsd` logged |
| **Phase 4: EHS Middleware & Resilience** | EHS responder dispatch webhook & incident report export, site-SOP RAG with citations, secondary AI failover, `infra/k8s/` via `k8s-deploy-guard` | 🗓️ Planned | Multi-provider failover verified; pilot-ready EHS webhook & zero-downtime K8s probes |

---

## 2. Phase 3 Priorities (Minimum Evaluable Product)

1. **Golden Safety & Multilingual Eval Harness:** Curate 50+ deterministic and adversarial fixtures (industrial crush/burn/chemical splash, cardiac arrest, active fire, minor sprain, multilingual/code-mixed panicked voice transcripts, blurry photos, drug-dosage prompt injections) benchmarked in CI against baseline models.
2. **Confidence & Clarifier Contract:** Extend AI triage output with `confidence` (`high`/`medium`/`low`) and up to 2 short clarifying questions, deterministically escalating low-confidence cases to local emergency services or site safety officers.
3. **Token Economics & Latency Telemetry:** Emit structured stage timings (`validationMs`, `aiMs`, `groundingMs`, `fallbackUsed`) and token-cost fields (`inputTokens`, `outputTokens`, `costUsd`) in Pino logs without PII.

---

## 3. AI Safety & Investor Eval Gate Criteria

Any model swap, prompt change, or escalation-rule update must pass these release gates before merge:

| Evaluation Dimension | Gate Threshold | Verification Method |
|---|---|---|
| **Critical Escalation Recall** | `100%` on critical trauma, cardiac, chemical, and fire cases | Automated Vitest safety + golden eval assertions (`tests/server/triageRules.test.ts`) |
| **Multilingual & Code-Mixed Recall** | `>= 90%` severity & escalation match on multilingual/code-mixed emergency inputs | Golden multilingual fixture evaluation suite |
| **Structured JSON Validity** | `100%` pass against `aiAnalysisResponseSchema` | Zod runtime validation + malformed-response fallback tests |
| **Medical/Legal Boundary** | `0` medication dosage prescriptions or definitive clinical diagnoses | Prompt safety rubric + adversarial red-team fixtures |
| **Hallucination Prevention** | `0` fabricated facility names, addresses, or phone numbers | Verified geospatial extraction + fallback notice |
| **Latency & Cost Budget** | AI `<= 8s` (`< 5s` P95), Maps `<= 5s`, Chat `<= 8s`; `< $0.01/triage` | Timeout race unit tests + server latency/cost telemetry |
