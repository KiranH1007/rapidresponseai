# Backend Workspace (`backend/`)

Active strict TypeScript Express + Drizzle ORM backend service for `rapidresponseai`.

## Structure

- `tsconfig.json` — Strict `NodeNext` TypeScript build targeting `backend/dist/`
- `src/server.ts` — HTTP server entrypoint, enterprise bootstrap wiring, and graceful `SIGTERM`/`SIGINT` shutdown
- `src/app.ts` — Testable Express factory (`GET /api/health` with dynamic version, `/api/analyze`, `/api/chat`, `/api/auth` rate limiting, and enterprise route mount hooks)
- `src/enterpriseBootstrap.ts` — Composes PostgreSQL/Drizzle (or in-memory fallback), auth guards, console delivery ports, SOP/webhook services, and all 9 enterprise routers
- `src/db/` — Drizzle ORM schema (12 tenant-isolated tables), bounded `pg.Pool` client, SQL migration (`0000_enterprise_init.sql`), repository port, Drizzle & in-memory implementations
- `src/auth/` — `scrypt` password/PIN hashing, SHA-256 HTTP-only sessions, rotating HMAC Shift QR + 4-digit PIN + Haversine geofence verifier, RBAC/tenant guards, pluggable OTP/email/SSO adapters
- `src/routes/` — Express routers for `auth`, `orgs`, `sites`, `users`, `kiosks`, `allowlist`, `incidents`, `sops`, and `webhooks`
- `src/schemas/validation.ts` — Runtime Zod request and AI response schemas
- `src/services/triageRules.ts` — Deterministic safety escalation/fallback (EN + Hindi/Devanagari + Hinglish lexicons), regional emergency numbers, and timeout guard
- `src/services/aiService.ts` — `AIProvider` port, `GeminiProvider`, `OpenAICompatibleProvider`, and circuit-breaker `FailoverAIProvider`
- `src/services/sopService.ts` — Tenant-scoped SOP CRUD, hazard lookup port, and bounded JSON/Markdown import
- `src/services/webhookService.ts` — HMAC-SHA256 outbound webhooks, `AES-256-GCM` URL encryption, SSRF guards, retry/timeout, Slack/Teams/Generic formatters
- `src/middleware/index.ts` — Pino PII-redacted logger (`image`/`audio`/`description`/`location`/`password`/`pin`/`otp`/`phone`/`token`), correlation ID, API & auth rate limiters, global error handler
- `src/types/` — Shared domain & integration port contracts (`triage.ts`, `enterprise.ts`)

## Commands

```bash
pnpm run typecheck      # Check frontend and backend TypeScript
pnpm run build:backend  # Compile backend/src -> backend/dist
pnpm run server         # Compile and run Node backend server
pnpm run test           # Run Vitest unit, API integration, safety eval, and UI tests
```
