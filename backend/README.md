# Backend Workspace (Phase 2 Migration Target)

This directory is the Phase 2 target home for the modularized Express/TypeScript backend service.

> **Current Active Runtime:** While Phase 1 governance is active and before Phase 2 migration begins, the active production backend runs from the repository root:
> - [`server.mjs`](../server.mjs)
> - [`server/aiService.mjs`](../server/aiService.mjs)
> - [`server/middleware.mjs`](../server/middleware.mjs)
> - [`server/validation.mjs`](../server/validation.mjs)

## Planned Phase 2 Structure
- `src/` — Modular Express app, config, Zod validators, safety escalation engine, AI/Geo provider adapters, routes, and controllers
- `tests/` — Unit, integration, and safety-evaluation test suites

See [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) and [`AGENTS.md`](../AGENTS.md) before adding code here.
