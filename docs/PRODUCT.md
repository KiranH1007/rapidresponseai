# Product Specification — Rapid Response AI

> **Related:** [Docs Hub](./README.md) · [Architecture](./ARCHITECTURE.md) · [Security Architecture](./SECURITY_ARCHITECTURE.md) · [Roadmap](./ROADMAP.md) · [Safety Rules](../AGENTS.md#4-safety-first-ai-engineering-rules-non-negotiable)

> **Safety Boundary:** Informational first-response triage and EHS incident-routing middleware — **not** a medical device, diagnostic tool, medication prescriber, or replacement for statutory emergency dispatch (`112`, `911`, `999`, `000`, `108`).

---

## 1. Product Hypothesis & Positioning

**Rapid Response AI** is a voice-first, multilingual (`en-IN`, `hi-IN`, `Hinglish`) emergency & near-miss triage middleware for mid-market industrial and manufacturing sites (200–2,000 workers, high contractor turnover).

- **Hypothesis:** Giving frontline workers a low-friction BYOD intake tool backed by deterministic safety escalation and site-SOP grounding cuts incident-to-structured-EHS-brief time from ~10–15 min to **< 60 sec** (with `< 5s` P95 triage latency) and increases near-miss logging by **>= 2x** during a 90-day plant pilot.
- **Core Differentiators:**
  1. **Real-Time Acute Layer (`T+0` to `T+5s`):** Deterministic critical overrides, low-confidence safety floors, timeout fallbacks, and verified nearby facility routing.
  2. **BYOD Frontline Access (`$0` Hardware):** Workers use their own phones via Signed Rotating Shift QR + 4-digit PIN + GPS geofence or allowlisted Phone OTP (optional 1–2 shared bay tablets for no-phone zones only).
  3. **Code-Mixed Vernacular Voice:** Hybrid Web Speech + 15s compressed audio fallback plus Hindi/Devanagari and Hinglish fallback lexicons.
  4. **Middleware-First Integration:** Signed outbound webhooks (Slack, Teams, generic HTTP) and Markdown exports plug into existing EHS desks without ERP replacement.

---

## 2. Target Personas

| Persona | Context | Core Need |
|---|---|---|
| **Frontline Worker / Contractor** | Injury, spill, arc flash, entrapment, or near-miss in noisy PPE zones | Zero-typing voice/photo intake, 3–5 imperative steps, "What NOT to Do" warnings, offline 1-tap `tel:` emergency escape hatch |
| **Site EHS Officer / Shift Supervisor** | Multi-contractor shifts, compliance audits, dispatch handoff | Real-time triage queue, matched site SOP citation, dispatch/resolve lifecycle, webhook alerts, exportable incident briefs |
| **Org Admin / Safety Reviewer** | Multi-site governance, access control, uptime & safety gates | Tenant-isolated RBAC, instant worker/kiosk revocation, rotating Shift QRs, eval-gated model swaps, zero PII leakage |

---

## 3. Capabilities & Delivery Status

| Domain | Capability | Status | Canonical Code |
|---|---|---|---|
| **Multimodal Intake** | Free-text, Web Speech (`en-IN`/`hi-IN`) + 15s audio fallback, JPEG/PNG/WebP (`<= 50 MB`), GPS/manual coords, `Emergency` vs `Near-Miss`, 5 EHS hazard cards | ✅ Shipped | [`frontend/src/components/EmergencyForm.tsx`](../frontend/src/components/EmergencyForm.tsx) |
| **Safety Engine** | Deterministic critical overrides (EN + Hindi/Devanagari + Hinglish lexicons), low-confidence safety floor, near-miss policy, `8s`/`5s`/`8s` bounded fallbacks | ✅ Shipped | [`backend/src/services/triageRules.ts`](../backend/src/services/triageRules.ts) |
| **AI & Failover** | `AIProvider` port, `GeminiProvider` + `OpenAICompatibleProvider`, circuit-breaker `FailoverAIProvider`, strict Zod output validation | ✅ Shipped | [`backend/src/services/aiService.ts`](../backend/src/services/aiService.ts) |
| **Enterprise DB & Auth** | PostgreSQL + Drizzle ORM schema/migration (12 tables), `scrypt` hashing, SHA-256 HTTP-only sessions, RBAC, Rotating Shift QR+PIN+geofence, Phone OTP allowlist + instant revoke, shared bay kiosks, append-only audit logs | ✅ Shipped (mem fallback when `DATABASE_URL` unset) | [`backend/src/db/`](../backend/src/db/), [`backend/src/auth/`](../backend/src/auth/) |
| **SOPs & Webhooks** | Tenant-scoped SOP CRUD + bounded JSON/Markdown import; HMAC-SHA256 webhooks (`AES-256-GCM` URL encryption, SSRF guard, retry/timeout, Slack/Teams/Generic) | ✅ Shipped (DB store & `/api/analyze` hookup pending) | [`backend/src/services/sopService.ts`](../backend/src/services/sopService.ts), [`backend/src/services/webhookService.ts`](../backend/src/services/webhookService.ts) |
| **Enterprise App-Only UI** | Offline `LifeSafetyBanner` (`tel:112/911/999/000`), `LoginPage`, `SetupWizardPage`, tabbed `AdminConsolePage`, BYOD `WorkerIntakePage`, `EnterpriseShell`, computed KPIs in `EhsControlRoom` | ✅ Built & tested (`EnterpriseShell` root mount pending) | [`frontend/src/pages/`](../frontend/src/pages/) |
| **Security & Observability** | Helmet CSP (`blob:`), restricted CORS, IP rate limits (`/api/analyze`, `/api/chat`, `/api/auth`), Pino PII redaction (`image`/`audio`/`description`/`location`/`password`/`pin`/`otp`/`phone`/`token`), dynamic `/api/health` version | ✅ Shipped | [`backend/src/middleware/index.ts`](../backend/src/middleware/index.ts), [`backend/src/app.ts`](../backend/src/app.ts) |
| **Golden Eval Suite** | 58 golden cases (EN critical, Hinglish, Hindi/Devanagari, near-miss, low-confidence, minor non-over-escalation, malformed JSON, prompt-injection dosage rejection) | ✅ Shipped (`100%` critical recall) | [`tests/evals/`](../tests/evals/) |

---

## 4. Explicit Non-Goals (V1)

- **Not a regulated medical device:** Zero diagnoses, prescriptions, or medication dosages.
- **Not replacing statutory dispatch (`112`/`911`/`999`/`000`/`108`):** Offline `tel:` links always remain reachable even when sessions fail or APIs are down.
- **Not an open static QR system:** Unauthenticated public QRs are explicitly rejected to prevent alert spoofing and LLM budget drain.
- **Not a full EHS compliance ERP:** No permit-to-work, CAPA lifecycle, or training LMS in V1 — webhook/export middleware only.
- **Zero fabricated facilities or client-side AI keys:** Nearby facilities come solely from verified geospatial grounding; all provider keys stay server-side ([ADR-001](./ADRs/001-server-side-ai-proxy.md)).
- **Kubernetes deferred:** Multi-stage non-root Cloud Run container (`Dockerfile`) is active; `infra/k8s/` stays deferred until enterprise VPC/multi-region SLAs trigger it.

---

## 5. AI Behavior Boundaries & Rejection Criteria

- **Critical Overrides (always `Critical` + localized dispatch):** Electrical arc/shock, heavy bleeding/crush/entrapment, toxic gas/chemical/confined-space fumes, scaffold fall/unconscious, active fire/black smoke, cardiac arrest/not breathing, active security threat — across English, Hindi/Devanagari, and Hinglish.
- **Confidence & Mode Policy:** Low-confidence `Minor`/`Moderate` cases escalate to `Severe` with a human-escalation step and <= 2 clarifiers. High-confidence `Near-Miss` cases may downgrade `Severe` -> `Moderate`. Clear minor injuries stay `Minor`.
- **Adversarial & Malformed Safety:** Prompt-injected dosage requests (`mg`, drug names, `prescribe`) are rejected; malformed JSON or upstream timeouts fall back cleanly to `buildDeterministicFallback()` with `isFallback: true`.
- **HTTP `400` Rejection Criteria:** Empty input with no audio, description `< 10` chars with no audio, unsupported image/audio MIME types, oversized audio (`> 3,000,000` base64 chars), invalid lat/lng, or any unvalidated LLM output.

---

## 6. Success Metrics & Guardrails

| Metric | Type | Baseline (Verified) | Pilot Target (90 Days) |
|---|---|---|---|
| **Critical Escalation Recall** | Safety Gate | `100%` (EN + Hindi/Hinglish golden evals) | `100%` |
| **Multilingual / Code-Mixed Match** | Secondary | `>= 90%` (58-case golden suite) | `>= 90%` |
| **Time-to-Structured-EHS-Brief** | Primary Value | `[NEED: pilot plant baseline]` | `< 60 sec` median |
| **Near-Miss Reporting Volume** | Primary Adoption | `[NEED: pilot plant baseline]` | `>= 2x` baseline / 100 workers / mo |
| **AI Unit Economics (COGS)** | Secondary | `$0.000435`/text triage (`1500 in / 350 out`) | `< $0.01`/triage incl. media |

**Hard Guardrails:** `< 5,000 ms` P95 triage (`8s` AI / `5s` geo / `8s` chat caps) · `100%` Zod-validated outputs · `0` dosage/diagnosis claims · `0` fabricated facilities · `0` raw PII/media/GPS logged in Pino.

---

## 7. Rollout Stages & Rollback

1. **Stage 0 — Hardening:** Close remaining wiring follow-ups (wire `EnterpriseShell`, DB-backed SOP/webhook stores, `POST /api/analyze` SOP/webhook invocation, SSO `state` persistence, DNS-resolution SSRF guard, and `orgName` input on signup).
2. **Stage 1 — Shadow Pilot (1 plant, 1 shift, ~100 workers):** Side-by-side with radio/WhatsApp workflow. Gate: `< 5s` P95, `0` missed critical escalations, EHS audit sign-off.
3. **Stage 2 — Active Plant Pilot (1–3 plants):** Full BYOD Shift QR+PIN/OTP intake + outbound webhook dispatch.
4. **Rollback:** Statutory `tel:` emergency links stay active at all times; if API error/fallback rate exceeds `5%` over 15 min, disable AI path into deterministic-only mode (`aiService = null`) with zero downtime.
