# ADR-001: Server-Side Express AI Proxy & Key Isolation

- **Status:** Accepted
- **Date:** 2026-05-30
- **Owners:** `@KiranH1007`

## Context
Early prototypes of Rapid Response AI invoked the Gemini SDK directly from the browser bundle (`VITE_API_KEY`), which risked leaking API credentials in client-side JavaScript assets and prevented server-side rate limiting, request validation, and structured logging.

## Decision
Route all AI inference and geospatial grounding calls through a stateless Express backend (`server.mjs` + `server/aiService.mjs`) exposing `/api/analyze`, `/api/chat`, and `/api/health`. Keep `GEMINI_API_KEY` strictly on the server via environment variables or a cloud secret manager.

## Consequences
- **Positive:** Eliminates client-side secret exposure; enables Zod schema validation, Pino correlation-ID logging, Helmet security headers, restricted CORS, and IP rate limiting (`30 req/min`).
- **Positive:** Establishes an `aiService` provider abstraction boundary for future multi-provider support.
- **Trade-off:** Requires running both the backend API server and static/Vite frontend (handled via `pnpm run dev` locally and multi-stage `Dockerfile` in production).
