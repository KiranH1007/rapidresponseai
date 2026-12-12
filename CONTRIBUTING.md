# Contributing to Rapid Response AI

Thank you for contributing to `rapidresponseai`! Because this project assists users during high-stress emergency situations, we enforce strict engineering, safety, testing, and documentation standards.

All contributors and AI coding agents must read and follow [`AGENTS.md`](./AGENTS.md) alongside this guide.

## 1. Branch Naming Strategy
All development happens on feature branches created off `main`. Never commit directly to `main`.

**Format:** `<type>/<issue-number>-<short-description>` (or `<type>/<short-description>`)

*Examples:*
- `feat/101-deterministic-escalation`
- `fix/42-map-fallback`
- `docs/architecture-sync`
- `infra/ci-release-workflow`
- `test/analyze-schema-validation`

## 2. Commit Message Guidelines
We strictly enforce **Conventional Commits** for automated changelog generation and traceable history. Use our `.gitmessage` template (`git config commit.template .gitmessage`).

**Commit Format:**
```text
<type>(<scope>): <subject>

<body>

<footer>
```

- **Allowed Types:** `feat`, `fix`, `docs`, `infra`, `test`, `refactor`, `perf`, `ci`, `chore`, `style`, `revert`.
- **Subject Line:** Imperative mood, max 50 characters, NO trailing period.
- **Body:** Wrap at 72 characters per line. Explain *what* changed and *why*.
- **Footer:** Link issues (e.g., `Fixes #123`) and document any `BREAKING CHANGE:`.

## 3. Coding, Documentation & Safety Standards
- **Google-Style Docstrings & Why-Focused Comments:** Document all public modules, classes, interfaces, and functions with Google-style docstrings (`Args:`, `Returns:`, `Raises:` / JSDoc contracts). Inline comments must explain *why* (safety guards, latency limits, invariants), not *what*.
- **Strict TypeScript & Zod Validation:** Avoid `any`. Validate all API boundaries with Zod schemas.
- **Safety-First AI Rules:** Enforce strict latency budgets, structured JSON outputs, deterministic emergency-services escalation (`112`/`911`/`108`/`999`), and zero hallucinated medical or legal claims (see [`AGENTS.md`](./AGENTS.md#4-safety-first-ai-engineering-rules-non-negotiable)).
- **Security:** Never commit `.env` or hardcoded secrets. Access secrets exclusively via server-side environment variables or a secret manager.

## 4. Mandatory Definition of Done (Tests + Docs)
Every code change **must** before completion:
1. Add or update automated tests covering the changed behavior or safety rule (and verify `pnpm run build` + tests pass).
2. Update affected documentation (`README.md`, `docs/ARCHITECTURE.md`, `docs/ADRs/`, `CHANGELOG.md`, and code docstrings).

## 5. Pull Request Process
1. Push your feature branch to `origin`.
2. Open a Pull Request targeting `main`.
3. Fill out `.github/PULL_REQUEST_TEMPLATE.md` completely.
4. Confirm CI (`.github/workflows/ci.yml`) passes with zero warnings or errors.
5. Request review from a maintainer (`CODEOWNERS`).
