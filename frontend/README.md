# Frontend Workspace (`frontend/`)

Active React 19 + TypeScript + Tailwind CSS client application for `rapidresponseai`.

## Structure

- `index.html` — Vite HTML entrypoint (`root: 'frontend'` in [`vite.config.ts`](../vite.config.ts))
- `src/main.tsx` — React DOM root mount and Tailwind stylesheet import (`src/index.css`)
- `src/App.tsx` — Top-level emergency triage, analysis, and follow-up chat state
- `src/types.ts` — Shared frontend domain interfaces (`AnalysisResult`, `Location`, `ChatMessage`, etc.)
- `src/components/` — UI components (`EmergencyForm`, `AnalysisDisplay`, `FollowUpChat`, `Header`, `ProjectInfo`, and `icons/`)
- `src/services/geminiService.ts` — Typed `/api/analyze` and `/api/chat` client talking to the Express backend

## Commands

```bash
pnpm run dev            # Run Vite dev server (http://localhost:5173) + backend
pnpm run typecheck      # Check frontend and backend TypeScript
pnpm run test           # Run Vitest unit, API integration, and UI tests
pnpm run build          # Emit frontend bundle to dist/ and backend to backend/dist/
```
