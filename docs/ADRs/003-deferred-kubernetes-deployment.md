# ADR-003: Deferred Kubernetes Manifests (`infra/k8s/`) Until Phase 2+

- **Status:** Accepted
- **Date:** 2026-12-12
- **Owners:** `@KiranH1007`

## Context
While long-term production architecture targets Kubernetes (`infra/k8s/`), requiring local Kubernetes tooling (`minikube`, `kind`, `kubectl`, `kustomize`) or cluster deployment steps during Phase 1 governance and early Phase 2 feature work adds setup complexity without immediate value—especially when Docker and Cloud Run already provide a working deployment path.

## Decision
Scaffold `infra/k8s/` with empty placeholder YAML files and documentation (`infra/k8s/README.md`) during Phase 1, and explicitly **exclude** Kubernetes validation/deployment from `.github/workflows/ci.yml` and local development workflows until Phase 2+ infrastructure activation.

## Consequences
- **Positive:** Contributors and CI pipelines can build, test, and run the application immediately with Node 20 and `pnpm` (or Docker) without cluster dependencies.
- **Positive:** Preserves a clean target directory structure and hardened deployment contract in `.agents/skills/k8s-deploy-guard/SKILL.md` for when Kubernetes rollout begins.
- **Trade-off:** Kubernetes manifests must be populated and validated with `kubectl apply --dry-run=client -k infra/k8s/` before any cluster deployment.
