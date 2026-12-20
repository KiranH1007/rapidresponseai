# Documentation Hub — Rapid Response AI

Welcome to the `rapidresponseai` documentation suite. Following single-source-of-truth documentation standards, each document owns **one concern**, stays concise, and links directly to source code instead of duplicating implementations.

| Document | Purpose | Owner | Update Trigger |
|---|---|---|---|
| [README.md](../README.md) | Project overview, local quickstart, Docker, and test commands | Maintainers | Setup, scripts, or user-facing features change |
| [PRODUCT.md](./PRODUCT.md) | Product hypothesis, personas, capabilities, AI boundaries, non-goals, and SLOs | Product Owner | New capabilities, KPIs, or safety boundaries |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 3-layer access model, multi-tenant diagram, Drizzle data model, and API layout | Eng Lead | Routes, boundaries, schema, or data flows change |
| [SECURITY_ARCHITECTURE.md](./SECURITY_ARCHITECTURE.md) | Technical security controls (RBAC, `scrypt`, sessions, Pino PII, HMAC/SSRF, DPDP) | Security / Eng | Auth, crypto, logging, or container posture changes |
| [ROADMAP.md](./ROADMAP.md) | Delivery phases (Phase 1–5), pre-pilot follow-ups, and AI safety eval gates | Product / Eng | Milestone status or phase priorities change |
| [ADRs/](./ADRs/README.md) | Immutable Architecture & Safety Decision Records (`001`+) | Eng Lead | Major technical or safety trade-offs |
| [AGENTS.md](../AGENTS.md) | Authoritative engineering, Git, and AI-safety governance | Maintainers | Workflow, safety, or testing standards change |
| [CHANGELOG.md](../CHANGELOG.md) | Release history and `[Unreleased]` tracking | Maintainers | Every user-visible or operational PR |
| [SECURITY.md](../SECURITY.md) | External vulnerability disclosure policy, scope, and response SLAs | Maintainers | Reporting channels or SLA changes |

## Authoring Standards

- **No Code Dumps:** Reference canonical source paths (e.g., [`backend/src/schemas/validation.ts`](../backend/src/schemas/validation.ts), [`backend/src/db/schema.ts`](../backend/src/db/schema.ts)) instead of pasting schemas or workflows into Markdown.
- **Keep It Current:** Update affected docs in the same PR as code changes (see [`.agents/skills/repo-doc-sync/SKILL.md`](../.agents/skills/repo-doc-sync/SKILL.md) and [`.agents/skills/product-spec-hygiene/SKILL.md`](../.agents/skills/product-spec-hygiene/SKILL.md)).
