---
name: product-spec-hygiene
description: Maintain lean, industry-standard product specs, roadmaps, and RFCs in docs/ without spec bloat, stale status tables, or code-dump duplication. Use when scoping new phases, reviewing docs/ structure, or acting as a Technical Product Owner.
---

# Product & Technical Spec Hygiene

## Goal
Keep `rapidresponseai` documentation crisp, scannable, and strictly aligned with implemented reality—preventing multi-thousand-line AI-generated PRDs/TDDs that drift from code.

## 1. Canonical `docs/` Ownership (Single Source of Truth)
| File | Owns | Soft Line Cap |
|---|---|---|
| `docs/README.md` | Navigation index and doc ownership | `<= 40` lines |
| `docs/PRODUCT.md` | Mission, safety boundary, personas, shipped capabilities, non-goals, SLOs | `<= 150` lines |
| `docs/ARCHITECTURE.md` | System diagram, runtime modules, safety/latency pipeline | `<= 150` lines |
| `docs/ROADMAP.md` | Phased delivery plan and AI safety evaluation gates | `<= 120` lines |
| `docs/ADRs/NNN-*.md` | Point-in-time architectural & safety decisions (`Context / Decision / Consequences`) | `<= 100` lines |

## 2. Non-Negotiable Doc Rules
1. **Zero Code-Dump Duplication:** Never paste full TypeScript types, Zod schemas, Dockerfiles, or GitHub Actions YAML into `docs/`. Link directly to canonical files (e.g., `backend/src/schemas/validation.ts`, `frontend/src/types.ts`, `.github/workflows/ci.yml`).
2. **Truthful Status Only:** Reconcile `✅ Shipped` vs `🔜 Next` vs `🗓️ Planned` tables against actual code and `CHANGELOG.md` before every merge.
3. **No Empty Template Clutter:** Do not commit placeholder `EVAL-XXX` or `DEC-XXX` stubs. Create an ADR only when a real decision is accepted.
4. **Standard Naming Only:** Name all new skill directories, RFCs, ADRs, and reference docs in clear `kebab-case` (e.g., `rfc-template.md`, `005-modular-backend.md`)—never casual abbreviations or ad-hoc `UPPER_SNAKE_CASE` inside `references/`.
5. **Safety Gate Check:** Every new product feature spec must explicitly state:
   - End-to-end latency budget & timeout fallback behavior
   - Deterministic safety/escalation impact (no LLM-only reliance for `Critical` incidents)
   - Privacy impact (stateless/no PII persistence)

## 3. Reusable Feature & Phase RFC Template
Use [`references/rfc-template.md`](./references/rfc-template.md) whenever kicking off a new phase, RFC, or quarterly repository review so product specs stay under cap and PR-ready.
