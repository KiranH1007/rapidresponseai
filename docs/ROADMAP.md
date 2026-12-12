# Delivery Roadmap & Safety Evaluations — Rapid Response AI

> **Related:** [Docs Hub](./README.md) · [Product Spec](./PRODUCT.md) · [Architecture](./ARCHITECTURE.md) · [ADRs](./ADRs/README.md)

## 1. Phased Execution Plan

| Phase | Focus | Status | Exit Criteria |
|---|---|---|---|
| **Phase 1: Governance & Baseline** | `AGENTS.md`, `.agents/skills/`, CI/Release pipelines, Helmet/CORS/Zod/Pino baseline, Phase 2 directory scaffolds | ✅ Complete | Protected PR workflow, CI passing, ADRs `001–003` accepted |
| **Phase 2: Safety Triage & Testing** | `server/triageRules.mjs` deterministic escalation/fallback, bounded timeouts (`8s`/`5s`/`8s`), quick-select UX, Vitest suite | ✅ Complete | 34 Vitest/Supertest/RTL tests passing, ADR `004` accepted |
| **Phase 3: Modularization & Safety Evals** | Migrate root runtime into modular `backend/` & `frontend/` TS workspaces, golden safety evaluation dataset, latency/SLO telemetry | 🔜 Next | `pnpm run build` & tests run cleanly from modular layout; golden safety eval >= 95% critical recall |
| **Phase 4: Resilience & Kubernetes** | Secondary AI provider adapter/failover behind `aiService`, activate `infra/k8s/` via `k8s-deploy-guard`, production SLO alerting | 🗓️ Planned | Zero-downtime K8s readiness/liveness probes, multi-provider failover verified |

---

## 2. Phase 3 Priorities (Next Up)

1. **Strangler-Fig Modularization:** Move `server.mjs` + `server/` into `backend/` (strict TypeScript + provider port/adapter) and root React UI into `frontend/` without breaking `Dockerfile` or CI.
2. **Golden Safety Evaluation Dataset:** Curate a deterministic evaluation fixture set (cardiac arrest, severe bleeding, active fire, minor sprain, ambiguous/low-confidence, prompt injection) run in CI against mock/live evaluators.
3. **Observability Hardening:** Emit structured P50/P95 stage latency fields (`validationMs`, `aiMs`, `groundingMs`, `fallbackUsed`) in Pino logs for SLO tracking.

---

## 3. AI Safety Evaluation Gate Criteria

Any model swap, prompt change, or escalation-rule update must pass these release gates before merge:

| Evaluation Dimension | Gate Threshold | Verification Method |
|---|---|---|
| **Critical Escalation Recall** | `100%` on critical trauma, cardiac, and fire cases | Automated Vitest safety assertions (`tests/server/triageRules.test.mjs`) |
| **Structured JSON Validity** | `100%` pass against `aiAnalysisResponseSchema` | Zod runtime validation + malformed-response fallback tests |
| **Medical/Legal Boundary** | `0` medication dosage prescriptions or definitive diagnoses | Prompt safety rubric + golden output review |
| **Hallucination Prevention** | `0` fabricated facility names, addresses, or phone numbers | Grounded-only Maps extraction + fallback notice |
| **Latency Budget** | AI `<= 8s`, Maps `<= 5s`, Chat `<= 8s` hard caps | Timeout race unit tests + server latency logging |
