# AGENTS.md — Rapid Response AI Engineering & Safety Governance

> **Scope:** This file is the authoritative engineering contract for human contributors and AI coding agents working on `rapidresponseai`. Every change—feature, bug fix, refactor, test, or infrastructure update—must comply with these standards.

---

## 1. Repository Context & Phased Layout

`rapidresponseai` is a multimodal emergency triage assistant (text, voice, images, and GPS coordinates) built with React, TypeScript, Vite, Tailwind CSS, Express, Zod, Pino, and Google Gemini.

- **Current Active Runtime:**
  - Backend entry & modules: `backend/src/` (`server.ts`, `app.ts`, `enterpriseBootstrap.ts`, `db/`, `auth/`, `routes/`, `schemas/validation.ts`, `services/{triageRules,aiService,sopService,webhookService}.ts`, `middleware/index.ts`, `types/{triage,enterprise}.ts`) compiled to `backend/dist/`
  - Frontend entry & modules: `frontend/index.html`, `frontend/src/` (`App.tsx`, `main.tsx`, `index.css`, `types.ts`, `types/enterprise.ts`, `pages/`, `components/`, `services/{geminiService,enterpriseApi}.ts`, `utils/`) compiled to `dist/`
  - Containerization & Local Stack: `Dockerfile` (multi-stage Node 20 Alpine + `tini` + non-root `USER node` + `pnpm`), `docker-compose.yml` (`postgres:16-alpine` + hardened app), `.env.example`
- **Deferred Infrastructure Directory:**
  - `infra/k8s/` — Kubernetes manifests (**currently empty/deferred**; do not wire into CI or require local cluster tooling until activated)
- **Do not break the active build:** `pnpm run build` (`tsc && vite build && tsc -p backend/tsconfig.json`) and `pnpm run server` must remain operational during all incremental migrations.

---

## 2. Code Style & Documentation Standards

1. **Google-Style Docstrings (Mandatory):**
   - Every public module, class, interface, and function must have a Google-style docstring (`Args:`, `Returns:`, `Raises:` in Python/JSDoc-formatted equivalents in TS/JS with clear parameter, return, and error contracts).
   - Keep docstrings accurate whenever signatures, schemas, or side effects change.
2. **"Why-Focused" Inline Comments:**
   - Explain *why* a decision, threshold, safety guard, timeout, or ordering invariant exists—never *what* obvious syntax does.
   - Example (good): `// Cap payload at 50 MB to reject oversized camera RAW uploads before base64 decoding.`
   - Example (bad): `// Set limit to 50mb.`
3. **Strict Typing & Validation:**
   - TypeScript strictness: avoid `any`; define explicit interfaces in shared types and validate all external/API boundaries at runtime with Zod.
   - Never trust client-supplied severity, triage flags, or unvalidated AI output.
4. **Clean, Modular Architecture:**
   - Keep functions single-purpose with shallow nesting and early returns.
   - Isolate AI provider SDK calls behind an adapter/service boundary (`backend/src/services/aiService.ts`) so models can be swapped or tested deterministically.
5. **Security Hygiene:**
   - Never hardcode secrets or commit `.env` files. API keys (`GEMINI_API_KEY`, etc.) must only be read server-side via environment variables or a secret manager.
   - Never expose raw stack traces, internal paths, or upstream SDK errors in HTTP responses.
