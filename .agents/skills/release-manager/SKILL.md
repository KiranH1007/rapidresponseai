---
name: release-manager
description: Prepare and execute a clean GitHub release for rapidresponseai using Conventional Commits, semantic versioning, CHANGELOG.md updates, and annotated git tags.
---

# Release & Changelog Automation

## Goal
Ship traceable, production-grade GitHub releases with zero manual bookkeeping and full alignment with `AGENTS.md` and `CONTRIBUTING.md`.

## Execution Steps
1. **Pre-Flight Gate:**
   - Ensure the working tree is clean (`git status --porcelain` is empty) and you are on an up-to-date `main` (or release) branch.
   - Run verification checks (`pnpm install --frozen-lockfile`, `pnpm run build`, and `pnpm test --if-present`). Abort immediately if any check fails.
2. **Determine SemVer Bump:** Inspect commits since the latest git tag (`git log $(git describe --tags --abbrev=0)..HEAD --oneline`):
   - `BREAKING CHANGE` or `<type>!:` -> Major (`vX.0.0`)
   - `feat:` -> Minor (`v0.X.0`)
   - `fix:`, `perf:`, `docs:`, `infra:`, `test:`, `chore:` -> Patch (`v0.0.X`)
3. **Update `CHANGELOG.md`:**
   - Move `[Unreleased]` items into a new `[X.Y.Z] — YYYY-MM-DD` section grouped under `Added`, `Changed`, `Fixed`, and `Security`.
   - Keep an empty `## [Unreleased]` header at the top.
   - Bump `version` in `package.json` if releasing a new package version.
4. **Tag & Push:**
   - Commit the release prep using Conventional Commits: `chore(release): prepare vX.Y.Z`.
   - Create an annotated tag: `git tag -a vX.Y.Z -m "Release vX.Y.Z"`.
   - Push commit and tag, then verify `.github/workflows/ci.yml` and `.github/workflows/release.yml` pass.
