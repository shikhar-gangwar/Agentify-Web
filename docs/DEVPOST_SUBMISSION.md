# AidMesh — Devpost Submission & Demo Package

## Elevator Pitch / Tagline
**AidMesh** is a privacy-preserving, browser-native Open Agentic Website that connects people in crisis with free clinics and emergency shelters across independent origins—keeping names, phone numbers, IDs, and personal notes 100% locked inside their browser tab.

---

## Inspiration
When someone needs an emergency shelter bed or a free clinic, they often face fragmented community directories and invasive intake forms that scatter sensitive personal details across unfamiliar third-party servers. Even worse, typical AI wrappers forward raw user intake straight into a centralized backend and LLM prompt.

We built **AidMesh** to prove how the **Open Agentic Web** turns that architecture inside out: the user's browser tab stays the sole trusted enclave, while independent community clinics and shelters publish lightweight static peer sites coordinated directly across origins.

---

## What It Does
AidMesh orchestrates a three-origin civic aid federation running purely in the browser (with instant English / Spanish switching, interactive Agent Mesh topology inspection, and follow-up concierge Q&A):
1. **Origin A (`origin-a-concierge`, port 8001)**: Executes a live 3-agent Neuro-SAN graph (`intake_coordinator`, `privacy_gatekeeper`, `match_synthesizer`) via `runner.js`. Accepts natural-language EN/ES prompts (`website_parse_intent`), quarantines sensitive details locally in `sessionStorage` (`sly_data`), strips all PII with `@aidmesh/private-filter`, computes a canonical SHA-256 audit digest, renders an approachable **User Consent Card** (with live optional-filter toggles), queries peer bridges concurrently upon approval, and presents print-ready matches across 6 cities with follow-up Q&A (`website_answer_followup`) in **Zero-Key Mode** or optional **Mozilla Otari / BYOK** (`openai:gpt-4o-mini` / `provider:model`).
2. **Origin B (`origin-b-clinic-peer`, port 8002)**: Independent clinic eligibility peer publishing `/agent-manifest.json`, `/.well-known/agent-manifest.json`, `/.well-known/nsdeploy.json`, `clinic_eligibility.network.json`, and an origin-validated `action-bridge.html` ranking clinics by city, age, uninsured acceptance, spoken language, and ADA access from `data/clinics.json`.
3. **Origin C (`origin-c-shelter-peer`, port 8003)**: Independent emergency shelter peer publishing dual manifests and evaluating open beds, age rules, family capacity, spoken languages, and ADA accessibility from `data/shelters.json` via its own `action-bridge.html`.

---

## How We Built It
- **100% Static Web Standards**: Pure HTML5, CSS3, ES Modules, and declarative JSON manifests—zero backend servers, bundlers, or runtime dependencies.
- **Open Agentic Web Artifacts**: Every origin ships `.nojekyll`, `_headers`, `.well-known/agent-manifest.json`, `.well-known/nsdeploy.json`, `agent-manifest.json` (`sly_data_policy.isolation_level: "strict"`), `*.network.json`, `links.json`, and `<link rel="agent-manifest">` discovery tags.
- **Standalone Zero-Dependency OSS Filter (`packages/private-filter/`)**: Allowlist-filters payloads, throws `PrivacyViolationError` if emails, phone numbers, SSNs, or `sk-` / `otari_` / `Bearer` tokens appear anywhere in outbound queries, and computes deterministic Web Crypto / `node:crypto` SHA-256 digests.
- **Interactive Agentic Orchestration (`runtime/runner.js` + `lib/agent-planner.mjs`)**: Maps `aidmesh_concierge.network.json` into 5 registered `website_*` browser actions, visualizes live Neuro-SAN topology & `sly_data` boundaries inside `:8001`, and includes a Judge Sandbox proving bridge vault isolation.
- **Low-Latency Multi-Origin Serving & Cross-Origin Bridges**: Dual-stack IPv4/IPv6 HTTP/1.1 CORS server (`<50ms` local latency), `<link rel="modulepreload">` waterfall elimination, dynamic bridge capability routing (`resolvePeerAction`), SSE streaming Otari BYOK, and `nsdeploy-actions-v1` hidden iframe bridges validated strictly on both caller and receiver origins (73/73 automated tests passing).
- **Deploy-Ready Tooling**: Includes `scripts/configure-origins.mjs` to cleanly parameterize Origins A, B, and C for independent HTTPS static hosts (`--origin-a/b/c` and `--reset-local`).

---

## Built With
`HTML5` · `CSS3` · `JavaScript (ES Modules)` · `Open Agentic Web Spec` · `Web Crypto API` · `postMessage / Iframe Bridges` · `Node Test Runner` · `Python Dual-Stack CORS Server` · `Mozilla Otari (BYOK Optional)`

---

## 90-Second Demo Video Script *(Human Voice Narration Only — Required by Rules)*

- **[0:00–0:15] Problem & Multi-Origin Discovery**
  - Open Origin A (`:8001` or live HTTPS URL) — click **Mesh Live (3/3)** to reveal `:8001`, `:8002`, and `:8003` online in milliseconds with synced `.well-known/agent-manifest.json`, plus instant `EN / ES` language switch.
- **[0:15–0:35] Agentic Natural Intake & Local `sly_data`**
  - Type or click **"Elena · Portland (Family)"** (or run **"Analyze & Prefill"** via `website_parse_intent` with an inline phone number) — show anonymous query fields (`Portland`, `Age 34`, `Spanish`, `Family`) vs locked on-device vault notes (`🔒 5 locked locally`).
  - Click **"Review Consent & Find Help"**.
- **[0:35–0:55] Human-Centered Consent Card**
  - Show the plain-English **Consent Card**: shared criteria badges on the left, locked local fields on the right. Uncheck `age` and open *"Inspect exact JSON & SHA-256 verification proof"* to show live digest recomputation, then click **"Approve & Query Peers"**.
- **[0:55–1:15] Cross-Origin Matches, Follow-up Q&A, Agent Mesh & Judge Sandbox**
  - Show real clinic and open-bed shelter cards returned concurrently over `nsdeploy-actions-v1` `postMessage` bridges, ask a follow-up question (`"Walk-ins?"`), switch to **Agent Mesh (:8001)** to click through the live Neuro-SAN topology (`runner.js`), then open **Privacy Audit** to run **Simulate Secret Leak**, **Simulate Rogue Origin**, and **Probe Origin A Bridge Isolation**.
- **[1:15–1:30] Optional Otari BYOK & Conformance Proof**
  - Open **AI & Otari** showing `https://api.otari.ai/api/v1` (`openai:gpt-4o-mini` stored strictly in `sessionStorage`), and switch to terminal running `node --test packages/private-filter/test.mjs tests/conformance.test.mjs tests/bridge-execution.test.mjs tests/runtime-and-byok.test.mjs tests/configure-origins.test.mjs tests/http-and-bridge.test.mjs` showing **73/73 passing**.

---

## Community OSS Tooling & Links
- **Public GitHub Repository:** https://github.com/shikhar-gangwar/Agentify-Web
- **Reusable Zero-Dependency OSS Filter:** [`packages/private-filter/`](../packages/private-filter/README.md) (`@aidmesh/private-filter`)
- **Segmented Winning Path & Gap Remediation:** [`docs/WINNING_ROADMAP.md`](./WINNING_ROADMAP.md)
- **Mozilla Otari Feedback & Browser Notes:** [`docs/OTARI_FEEDBACK.md`](./OTARI_FEEDBACK.md)