6. **File & Directory Naming Conventions (Mandatory):**
   - Avoid casual abbreviations (`PM`, `tmp`, `misc`, `prompt`) in file or directory names.
   - **Root & Top-Level Governance Docs:** `UPPER_SNAKE_CASE.md` (`README.md`, `PRODUCT.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `CHANGELOG.md`).
   - **ADRs, Skills & Skill References:** `kebab-case` (`docs/ADRs/NNN-<kebab-slug>.md`, `.agents/skills/<skill-name>/SKILL.md`, `references/<kebab-name>.md`).
   - **React Components:** `PascalCase.tsx` (`EmergencyForm.tsx`); **Services/Server Modules:** `camelCase.{ts,mjs}` (`triageRules.ts`, `geminiService.ts`); **Tests:** `<TargetName>.test.{tsx,ts,mjs}`.

---

## 3. Git, Commit & PR Workflow

1. **Branching Model:**
   - Branch off `main` for all work. **Agents must never push directly to `main`** (the `protect-main` branch ruleset blocks direct pushes and requires pull requests).
   - Agents must always create a `feat/<slug>` or `fix/<slug>` branch off `main` (other allowed prefixes for non-feature/fix work: `docs/<slug>`, `infra/<slug>`, `test/<slug>`, `refactor/<slug>`, `chore/<slug>`; optional ticket prefix: `<type>/<issue-or-ticket>-<short-kebab-description>`).
2. **Conventional Commits (Enforced):**
   - Format: `<type>(<scope>): <subject>` (or `<type>: <subject>`).
   - Required primary types: `feat:`, `fix:`, `docs:`, `infra:`, `test:` (also permitted: `refactor:`, `perf:`, `ci:`, `chore:`, `revert:`).
   - **Subject:** Imperative mood, lowercase/concise, **max 50 characters**, no trailing period.
   - **Body:** Blank line after subject, wrap at **72 characters**, explain *what* changed and *why*.
   - **Footer:** Reference issues/PRs (e.g., `Refs: #12` or `Fixes #12`) and `BREAKING CHANGE:` when applicable.
3. **Pull Request Workflow:**
   - Always open a pull request targeting `main` using `gh pr create` instead of pushing directly to `main`.
   - Complete `.github/PULL_REQUEST_TEMPLATE.md` on every PR targeting `main`.
   - Ensure CI (`.github/workflows/ci.yml`) passes before requesting review.
   - Update `CHANGELOG.md` under `[Unreleased]` for user-visible or operational changes.

---

## 4. Safety-First AI Engineering Rules (Non-Negotiable)

Because `rapidresponseai` operates in high-stress accident and emergency scenarios, safety engineering overrides feature velocity:

1. **Strict Latency Budgets & Bounded Fallbacks:**
   - **Triage endpoint (`POST /api/analyze`):** Target `< 5,000 ms` end-to-end (P95). Enforce explicit upstream AI and geolocation timeouts so requests never hang indefinitely.
   - **Follow-up chat (`POST /api/chat`):** Target `< 2,000 ms` to initial response/first token.
   - **Graceful Degradation:** If secondary enrichment (e.g., Google Maps resource discovery) fails or times out, the primary triage guidance and emergency contact escalation **must still return** with a clear fallback notice.
2. **Structured JSON Outputs:**
   - Primary incident analysis must enforce a strict provider `responseSchema` **and** server-side Zod validation (`severity`, `summary`, `actionList`, `resourceType`, plus escalation metadata).
   - Safely parse and validate model output; malformed JSON or schema violations must never crash the server or render unparsed raw text as structured triage.
3. **Deterministic Emergency-Services Escalation:**
   - Life-threatening emergencies (e.g., `Critical` severity, cardiac arrest / unresponsive / not breathing, severe bleeding/trauma, active fire/explosion/smoke entrapment, active violence) **must trigger an immediate, deterministic emergency-services escalation prompt** (e.g., prominent `Call 112` / `Call 911` / `Call 999` / `Call 108` CTA resolved deterministically from geolocation, with `112 / 911` fallback).
   - Never rely solely on probabilistic LLM wording to tell the user to call emergency services. Deterministic rule checks on both user input/triage output and severity classification must enforce escalation in code.
4. **Zero Hallucinated Medical or Legal Claims:**
   - Frame all guidance strictly as **informational first-response bystander guidance**, never medical diagnosis, clinical treatment orders, medication/dosage prescriptions, or legal advice.
   - Never fabricate hospital names, addresses, phone numbers, travel times, or URLs. Nearby emergency facilities must come exclusively from grounded geospatial responses or verified lookup tables.
   - When confidence is low or inputs are ambiguous, instruct the user to prioritize personal safety and contact local emergency services immediately.

---

## 5. Mandatory Definition of Done (Tests + Docs Gate)

**No code change is complete until BOTH tests and documentation are updated and verified:**

1. **Tests:**
   - Every new feature, bug fix, or safety rule must include or update corresponding automated tests (unit, API integration, component, or safety evaluation cases) once the test runner is active, and all existing checks (`pnpm run build`, typechecks, linters, tests) must pass after the final edit.
2. **Documentation:**
   - Update affected documentation atomically in the same branch/PR:
     - Google-style docstrings and why-focused comments in touched files
     - `README.md` (if setup, env vars, scripts, or user-facing behavior changed)
     - `docs/ARCHITECTURE.md`, `docs/SECURITY_ARCHITECTURE.md`, `docs/PRODUCT.md`, `docs/ROADMAP.md`, and/or `docs/ADRs/NNN-<slug>.md` (if architecture, security, product scope, data flow, or key technical decisions changed)
     - `CHANGELOG.md` under `[Unreleased]`
3. **Verification:**
   - Run verification commands after your final edit and report exact observed outputs—never claim unverified passes.

---

## 6. Reusable Agent Skills

Project skills live in `.agents/skills/`:
- [`repo-doc-sync`](.agents/skills/repo-doc-sync/SKILL.md) — Synchronize docs, ADRs, and Google-style docstrings with code diffs.
- [`product-spec-hygiene`](.agents/skills/product-spec-hygiene/SKILL.md) — Keep product specs, roadmaps, and RFC prompts lean and aligned with implemented code.
- [`release-manager`](.agents/skills/release-manager/SKILL.md) — SemVer bump, `CHANGELOG.md` release prep, and annotated git tagging.
- [`k8s-deploy-guard`](.agents/skills/k8s-deploy-guard/SKILL.md) — Hardened container & Kubernetes validation (deferred until `infra/k8s/` activation).
