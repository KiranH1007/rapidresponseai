# Frontend Workspace (`frontend/`)

Active React 19 + TypeScript + Tailwind CSS client application for `rapidresponseai`.

## Structure

- `index.html` — Vite HTML entrypoint (`root: 'frontend'` in [`vite.config.ts`](../vite.config.ts))
- `src/main.tsx` — React DOM root mount and Tailwind stylesheet import (`src/index.css`)
- `src/App.tsx` — Active root triage & EHS control room shell with header **Enterprise** toggle mounting `EnterpriseShell`
- `src/pages/` — App-only enterprise screens: `EnterpriseShell`, `LoginPage`, `SetupWizardPage`, `AdminConsolePage` (users/roles, BYOD allowlist, rotating Shift QR+PIN, shared kiosks, SOPs, webhooks), and `WorkerIntakePage`
- `src/i18n/` — Zero-dependency `EN | हिन्दी` UI translation context (`LanguageContext.tsx`, `translations.ts`) defaulting to English with `localStorage` persistence
- `src/components/` — `EmergencyForm`, `AnalysisDisplay`, `FollowUpChat`, `EhsControlRoom` (computed latency/cost KPIs), `LifeSafetyBanner` (offline `tel:112/911/999/000`), `Header`, `ProjectInfo`, and `icons/`
- `src/services/` — `geminiService.ts` (`/api/analyze`, `/api/chat`) and `enterpriseApi.ts` (timeout-bounded HTTP-only cookie client for all enterprise routes)
- `src/types.ts` & `src/types/enterprise.ts` — Shared frontend triage and enterprise contract types
- `src/utils/incidentReport.ts` — Markdown EHS incident report export helper

## Commands

```bash
pnpm run dev            # Run Vite dev server (http://localhost:5173) + backend
pnpm run typecheck      # Check frontend and backend TypeScript
pnpm run test           # Run Vitest unit, API integration, and UI tests
pnpm run build          # Emit frontend bundle to dist/ and backend to backend/dist/
```
