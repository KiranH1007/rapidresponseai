# Backend Workspace (`backend/`)

Active strict TypeScript Express backend service for `rapidresponseai`.

## Structure

- `tsconfig.json` — Strict `NodeNext` TypeScript build targeting `backend/dist/`
- `src/server.ts` — HTTP server entrypoint and graceful `SIGTERM`/`SIGINT` shutdown
- `src/app.ts` — Testable Express factory (`/api/health`, `/api/analyze`, `/api/chat`)
- `src/schemas/validation.ts` — Runtime Zod request and AI response schemas
- `src/services/triageRules.ts` — Deterministic safety fallback, regional emergency numbers, and timeout guard
- `src/services/aiService.ts` — Model-agnostic `AIProvider` port and `GeminiProvider` adapter
- `src/middleware/index.ts` — Pino PII-redacted logger, correlation ID, rate limiter, and global error handler
- `src/types/triage.ts` — Shared backend domain and provider interfaces

## Commands

```bash
pnpm run typecheck      # Check frontend and backend TypeScript
pnpm run build:backend  # Compile backend/src -> backend/dist
pnpm run server         # Compile and run Node backend server
pnpm run test           # Run Vitest unit, API integration, and UI tests
```
