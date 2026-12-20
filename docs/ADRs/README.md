# Architecture Decision Records (ADRs)

This directory captures significant architectural, safety, and infrastructure decisions for `rapidresponseai`.

## Index

| ID | Title | Status | Date |
|---|---|---|---|
| [001](./001-server-side-ai-proxy.md) | Server-Side Express AI Proxy & Key Isolation | Accepted | 2026-05-30 |
| [002](./002-deterministic-safety-escalation.md) | Deterministic Emergency Escalation & Structured Output Enforcement | Accepted | 2026-12-12 |
| [003](./003-deferred-kubernetes-deployment.md) | Deferred Kubernetes Manifests (`infra/k8s/`) Until Phase 2+ | Accepted | 2026-12-12 |
| [004](./004-phase2-triage-safety-and-vitest.md) | Emergency Triage Safety Fallback, Validation, and Vitest Suite | Accepted | 2026-12-12 |
| [005](./005-enterprise-multi-tenant-access.md) | Multi-Tenant Enterprise Architecture & Zero-Public-Abuse Access Model | Accepted | 2026-12-20 |

---

## ADR Template

Create new records as `docs/ADRs/NNN-<kebab-slug>.md`:

```markdown
# ADR-NNN: <Title>

- **Status:** Proposed | Accepted | Superseded
- **Date:** YYYY-MM-DD
- **Owners:** <Authors>

## Context
What problem, constraint, or safety/architectural force motivates this decision?

## Decision
What concrete technical choice are we making?

## Consequences
What trade-offs, operational requirements, or follow-up work result from this decision?
```
