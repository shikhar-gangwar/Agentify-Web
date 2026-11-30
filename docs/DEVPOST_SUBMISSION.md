# AidMesh — Devpost Submission & Demo Package

## Elevator Pitch / Tagline
**AidMesh** is a privacy-preserving, browser-native Open Agentic Website that connects people in crisis with free clinics and emergency shelters across independent origins—keeping names, phone numbers, IDs, and personal notes 100% locked inside their browser tab.

---

## Inspiration
When someone needs an emergency shelter bed or a free clinic, they often face fragmented community directories and invasive intake forms that scatter sensitive personal details across unfamiliar third-party servers. Even worse, typical AI wrappers forward raw user intake straight into a centralized backend and LLM prompt.

We built **AidMesh** to prove how the **Open Agentic Web** turns that architecture inside out: the user's browser tab stays the sole trusted enclave, while independent community clinics and shelters publish lightweight static peer sites coordinated directly across origins.

---

## What It Does
AidMesh orchestrates a three-origin civic aid federation running purely in the browser (with instant English / Spanish switching):
1. **Origin A (`origin-a-concierge`, port 8001)**: Captures optional personal notes locally in `sessionStorage` (`sly_data`), strips all PII with `@aidmesh/private-filter`, computes a canonical SHA-256 audit digest, renders an approachable **User Consent Card** (with live optional-filter toggles), queries peer bridges upon approval, and presents print-ready matches across 6 cities in either **Zero-Key Mode** or optional **Mozilla Otari / BYOK** inference.
2. **Origin B (`origin-b-clinic-peer`, port 8002)**: Independent clinic eligibility peer publishing `agent-manifest.json`, `.well-known/nsdeploy.json`, `clinic_eligibility.network.json`, and an origin-validated `action-bridge.html` ranking clinics by city, age, uninsured acceptance, spoken language, and ADA access from `data/clinics.json`.
3. **Origin C (`origin-c-shelter-peer`, port 8003)**: Independent emergency shelter peer evaluating open beds, age rules, family capacity, spoken languages, and ADA accessibility from `data/shelters.json` via its own `action-bridge.html`.

---

## How We Built It
- **100% Static Web Standards**: Pure HTML5, CSS3, ES Modules, and declarative JSON manifests—zero backend servers, bundlers, or runtime dependencies.
- **Open Agentic Web Artifacts**: Every origin ships `.nojekyll`, `_headers`, `.well-known/nsdeploy.json`, `agent-manifest.json` (`sly_data_policy.isolation_level: "strict"`), `*.network.json`, `links.json`, and `<link rel="agent-manifest">` discovery tags.
- **Standalone Zero-Dependency OSS Filter (`packages/private-filter/`)**: Allowlist-filters payloads, throws `PrivacyViolationError` if emails, phone numbers, SSNs, or `sk-` / `otari_` / `Bearer` tokens appear anywhere in outbound queries, and computes deterministic Web Crypto / `node:crypto` SHA-256 digests.
- **Low-Latency Multi-Origin Serving & Cross-Origin Bridges**: Dual-stack IPv4/IPv6 HTTP/1.1 CORS server (`<50ms` local latency), `<link rel="modulepreload">` waterfall elimination, and `nsdeploy-actions-v1` hidden iframe bridges validated strictly on both caller and receiver origins.
- **Deploy-Ready Tooling**: Includes `scripts/configure-origins.mjs` to cleanly parameterize Origins A, B, and C for independent HTTPS static hosts (`--origin-a/b/c` and `--reset-local`).

---

## Built With
`HTML5` · `CSS3` · `JavaScript (ES Modules)` · `Open Agentic Web Spec` · `Web Crypto API` · `postMessage / Iframe Bridges` · `Node Test Runner` · `Python Dual-Stack CORS Server` · `Mozilla Otari (BYOK Optional)`

---

## 90-Second Demo Video Script

- **[0:00–0:15] Problem & Multi-Origin Discovery**
  - Open `http://localhost:8001/` — show the **Community Provider Network** online across `:8001`, `:8002`, and `:8003` with fast discovery timing in milliseconds, plus instant `EN / ES` language switch.
- **[0:15–0:35] Persona Intake & Local `sly_data`**
  - Click **"Elena · Portland (Family)"** — show anonymous location/filter fields (`Portland`, `Age 34`, `Spanish`, `Family`) vs collapsed local-only personal details (`5 saved locally · never sent`).
  - Click **"Find Eligible Clinics & Shelters"**.
- **[0:35–0:55] Human-Centered Consent Card**
  - Show the plain-English **Consent Card**: shared criteria tags on the left, locked private details (`🔒 name, phone, email, ssn_or_id, private_notes`) on the right. Uncheck `age` and open *"Inspect exact outbound JSON & SHA-256 proof"* to show live digest updates, then click **"Approve & Search Locally"**.
- **[0:55–1:15] Cross-Origin Matches, Print Care Plan & Judge Guardrails**
  - Show real clinic cards (with hours, transit, languages, ADA badges, callable `tel:` links) and open-bed shelter cards returned over hidden `postMessage` bridges, plus **"Print Care Summary"**.
  - Click **"Simulate Secret / PII Leak"** and **"Simulate Rogue Origin"** in the verification panel to watch live security blocks.
- **[1:15–1:30] Optional Otari BYOK & Conformance Proof**
  - Open **AI Settings (Optional)** showing `https://api.otari.ai/api/v1` stored strictly in `sessionStorage`, and switch to terminal running `node --test packages/private-filter/test.mjs tests/conformance.test.mjs tests/http-and-bridge.test.mjs` showing 100% pass.
