# ADR-004: Emergency Triage Safety Fallback, Validation, and Vitest Suite

- **Status:** Accepted
- **Date:** 2026-12-12
- **Owners:** `@KiranH1007`
- **Phase:** Phase 2 (Test, Observe & Triage Safety Hardening)

## Context

Rapid Response AI assists users during high-stress emergencies using a React 19 + TypeScript frontend and a Node.js/Express backend calling Google Gemini (`gemini-2.5-flash`) with Google Maps grounding. Relying directly on unvalidated LLM calls poses three production risks:

1. **Latency & Availability:** Multimodal Gemini requests or Maps grounding can stall or fail under mobile network congestion or provider outages, leaving panicked users on a spinner or error screen.
2. **Schema Drift / Malformed JSON:** Even with `responseSchema`, LLMs can occasionally return malformed JSON or omit critical safety warnings.
3. **Privacy & Testability:** Logging raw incident descriptions, exact GPS coordinates, or base64 scene images creates PII exposure, and coupling routes directly to `app.listen()` prevents fast in-process integration testing.

## Decision

1. **Express App Factory (`server/app.mjs`):** Decouple Express route wiring (`createApp`) from server startup (`server.mjs`) so `supertest` integration tests run in-process with injectable mock AI providers.
2. **Strict Zod Contract (`server/validation.mjs`):** Enforce Zod validation on both request payloads and parsed LLM outputs (`aiAnalysisResponseSchema`), adding a required `doNotDo` ("What NOT to Do") warning array alongside `severity`, `summary`, `actionList`, and `resourceType`.
3. **Bounded Timeouts & Deterministic Fallback (`server/triageRules.mjs`):**
   - Bound AI triage analysis to **8,000 ms**, Google Maps grounding to **5,000 ms**, and follow-up chat to **8,000 ms** using `withTimeout` (clearing timers in `finally`).
   - On timeout, initialization failure, or schema validation failure, fall back immediately to `buildDeterministicFallback`, returning keyword-matched critical/severe actions, `doNotDo` warnings, local `emergencyNumber` (`112`/`911`/`999`/`000`), and `isFallback: true`.
4. **PII-Redacted Telemetry (`server/middleware.mjs`):** Configure Pino `redact` for `req.body.image`, `req.body.description`, and auth headers, logging only correlation IDs, boolean flags, lengths, severity, and latency.
5. **Vitest Unified Runner (`vitest.config.ts`):** Standardize backend unit/integration tests (`supertest`) and React component tests (`@testing-library/react` + `jsdom`) on Vitest.

## Consequences

- **Positive:** Users always receive actionable stabilization steps, "What NOT to Do" warnings, and one-tap `tel:` emergency triggers even when the LLM times out or `GEMINI_API_KEY` is absent; tests run deterministically offline in seconds.
- **Trade-offs:** 8-second timeouts mean very slow large-image analyses may occasionally trigger the deterministic fallback instead of waiting longer; keyword-based fallback rules cannot replace live multimodal visual reasoning, so the UI clearly surfaces a `Safety Fallback Mode Active` banner whenever fallback rules are used.
- **Implementation Note:** Single-container packaging of `server.mjs` + `server/` + Vite `dist/` is active in [`Dockerfile`](../../Dockerfile) (default port `3000`, configurable via `PORT` for Cloud Run).
