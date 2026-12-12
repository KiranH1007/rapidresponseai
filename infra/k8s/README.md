# Kubernetes Manifests (Deferred / Placeholder)

> **Status:** Intentionally deferred for Phase 2+. All YAML manifest files in this directory are **empty placeholders** and are **NOT** used by local development or `.github/workflows/ci.yml`.

## Rationale
Setting up and operating a Kubernetes cluster adds unnecessary friction during Phase 1–2 application development. Until container orchestration is explicitly enabled (see [`docs/ADRs/003-deferred-kubernetes-deployment.md`](../../docs/ADRs/003-deferred-kubernetes-deployment.md)):
- Local development uses `pnpm run dev`
- Containerized runs use the root [`Dockerfile`](../../Dockerfile) (e.g., Docker / Google Cloud Run)
- CI (`.github/workflows/ci.yml`) does **not** run `kubectl` or deploy to Kubernetes

## Planned Manifests (When Activated)
- `namespace.yaml` — Dedicated namespace isolation
- `deployment.yaml` — Stateless deployment with non-root `securityContext`, resource requests/limits, and `/api/health` probes
- `service.yaml` — ClusterIP / LoadBalancer service definition
- `configmap.yaml` — Non-sensitive runtime configuration
- `hpa.yaml` — HorizontalPodAutoscaler for traffic spikes
- `kustomization.yaml` — Kustomize entrypoint validated via `.agents/skills/k8s-deploy-guard/SKILL.md`
