---
name: k8s-deploy-guard
description: Generate, validate, and harden Dockerfiles, health probes, CI/CD pipelines, and Kubernetes manifests (when infra/k8s/ is active) before cluster deployment.
---

# Production Kubernetes & Container Guardrails

## Goal
Guarantee zero-downtime, secure container and Kubernetes deployments with strict resource, security, and health boundaries.

> **Phase 1 Status Note:** In Phase 1, `infra/k8s/` contains empty placeholder manifests by design and is **not** wired into `.github/workflows/ci.yml`. Apply Kubernetes manifest steps only when activating `infra/k8s/` in Phase 2+, while enforcing container guardrails on `Dockerfile` immediately.

## Constraints
- Never use `:latest` image tags in production manifests; pin immutable SHA digests or explicit SemVer tags.
- Never commit secrets or `.env` files; inject `GEMINI_API_KEY` and runtime credentials via `ExternalSecret`, Cloud Secret Manager, or Kubernetes `Secret` references.
- Never bake API keys into frontend build stages (`Vite` / `dist/`).

## Execution Steps
1. **Multi-Stage Dockerfiles:**
   - Use minimal non-root base images (`node:20-alpine` or `distroless`), pinned dependencies (`pnpm install --frozen-lockfile`), and `.dockerignore`.
   - Run the production process as a non-root user (`USER node`).
2. **Manifest Hardening (`infra/k8s/` — once activated):**
   - Define `resources.requests` and `resources.limits` (CPU and Memory) on every container.
   - Configure `livenessProbe`, `readinessProbe`, and `startupProbe` against `/api/health`.
   - Set `securityContext` (`runAsNonRoot: true`, `readOnlyRootFilesystem: true`, `allowPrivilegeEscalation: false`, drop `ALL` capabilities).
   - Add `HorizontalPodAutoscaler` (HPA) and `PodDisruptionBudget` (PDB) for stateless API pods.
3. **Dry-Run Validation:**
   - If `infra/k8s/` has active non-empty manifests and `kubectl` is available, run `kubectl apply --dry-run=client -k infra/k8s/` and fix all warnings before completing the task.
   - If `infra/k8s/` only contains Phase 1 empty placeholders, skip `kubectl` dry-run and validate `Dockerfile` and `.github/workflows/` syntax instead.
