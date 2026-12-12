# Documentation Hub — Rapid Response AI

Welcome to the `rapidresponseai` documentation suite. Following single-source-of-truth documentation standards, each document owns **one concern**, stays concise, and links directly to source code instead of duplicating implementations.

| Document | Purpose | Owner | Update Trigger |
|---|---|---|---|
| [README.md](../README.md) | Project overview, local quickstart, Docker, and test commands | Maintainers | Setup, scripts, or user-facing features change |
| [PRODUCT.md](./PRODUCT.md) | Product scope, personas, capabilities, non-goals, and SLOs | Product Owner | New capabilities, KPIs, or safety boundaries |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System diagram, active runtime modules, and safety pipeline | Eng Lead | Routes, boundaries, or data flows change |
| [ROADMAP.md](./ROADMAP.md) | Delivery phases (Phase 1–4) and AI safety evaluation gates | Product / Eng | Milestone status or phase priorities change |
| [ADRs/](./ADRs/README.md) | Immutable Architecture & Safety Decision Records (`001`+) | Eng Lead | Major technical or safety trade-offs |
| [AGENTS.md](../AGENTS.md) | Authoritative engineering, Git, and AI-safety governance | Maintainers | Workflow, safety, or testing standards change |
| [CHANGELOG.md](../CHANGELOG.md) | Release history and `[Unreleased]` tracking | Maintainers | Every user-visible or operational PR |
| [SECURITY.md](../SECURITY.md) | Vulnerability disclosure and secret-handling policy | Maintainers | Security posture or reporting changes |

## Authoring Standards

- **No Code Dumps:** Reference canonical source paths (e.g., [`backend/src/schemas/validation.ts`](../backend/src/schemas/validation.ts), [`frontend/src/types.ts`](../frontend/src/types.ts)) instead of pasting schemas or workflows into Markdown.
- **Keep It Current:** Update affected docs in the same PR as code changes (see [`.agents/skills/repo-doc-sync/SKILL.md`](../.agents/skills/repo-doc-sync/SKILL.md) and [`.agents/skills/product-spec-hygiene/SKILL.md`](../.agents/skills/product-spec-hygiene/SKILL.md)).
