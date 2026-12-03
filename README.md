<div align="center">

# 🛡️ AidMesh — Agentify Web Concierge

**Privacy-First, Multi-Origin Civic Aid Routing on the Open Agentic Web**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-0f766e?style=flat-square)](origin-a-concierge/runtime/LICENSE)
[![Spec: Open Agentic Web v0.2](https://img.shields.io/badge/Open_Agentic_Web-v0.2-0369a1?style=flat-square)](docs/ARCHITECTURE.md)
[![Runtime: Zero Backend](https://img.shields.io/badge/Backend_Required-Zero-16a34a?style=flat-square)](#architecture--privacy-boundary)
[![Mode: Zero-Key Ready](https://img.shields.io/badge/API_Key-Zero--Key_Ready_%2B_Otari_BYOK-d97706?style=flat-square)](#optional-ai-reasoning-zero-key--mozilla-otari-byok)
[![Tests: 85 Passing](https://img.shields.io/badge/Verified_Tests-85%2F85_Passing-15803d?style=flat-square)](#quick-start)
[![CI: Conformance](https://img.shields.io/badge/CI-GitHub_Actions-2088ff?style=flat-square)](.github/workflows/conformance.yml)

[Quick Start](#quick-start) &middot; [30-Second Judge Tour](#30-second-judge-tour) &middot; [Architecture](#architecture--privacy-boundary) &middot; [Security Model](#privacy--security-model) &middot; [Make It More Agentic](#making-the-project-more-agentic) &middot; [Docs](#documentation--resources)

</div>

---

> [!IMPORTANT]
> Built for the **Cognizant Open Agentic Web Challenge** — AidMesh runs **100% inside the browser** using standard HTML5, CSS3, ES Modules, and JSON with **zero backend agent servers**, **zero build steps**, and **strict `sly_data` privacy isolation**.

People seeking emergency shelter or free medical care should never have to hand names, phone numbers, IDs, or health notes to third-party brokers. **AidMesh** splits coordination across **three independent static web origins** inside your tab:

| Origin | Port | Agent Role | Stores Personal PII? |
| :--- | :--- | :--- | :--- |
| **[origin-a-concierge/](origin-a-concierge/)** | `:8001` | **Personal Concierge** (`intake_coordinator`, `privacy_gatekeeper`, `match_synthesizer`) | **Yes — strictly local `sessionStorage` (`sly_data`)** |
| **[origin-b-clinic-peer/](origin-b-clinic-peer/)** | `:8002` | **Free Clinic Peer** (`clinic_lookup_agent`) | **No** — receives allowlisted non-PII criteria only |
| **[origin-c-shelter-peer/](origin-c-shelter-peer/)** | `:8003` | **Emergency Shelter Peer** (`shelter_lookup_agent`) | **No** — evaluates open beds, age & family policies |

---

## Quick Start

No `npm install`, bundlers, Python frameworks, or API keys required (**Node.js 18+** & **Python 3+**).

```bash
# 1. Run all 85 unit, conformance, bridge/MCP-execution, BYOK, WebMCP, eval & live HTTP tests
node --test packages/private-filter/test.mjs tests/conformance.test.mjs tests/bridge-execution.test.mjs tests/runtime-and-byok.test.mjs tests/configure-origins.test.mjs tests/http-and-bridge.test.mjs tests/agent-eval.test.mjs

# 2. Verify origin URL & bridge allowlist consistency
node scripts/configure-origins.mjs --check

# 3. Launch all three dual-stack CORS origins (127.0.0.1 + ::1)
python scripts/dev-cors-server.py

# 4. (Optional) Verify all 3 live origins (local or deployed HTTPS) & run headless browser E2E
node scripts/verify-live-origins.mjs
node scripts/browser-e2e.mjs
```

Open **[http://localhost:8001/](http://localhost:8001/)** (Concierge UI), **[http://localhost:8002/](http://localhost:8002/)** (Clinic Peer), or **[http://localhost:8003/](http://localhost:8003/)** (Shelter Peer).

> [!TIP]
> **Deploying to static hosting (GitHub Pages / Cloudflare Pages / Netlify)?** Rewrite all manifests, `.well-known/agent-manifest.json`, `.well-known/nsdeploy.json`, `links.json`, and `bridge/action-bridge.html` allowlists with one script:
> ```bash
> node scripts/configure-origins.mjs \
>   --origin-a https://your-concierge.example.com \
>   --origin-b https://your-clinic-peer.example.com \
>   --origin-c https://your-shelter-peer.example.com
> ```
> Revert anytime with `node scripts/configure-origins.mjs --reset-local`.

---

## 30-Second Judge Tour

<details open>
<summary><strong>Click to follow the 5-step interactive verification walkthrough on <code>localhost:8001</code></strong></summary>

1. **Plain-Language / Voice Intake + Crisis Guardrail & Auto PII Quarantine (`website_parse_intent`):**
   Type or speak (`SpeechRecognition`, progressively shown in supported browsers) a natural goal containing accidental PII (e.g., `"i am maria gonzalez, born 04/12/1992, at 727 W Burnside St, call +52 55 1234 5678 in Portland needing clinic and shelter in Spanish"`) and click **Prefill form** — or click **Elena · Portland**. Names (including lowercase self-introductions), phones, emails, SSNs, DOBs, and street addresses are quarantined strictly into local `sly_data`, while acute medical/danger phrases trigger an accessible local-only **Immediate Help Banner** (`911`, `988`, `211`) before any peer call.
2. **Explicit User Consent Card:**
   Click **Review & Find Matches**. Toggle optional filters, verify which fields stay **Kept on this device**, see any bounded `B→C` multi-hop criteria, and inspect the live canonical **JSON + SHA-256** proof before any peer `<iframe>` receives a byte.
3. **Parallel Cross-Origin Bridge Execution (`nsdeploy-actions-v1` + Autonomous Plan B Recovery):**
   Click **Approve & Search**. Origin A's declarative Neuro-SAN graph executor ([runner.js](origin-a-concierge/runtime/runner.js)) queries `:8002` (`lookup_clinics`, which performs a depth-1 non-PII shelter referral to `:8003`) and `:8003` (`lookup_shelters`) over validated `postMessage` channels, renders live bed meters & verified source links, proposes a consent-gated **Plan B Recovery** (`Review Plan B Consent` with updated SHA-256) if strict constraints return 0 open matches, and answers follow-up questions (`Walk-ins?`, `Open 24/7?`, `Transit?`, `Checklist`) in `EN` or `ES`.
4. **Live System Map (`System Map` Tab):**
   Inspect the **Origin A Strict Privacy Boundary** SVG topology — `sly_data Vault` stays sealed above the boundary while sanitized flows route down to peer origins. Click any node to view its live Neuro-SAN JSON graph plan, `WebMCP` tools, A2A `agent-card.json`, and registered `website_*` actions.
5. **Security Sandbox & Verified Eval Scorecard (`Privacy Audit` Tab):**
   Trigger **Test secret block**, **Test rogue origin**, and **Test vault isolation** to verify `assertNoSecrets()`, `_assertAllowedPeer()`, and Origin A's refusal of `read_sly_data` in real time, alongside the live **Verified Agent Eval Rubric** (`0.0%` PII Leak Rate, `>=95%` Intent Accuracy, `100%` Crisis Precision/Recall, `100%` Consent-Gated Recovery).

</details>

---

## Key Highlights

| Capability | What It Does |
| :--- | :--- |
| **Bilingual Reactive UX + Voice Intake (`EN` / `ES`)** | Calm primary controls with segmented tabs (`Matches` &middot; `System Map` &middot; `Privacy Audit`), natural-language & progressive Web Speech voice intake (`website_parse_intent`), local crisis escalation guardrail (`911`/`988`/`211`), autonomous Plan B consent recovery, follow-up concierge Q&A (`website_answer_followup`), 8 quick-city chips, live filters, copy-address buttons, verified source links, and `window.print()` care plan output. |
| **Dual Discovery, A2A & WebMCP** | Every origin publishes `/agent-manifest.json`, synced `/.well-known/agent-manifest.json`, `/.well-known/nsdeploy.json`, `/.well-known/agent-card.json` (A2A), `<network>.network.json`, `links.json`, `.nojekyll`, `_headers`, `favicon.svg`, and `bridge/action-bridge.html`; Origin A also registers non-PII **WebMCP** tools (`navigator.modelContext`). |
| **Graph Runner + MCP / Bridge Actions** | `runner.js` executes `aidmesh_concierge.network.json` declaratively (`buildExecutionPlan()` + `executeAgentNetwork()`), while `:8001`–`:8003` bridges expose `nsdeploy-actions-v1` + **MCP JSON-RPC 2.0** (`tools/list`, `tools/call`) with Origin A strictly blocking `read_sly_data`. |
| **Verified 8-City Civic Directories** | `data/clinics.json` (13 FQHCs/clinics) and `data/shelters.json` (15 emergency shelters) across 8 US cities follow **OpenReferral HSDS v3** metadata with verified public intake numbers and official source URLs. |
| **Zero-Key Instant + Streaming Otari BYOK** | Full deterministic matching & synthesis works with **zero API key**; optional **Mozilla Otari** (`https://api.otari.ai/api/v1` with `provider:model` routing, `/models` probe, and SSE token streaming) enhances wording using zero-PII context. |
| **Sub-50ms Local Serving** | [scripts/dev-cors-server.py](scripts/dev-cors-server.py) runs dual-stack (`127.0.0.1` + `::1`) HTTP/1.1 keep-alive without reverse-DNS delays, paired with `<link rel="modulepreload">` hints in [index.html](origin-a-concierge/index.html). |

---

## Architecture & Privacy Boundary

```mermaid
sequenceDiagram
  autonumber
  participant User as Browser User
  participant OriginA as Origin A :8001 (Concierge)
  participant Sly as sessionStorage (sly_data Vault)
  participant Gate as private-filter.mjs
  participant Consent as Consent Card Modal
  participant BridgeB as Origin B :8002 Bridge
  participant BridgeC as Origin C :8003 Bridge
  participant Otari as Otari / BYOK LLM (Optional)

  User->>OriginA: Natural prompt or form intake + optional vault notes
  OriginA->>Sly: website_parse_intent() & website_read_intake() quarantine PII locally
  OriginA->>Gate: website_filter_fields() keeps allowlisted fields only
  Gate-->>OriginA: assertNoSecrets() + canonical SHA-256 audit hash
  OriginA->>OriginA: _assertAllowedPeer() checks agent-manifest allowed_peers
  OriginA->>Consent: Preview outbound badges, uncheck optional filters & inspect JSON
  User-->>Consent: Approve (or Cancel with 0 bytes transferred)
  Consent->>BridgeB: Hidden iframe postMessage("nsdeploy-actions-v1", lookup_clinics)
  Consent->>BridgeC: Hidden iframe postMessage("nsdeploy-actions-v1", lookup_shelters)
  BridgeB->>BridgeC: Depth-1 hop (max_hop_depth: 1 · city, ada_required, language only)
  BridgeC-->>BridgeB: Co-located shelter availability summary
  BridgeB-->>OriginA: nsdeploy-response (ranked clinics + colocated_shelter_hop)
  BridgeC-->>OriginA: nsdeploy-response (ranked open shelter beds)
  alt Zero-Key Mode (Default)
    OriginA->>OriginA: deterministicSynthesize() & answerFollowupQuestion()
  else Optional BYOK Enabled
    OriginA->>Otari: POST /chat/completions with sanitized matches ONLY (0 PII)
  end
  OriginA->>User: website_render_matches() + Printable Care Plan + Audit Trace
```

---

## Privacy & Security Model

<details>
<summary><strong>Expand the 4 security invariants enforced across every browser action</strong></summary>

1. **Strict `sly_data` Isolation:** `sly_data_policy.isolation_level` is `"strict"` and `allow_external_leak` is `false` on all three manifests. Personal fields (`name`, `phone`, `email`, `ssn_or_id`, `private_notes`) and optional BYOK keys (`otari_key`) live solely inside tab-scoped `sessionStorage`.
2. **Allowlist + Recursive Secret Scanning (`@aidmesh/private-filter`):** Outbound payloads are allowlisted to safe civic filters (`city`, `age`, `needs`, `language`, `uninsured`, `family_household`, `ada_required`) and scanned recursively via `assertNoSecrets()` to fail closed on API keys (`sk-`, `otari_`, `Bearer`, `ghp`, `AIza`, `AKIA`, JWTs), emails, phone numbers, DOBs, street addresses, or SSNs.
3. **Origin Allowlists on Both Sides (`nsdeploy-actions-v1`):** Origin A validates targets via `_assertAllowedPeer()` before mounting any bridge `<iframe>`; each peer bridge validates `event.origin` against `ALLOWED_ORIGINS` before handling any message.
4. **Reusable Open-Source Filter Package:** [packages/private-filter/](packages/private-filter/) is zero-dependency ESM (Web Crypto + `node:crypto`) so other Open Agentic Web apps can reuse `filterPayload`, `assertNoSecrets`, `sha256Digest`, and `filterWithAudit` directly.

</details>

---

## Optional AI Reasoning (Zero-Key & Mozilla Otari BYOK)

- **Zero-Key Mode (Default):** Works immediately out of the box with deterministic natural-language intent parsing (`agent-planner.mjs`), multi-city matching, synthesis (`synthesizer.mjs`), and bilingual follow-up Q&A.
- **Otari / BYOK Mode (Optional):** Open **AI Settings** in the top bar to connect `https://api.otari.ai/api/v1` (supports presets like `openai:gpt-4o-mini`, `anthropic:claude-3-5-sonnet`, `meta-llama/Llama-3.1-8B-Instruct`) with a live **Test endpoint** (`GET /models`) check. Keys never leave `sessionStorage`, and prompts receive only sanitized, PII-stripped fields.

---

## Repository Structure

<details>
<summary><strong>Click to expand the complete repository file map</strong></summary>

```text
├── .agents/
│   ├── rules/open-agentic-web.md         # Core privacy & browser-only engineering rules
│   └── workflows/                        # Phased project automation workflows
├── .github/workflows/
│   └── conformance.yml                   # CI: Node 20 conformance + Python 3.11 HTTP/CORS tests
├── docs/
│   ├── WINNING_ROADMAP.md                # Segmented challenge blueprint, rules & prizes
│   ├── PROGRESS.md                       # Overall progress log, verified milestones & next steps
│   ├── ARCHITECTURE.md                   # Schemas, topology & action contracts
│   ├── DEMO_SCRIPT.md                    # <= 1:45 human-narrated Devpost demo script
│   ├── DEVPOST_SUBMISSION.md             # Hackathon submission write-up
│   ├── OTARI_FEEDBACK.md                 # Mozilla Otari browser BYOK testing notes
│   └── SUBMISSION_CHECKLIST.md           # Final pre-submission QA checklist
├── origin-a-concierge/                   # Port 8001: Coordinator UI & Neuro-SAN Runtime
│   ├── _headers                          # Static host CORS & MIME headers
│   ├── .nojekyll                         # Preserves .well-known/ on GitHub Pages
│   ├── .well-known/
│   │   ├── agent-card.json               # A2A agent card & privacy capabilities
│   │   ├── agent-manifest.json           # Synced discovery manifest copy
│   │   └── nsdeploy.json                 # Federation link descriptor
│   ├── agent-manifest.json               # Root manifest (actions, peers, Otari router)
│   ├── aidmesh_concierge.network.json    # Data-only Neuro-SAN 3-agent graph
│   ├── links.json                        # Named peer links (clinic_peer, shelter_peer)
│   ├── favicon.svg                       # Origin icon
│   ├── bridge/action-bridge.html         # nsdeploy-actions-v1 + MCP JSON-RPC; blocks read_sly_data
│   ├── lib/
│   │   ├── agent-planner.mjs             # PII quarantine, crisis guardrail, Plan B recovery, 8-city EN/ES parse & Q&A
│   │   ├── i18n.mjs                      # Symmetric EN / ES UI dictionary
│   │   ├── icons.mjs                     # Minimal 1.75px stroke inline SVG icon library
│   │   ├── private-filter.mjs            # Byte-parity copy of packages/private-filter
│   │   └── synthesizer.mjs               # Zero-Key + SSE streaming Otari BYOK synthesis
│   ├── runtime/                          # engine.js (WebMCP), runner.js (graph), ui.js, cruse.js, action-transport.js, LICENSE
│   ├── index.html                        # Manifest <link>, modulepreload & print CSS
│   ├── styles.css                        # Restrained #fafaf9 / #0f766e responsive design system
│   └── site.js                           # Declarative graph runner & 5 website_* actions
├── origin-b-clinic-peer/                 # Port 8002: Clinic Eligibility Peer
│   ├── _headers, .nojekyll, favicon.svg, index.html, links.json
│   ├── agent-manifest.json & .well-known/{agent-manifest.json, nsdeploy.json, agent-card.json}
│   ├── clinic_eligibility.network.json   # clinic_lookup_agent Neuro-SAN definition
│   ├── bridge/action-bridge.html         # lookup_clinics, B→C depth-1 hop & MCP tools/list
│   └── data/clinics.json                 # 13 verified 8-city FQHC/clinic records (HSDS v3)
├── origin-c-shelter-peer/                # Port 8003: Emergency Shelter Availability Peer
│   ├── _headers, .nojekyll, favicon.svg, index.html, links.json
│   ├── agent-manifest.json & .well-known/{agent-manifest.json, nsdeploy.json, agent-card.json}
│   ├── shelter_availability.network.json # shelter_lookup_agent Neuro-SAN definition
│   ├── bridge/action-bridge.html         # lookup_shelters, hop guard & MCP tools/list
│   └── data/shelters.json                # 15 verified 8-city shelter records (HSDS v3)
├── packages/private-filter/              # Standalone zero-dependency OSS filter + unit tests
├── scripts/
│   ├── dev-cors-server.py                # Fast dual-stack HTTP/1.1 CORS static server
│   ├── configure-origins.mjs             # Reversible localhost <-> production origin switcher
│   ├── verify-live-origins.mjs           # Live HTTP 200, CORS * & .well-known verifier
│   └── browser-e2e.mjs                   # Headless Chrome/Edge CDP end-to-end verifier
└── tests/
    ├── conformance.test.mjs              # Spec, manifest, planner, parity & secret checks
    ├── bridge-execution.test.mjs         # VM execution of all 3 action-bridge.html files
    ├── runtime-and-byok.test.mjs         # Capability routing, runner.js, SSE streaming & fallback
    ├── configure-origins.test.mjs        # Production HTTPS rewrite & localhost reset tests
    ├── http-and-bridge.test.mjs          # Live HTTP/200, CORS OPTIONS & <50ms latency checks
    └── agent-eval.test.mjs               # 20+ EN/ES scenarios scoring PII leak, intent, crisis & Plan B recovery
```

</details>

---

## Making the Project More Agentic

AidMesh is wired as a working 3-origin Open Agentic Web mesh today, and its static contract layout lets you scale agents, peers, and reasoning without adding any backend runtime. Expand any playbook below:

<details>
<summary><strong>1. Add Specialized Neuro-SAN Agents & <code>website_*</code> Actions (Origin A)</strong></summary>

1. Declare new `website_*` contracts (e.g. `website_plan_transit`, `website_check_eligibility`) under `actions.modules[]` in [origin-a-concierge/agent-manifest.json](origin-a-concierge/agent-manifest.json) (keeping [origin-a-concierge/.well-known/agent-manifest.json](origin-a-concierge/.well-known/agent-manifest.json) in sync).
2. Add the reasoning node (for example `transit_navigator`) to [origin-a-concierge/aidmesh_concierge.network.json](origin-a-concierge/aidmesh_concierge.network.json) under `agents[]` with its `function`, `instructions`, `middleware[]`, and `actions[]`, and reference it in `intake_coordinator.tools`.
3. Register its handler via `registerAction('website_<name>', ...)` and invoke it via `executeActionStep()` / `executeAgentNetwork()` from [origin-a-concierge/runtime/runner.js](origin-a-concierge/runtime/runner.js) inside [origin-a-concierge/site.js](origin-a-concierge/site.js). `buildToolTable()` will immediately display it as `Registered ✓` inside **System Map**.

</details>

<details>
<summary><strong>2. Onboard Additional Cross-Origin Peers (<code>origin-d-*</code> Food, Legal, Transit)</strong></summary>

1. Create a new directory (e.g. `origin-d-food-peer/`) with all required static files: `agent-manifest.json`, synced `.well-known/agent-manifest.json`, `.well-known/nsdeploy.json`, `<network>.network.json`, `links.json`, `.nojekyll`, `_headers`, `favicon.svg`, and `bridge/action-bridge.html` (`nsdeploy-actions-v1` + `ALLOWED_ORIGINS` validation + strict `sly_data_policy`).
2. Add the new peer URL to `allowed_peers[]` in [origin-a-concierge/agent-manifest.json](origin-a-concierge/agent-manifest.json), `imports[]` in [origin-a-concierge/.well-known/nsdeploy.json](origin-a-concierge/.well-known/nsdeploy.json), and [origin-a-concierge/links.json](origin-a-concierge/links.json).
3. Register its local port in [scripts/dev-cors-server.py](scripts/dev-cors-server.py) and update targets in [scripts/configure-origins.mjs](scripts/configure-origins.mjs) so `_assertAllowedPeer()`, `discoverPeers()`, and concurrent `invokePeerAction()` include it in every Consent Card dispatch.

</details>

<details>
<summary><strong>3. Live Capability Handshake & Dynamic Action Resolution (Implemented)</strong></summary>

- Every origin bridge ([Origin A bridge](origin-a-concierge/bridge/action-bridge.html), [Origin B bridge](origin-b-clinic-peer/bridge/action-bridge.html), [Origin C bridge](origin-c-shelter-peer/bridge/action-bridge.html)) handles `ping`, `get_capabilities`, and `discover_network` over `postMessage`.
- On boot, `site.js` probes live peer bridges via `invokePeerAction()` and uses `resolvePeerAction()` in [origin-a-concierge/runtime/engine.js](origin-a-concierge/runtime/engine.js) to resolve peer module actions dynamically from verified capabilities before rendering the Consent Card.

</details>

<details>
<summary><strong>4. Multi-Hop B&harr;C Peer Handoffs (Implemented)</strong></summary>

- [origin-b-clinic-peer/links.json](origin-b-clinic-peer/links.json) binds `"shelter_peer"` to Origin C with `max_hop_depth: 1`, and [origin-b-clinic-peer/bridge/action-bridge.html](origin-b-clinic-peer/bridge/action-bridge.html) performs a non-PII (`city`, `ada_required`, `language` only) co-located shelter lookup on Origin C, surfaced inside Origin A's Consent Card, clinic match cards, and **System Map** SVG topology while Origin A blocks `read_sly_data` (including over MCP `tools/call`).

</details>

<details>
<summary><strong>5. Stream Live Token Guidance via Mozilla Otari BYOK (Implemented)</strong></summary>

- [origin-a-concierge/lib/synthesizer.mjs](origin-a-concierge/lib/synthesizer.mjs) passes `stream: true` when an `onToken` callback is supplied, parsing SSE `data:` chunks progressively into `#synthesis-banner` while keeping `quarantineInlinePii()`, `assertNoSecrets()`, and Zero-Key deterministic fallback intact.

</details>

<details>
<summary><strong>6. Connect Peer Bridges to Live Open Civic Feeds & Publish <code>@aidmesh/private-filter</code></strong></summary>

- **Live Peer Directories:** Swap or augment `fetch('../data/clinics.json')` / `fetch('../data/shelters.json')` inside Origin B & C bridges with live CORS-enabled municipal 211 / OpenReferral HSDS APIs, real-time shelter occupancy endpoints, or FHIR `HealthcareService` catalogs without sending user PII off Origin A.
- **Reusable OSS Package:** Publish [packages/private-filter/](packages/private-filter/) to npm (`npm publish`) for external Open Agentic Web builders, keeping [origin-a-concierge/lib/private-filter.mjs](origin-a-concierge/lib/private-filter.mjs) byte-identical (verified automatically by [tests/conformance.test.mjs](tests/conformance.test.mjs)).

</details>

### Goal Expansion Plan (Winning 1st Place & Post-Challenge Evolution)

| Phase | Target Deliverable | Impact on Judging Criteria |
| :--- | :--- | :--- |
| **Go-Live Gate** | Deploy Origins A/B/C to 3 HTTPS static hosts, run `configure-origins.mjs`, verify with `verify-live-origins.mjs`, and record live Otari observations in [docs/OTARI_FEEDBACK.md](docs/OTARI_FEEDBACK.md) | Satisfies **Stage One Pass/Fail Gate** (public live URL + Open Agentic Web compliance + Otari feedback) |
| **Civic Mesh Expansion** | Add `origin-d-food-peer/` (food pantries) + OpenReferral HSDS JSON adapter (multi-hop B↔C handoff already live!) | Multiplies **Technological Implementation** & **Quality of the Idea** |
| **OSS Ecosystem & Accessibility** | Publish `@aidmesh/private-filter` to npm + add compact `@media print` wallet card summary | Boosts **Potential Impact** & **Design** |

> [!NOTE]
> After extending any agent, manifest, or peer bridge, always validate everything with:
> ```bash
> node --test packages/private-filter/test.mjs tests/conformance.test.mjs tests/bridge-execution.test.mjs tests/runtime-and-byok.test.mjs tests/configure-origins.test.mjs tests/http-and-bridge.test.mjs tests/agent-eval.test.mjs && node scripts/configure-origins.mjs --check
> ```

---

## Documentation & Resources

| Resource | Purpose |
| :--- | :--- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Multi-origin topology, JSON contracts, `website_*` DOM action schemas, and consent flow |
| [Context & working.md](Context%20%26%20working.md) | Full architectural context (**Why**, **What Is Agentified**, **How It Works** end-to-end) |
| [packages/private-filter/](packages/private-filter/README.md) | Reusable zero-dependency `@aidmesh/private-filter` OSS package (`filterPayload`, `assertNoSecrets`, `sha256Digest`, `filterWithAudit`) |
| [docs/WINNING_ROADMAP.md](docs/WINNING_ROADMAP.md) | Challenge rules, rubric alignment, gap audit, and deployment/submission roadmap |
| [docs/PROGRESS.md](docs/PROGRESS.md) | Overall project progress tracker across completed segments, tests, and remaining milestones |
| [docs/OTARI_FEEDBACK.md](docs/OTARI_FEEDBACK.md) | Mozilla Otari BYOK integration architecture and browser developer feedback |
| [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) | 90-second human-narrated demo walkthrough and screenshot checklist |
| [docs/DEVPOST_SUBMISSION.md](docs/DEVPOST_SUBMISSION.md) | Hackathon submission overview and built-with summary |
| [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md) | Pre-submission verification checklist |

---

## License

Apache-2.0 — See [origin-a-concierge/runtime/LICENSE](origin-a-concierge/runtime/LICENSE) for vendored runtime attribution.
