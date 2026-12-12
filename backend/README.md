# Backend Workspace (Phase 3 Migration Target)

This directory is the Phase 3 target home for the modularized Express/TypeScript backend service.

> **Current Active Runtime:** Prior to Phase 3 modularization (see [`docs/ROADMAP.md`](../docs/ROADMAP.md)), the active production backend runs from the repository root:
> - [`server.mjs`](../server.mjs)
> - [`server/app.mjs`](../server/app.mjs)
> - [`server/triageRules.mjs`](../server/triageRules.mjs)
> - [`server/aiService.mjs`](../server/aiService.mjs)
> - [`server/middleware.mjs`](../server/middleware.mjs)
> - [`server/validation.mjs`](../server/validation.mjs)

## Planned Phase 3 Structure
- `src/` — Modular Express app, config, Zod validators, safety escalation engine, AI/Geo provider adapters, routes, and controllers
- `tests/` — Unit, integration, and safety-evaluation test suites

See [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) and [`AGENTS.md`](../AGENTS.md) before adding code here.
