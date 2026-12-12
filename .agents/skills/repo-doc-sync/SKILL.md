---
name: repo-doc-sync
description: Synchronize README.md, docs/PRODUCT.md, docs/ARCHITECTURE.md, docs/ROADMAP.md, docs/ADRs/, CHANGELOG.md, and Google-style docstrings whenever features, APIs, safety rules, or infrastructure change.
---

# Repository Documentation & Google-Style Commenting

## Goal
Ensure documentation, ADRs, and inline rationale evolve atomically with code changes so `rapidresponseai` stays release-ready at every commit (enforcing Section 2 and Section 5 of `AGENTS.md`).

## Execution Steps
1. **Audit Diffs:** Inspect modified and staged files (`git diff`, `git status`) to identify:
   - New or changed API routes, Zod schemas, or deterministic safety/escalation rules
   - New or modified environment variables (`.env.example`)
   - Architecture, provider adapter, or container/Kubernetes changes
2. **Enforce Google-Style Docstrings & Why-Focused Comments:**
   - Every public module, class, interface, and function must include Google-style docstrings (`Args:`, `Returns:`, `Raises:` or equivalent JSDoc `@param`, `@returns`, `@throws` blocks).
   - Inline comments must explain *why* (safety thresholds, latency budgets, medical/legal boundary guards, fallback behavior), never *what* the syntax obviously does.
3. **Update Core Docs (Zero Code-Dump Rule — Link to Source Files):**
   - Update `README.md` (Setup, Env Vars, Quickstart, Roadmap) if user-facing behavior, scripts, or setup steps changed.
   - Update `docs/PRODUCT.md` and `docs/ROADMAP.md` if shipped capabilities, SLOs, or phase status changed (respecting `product-spec-hygiene` line caps).
   - Update `docs/ARCHITECTURE.md` if system boundaries, request flows, or safety pipelines changed.
   - Record major architectural or safety decisions in `docs/ADRs/NNN-<slug>.md` using the standard `Context`, `Decision`, `Consequences` structure and link it in `docs/ADRs/README.md`.
   - Add an entry under `[Unreleased]` in `CHANGELOG.md`.
4. **Enforce Standard File Naming:**
   - Top-level docs: `UPPER_SNAKE_CASE.md` (`PRODUCT.md`, `ARCHITECTURE.md`, `ROADMAP.md`).
   - ADRs, skill directories, and skill reference docs: `kebab-case` (`docs/ADRs/NNN-<slug>.md`, `references/<kebab-name>.md`).
   - Source modules: `PascalCase.tsx` for React components, `camelCase.{ts,mjs}` for services/server modules, and `<TargetName>.test.{tsx,ts,mjs}` for tests. Never use informal abbreviations.
5. **Verify:** Confirm all Markdown links, file paths, environment variable names, and `pnpm` CLI commands match the actual codebase and run `pnpm run build`.
