# ADR-002: Deterministic Emergency Escalation & Structured Output Enforcement

- **Status:** Accepted (implemented in [ADR-004](./004-phase2-triage-safety-and-vitest.md))
- **Date:** 2026-12-12
- **Owners:** `@KiranH1007`

## Context
Probabilistic LLMs can occasionally misformat JSON, omit urgent call-emergency-services prompts, exceed acceptable latency during secondary tool calls, or phrase first-aid tips like clinical diagnoses. In emergency triage, those failure modes create direct user safety and liability risks.

## Decision
1. Enforce strict provider `responseSchema` plus server-side Zod validation for all structured triage responses (`severity`, `summary`, `actionList`, `resourceType`).
2. Add a deterministic emergency-services escalation layer in Phase 2 that checks critical trauma/fire/cardiac/threat triggers and `Critical`/`Severe` classifications to unconditionally surface local emergency numbers (`112`, `911`, `999`, `108`, etc.) independent of LLM phrasing.
3. Enforce strict latency budgets (`< 5s` triage P95) and non-blocking degradation for geospatial enrichment.
4. Require informational bystander disclaimers and prohibit fabricated medical/legal claims or ungrounded facility links.

## Consequences
- **Positive:** Critical calls-to-action remain reliable even under partial model or network degradation.
- **Positive:** Enables deterministic unit and safety-evaluation testing alongside LLM eval datasets.
- **Trade-off:** Requires maintaining deterministic escalation rules and a verified country-to-emergency-number mapping table.
