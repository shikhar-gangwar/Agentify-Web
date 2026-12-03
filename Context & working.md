# AidMesh — Context & Working Guide

> Complete architectural context, design rationale (**Why**), agentification model (**What Is Agentified**), and end-to-end technical workflow (**How It Works**) for **AidMesh**.

---

## 1. Why AidMesh Exists (Context & Core Thesis)

### The Real-World Problem
People seeking emergency shelter, free medical clinics, or crisis support often encounter fragmented local directories and invasive intake forms. Every lookup risks scattering sensitive personal details—full names, phone numbers, email addresses, government/case IDs, and medical notes—across unfamiliar third-party servers.

Conventional "AI wrapper" apps make this worse by forwarding raw user intake directly into a centralized backend database and third-party LLM prompts.

### The Open Agentic Web Solution
**AidMesh** turns that architecture inside out for the **Cognizant Open Agentic Web Challenge**:

1. **Zero Server-Side Agent Runtime**: All orchestration runs 100% inside the visitor's browser using standard HTML5, CSS3, ES Modules, and declarative JSON. The only server-side requirement is static file hosting with CORS headers (`Access-Control-Allow-Origin: *`).
2. **Browser Tab as Sole Privacy Enclave (`sly_data`)**: Personal PII and optional API keys stay strictly inside tab-scoped `sessionStorage` on Origin A (`origin-a-concierge/`) and wipe automatically on tab close or via **Clear session**.
3. **Sovereign Community Peers**: Clinics (`origin-b-clinic-peer/`) and shelters (`origin-c-shelter-peer/`) publish lightweight static directories and deterministic eligibility rules on their own independent origins—holding **zero user PII**.
4. **Zero-Key Instant Usability + Optional BYOK**: Everything works out of the box with **zero API key** via deterministic local NLP, matching, synthesis, and Q&A. Bringing a **Mozilla Otari** (`https://api.otari.ai/api/v1`) or OpenAI-compatible key upgrades natural-language parsing and synthesis using **only anonymized criteria and public match records**.

---

## 2. What Is Agentified (Across All 3 Origins)

In the **Open Agentic Web** model, an "agentified website" is a static web origin that publishes machine-readable identity, capability contracts, a declarative agent graph, and a cross-origin communication bridge so browsers and agents can discover and invoke it safely.

| Origin | Port | Agent Identity | Declarative Network & Agents | Exposed Capabilities & Actions | Holds User PII? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Origin A** (`origin-a-concierge/`) | `:8001` | `aidmesh_concierge` | `aidmesh_concierge.network.json`:<br>• `intake_coordinator` (`front_man`)<br>• `privacy_gatekeeper` (`middleware`)<br>• `match_synthesizer` (`synthesizer`) | Local DOM actions:<br>`website_parse_intent`<br>`website_read_intake`<br>`website_filter_fields`<br>`website_render_matches`<br>`website_answer_followup`<br>WebMCP: `registerWebMcpTools()` (`navigator.modelContext`)<br>Bridge & MCP: `ping`, `get_capabilities`, `discover_network`, `tools/list`, `tools/call` *(blocks `read_sly_data`)* | **Yes — strictly local `sessionStorage`** |
| **Origin B** (`origin-b-clinic-peer/`) | `:8002` | `clinic_eligibility` | `clinic_eligibility.network.json`:<br>• `clinic_lookup_agent` (`front_man`, `tools: ["shelter_peer"]`) | `lookup_clinics` (**13** verified HSDS v3 clinics across **8** cities), single-hop `B→C` referral (`max_hop_depth: 1`), MCP `tools/list` / `tools/call`, `ping`, `get_capabilities`, `discover_network` | **No** |
| **Origin C** (`origin-c-shelter-peer/`) | `:8003` | `shelter_availability` | `shelter_availability.network.json`:<br>• `shelter_lookup_agent` (`front_man`) | `lookup_shelters` (**15** verified HSDS v3 shelters across **8** cities, enforces `MAX_HOP_DEPTH = 1`), MCP `tools/list` / `tools/call`, `ping`, `get_capabilities`, `discover_network` | **No** |

### Reusable Open-Source Privacy Layer (`@aidmesh/private-filter`)
- `packages/private-filter/index.mjs` (byte-identical to `origin-a-concierge/lib/private-filter.mjs`) is a zero-dependency isomorphic ES module using Web Crypto (`crypto.subtle`) in browsers and `node:crypto` in Node.js.
- It provides `filterPayload()`, `assertNoSecrets()` (`PrivacyViolationError`), `canonicalize()`, `sha256Digest()`, and `filterWithAudit()`.

---

## 3. How AidMesh Works (Step-by-Step Architecture)

```mermaid
sequenceDiagram
  autonumber
  participant User as Browser User
  participant A as Origin A :8001 (site.js + runtime)
  participant Sly as sessionStorage (sly_data)
  participant Filter as private-filter.mjs
  participant Consent as Consent Card Modal
  participant B as Origin B :8002 Bridge
  participant C as Origin C :8003 Bridge
  participant Otari as Otari BYOK (Optional)

  A->>B: CORS fetch (/.well-known/nsdeploy.json, /agent-manifest.json, /links.json)
  A->>C: CORS fetch (/.well-known/nsdeploy.json, /agent-manifest.json, /links.json)
  A->>B: postMessage("nsdeploy-actions-v1", get_capabilities & discover_network)
  A->>C: postMessage("nsdeploy-actions-v1", get_capabilities & discover_network)

  User->>A: Enters natural goal or form intake (+ optional private notes)
  A->>Sly: website_parse_intent() & website_read_intake() quarantine PII locally
  A->>Filter: website_filter_fields() keeps allowlisted fields + assertNoSecrets() + SHA-256
  A->>Consent: Shows peers, B->C hop fields, locked fields, toggles & JSON/SHA-256 proof
  User-->>Consent: Approves (or Cancels with 0 bytes transferred)

  Consent->>B: Hidden iframe postMessage("lookup_clinics", approvedPayload)
  Consent->>C: Hidden iframe postMessage("lookup_shelters", approvedPayload)
  B->>C: Single-hop (max_hop_depth: 1) lookup_shelters with ONLY [city, ada_required, language]
  C-->>B: Co-located shelter summary
  B-->>A: nsdeploy-response (clinics + colocated_shelter_hop)
  C-->>A: nsdeploy-response (shelters + bed counts)

  alt Zero-Key Mode (Default)
    A->>A: deterministicSynthesize() & answerFollowupQuestion()
  else Optional Otari / BYOK Active
    A->>Otari: POST /chat/completions (stream: true) with sanitized matches ONLY (0 PII)
  end
  A->>User: website_render_matches() + Printable Summary + Audit Trace
```

### Stage 1: Static Spec Artifacts & Cross-Origin Discovery
Every origin publishes the complete Open Agentic Web file set:
- `<link rel="agent-manifest" type="application/json" href="/agent-manifest.json">` and `<link rel="icon" type="image/svg+xml" href="/favicon.svg">` in `index.html`
- `/agent-manifest.json` and byte-synced `/.well-known/agent-manifest.json`
- `/.well-known/nsdeploy.json` (`schema_version`, `protocol: "nsdeploy-link/v1"`, `site_url`, `identity`, `networks[]`, `exports[]`, `imports[]`) and `/.well-known/agent-card.json` (A2A card with `sly_data_isolation: "strict"`)
- `<network_name>.network.json` (data-only Neuro-SAN agent definitions—no executable code in JSON)
- `links.json` (Origin A binds `clinic_peer` and `shelter_peer`; Origin B binds `shelter_peer`; Origin C is `{}`)
- `.nojekyll` (ensures GitHub Pages preserves `.well-known/`) and `_headers` (`Access-Control-Allow-Origin: *`)
- `bridge/action-bridge.html` (cross-origin `postMessage` iframe handler supporting both `nsdeploy-actions-v1` and **MCP JSON-RPC 2.0** `tools/list` / `tools/call`)

### Stage 2: Runtime Boot, Declarative Graph Plan & WebMCP
When Origin A (`origin-a-concierge/site.js`) loads:
1. `<link rel="modulepreload">` hints load `site.js`, `runtime/*.js`, and `lib/*.mjs` in parallel.
2. `initRuntime()` registers all 5 `website_*` DOM actions in `runtime/engine.js` and maps them against `aidmesh_concierge.network.json` via `buildToolTable()` and `buildExecutionPlan()` in `runtime/runner.js`. `registerWebMcpTools()` registers safe non-PII tools via `navigator.modelContext` when available.
3. `discoverPeers()` validates each destination in `links.json` against `manifest.allowed_peers` using `_assertAllowedPeer()`, then fetches peer `nsdeploy.json`, `agent-manifest.json`, and `links.json` concurrently over CORS.
4. Non-blocking `invokePeerAction()` calls send `get_capabilities` and `discover_network` over hidden `<iframe>` bridges (`runtime/action-transport.js`) so `resolvePeerAction()` dynamically determines each peer's action name rather than relying solely on hardcoded strings.
5. Submitting a search invokes `executeAgentNetwork(state.network, ...)` in `runtime/runner.js`, which traverses the Neuro-SAN graph declaratively (`intake_coordinator` → `privacy_gatekeeper` → `consent_gate` → peer bridges → `match_synthesizer`).

### Stage 3: Natural-Language Intake & Hardened PII Quarantine
- Typing a plain-English or Spanish goal triggers `website_parse_intent` in `origin-a-concierge/lib/agent-planner.mjs`:
  1. `quarantineInlinePii()` extracts SSNs (`XXX-XX-XXXX`), DOBs (`born` / `DOB` / `MM/DD/YYYY` / `YYYY-MM-DD`), street addresses (`727 W Burnside St`), emails, US/international phone numbers, and self-introduced names (including lowercase `"i am maria gonzalez"`, while guarding descriptors/languages/cities like `Spanish` or `Portland`) and replaces them with `[REDACTED_*]` placeholders.
  2. Quarantined values are stored strictly in Origin A's `sly_data` (`sessionStorage` key `aidmesh_sly:private_profile`) and shown in the local-only vault form fields.
  3. `deterministicParseIntent()` (or optional BYOK extraction on the redacted prompt only) populates clean search fields across 8 cities (`city`, `age`, `needs`, `language`, `uninsured`, `family_household`, `ada_required`).
- Submitting the form invokes `executeAgentNetwork()`, triggering `website_read_intake` to persist form values in `sessionStorage` (`aidmesh_sly:private_profile` and `aidmesh_intake`).

### Stage 4: Privacy Gatekeeper & Explicit Consent Card
Before any peer `<iframe>` is mounted:
1. `website_filter_fields` invokes `filterWithAudit()` from `lib/private-filter.mjs`:
   - Allowlists strictly `['city', 'age', 'needs', 'language', 'uninsured', 'family_household', 'ada_required']`.
   - Records `redactedKeys` (`name`, `phone`, `email`, `ssn_or_id`, `private_notes`).
   - Runs `assertNoSecrets()` recursively to fail closed (`PrivacyViolationError`) if any API token (`sk-`, `otari_`, `Bearer`, `ghp`, `AIza`, `AKIA`, JWTs, 32+ char tokens), SSN, DOB, street address, email, or phone slipped into an allowlisted field.
   - Computes a deterministic canonical `sha256Digest()`.
2. `renderConsentModal()` (`runtime/ui.js`) displays:
   - Exact peer origins and actions (`lookup_clinics`, `lookup_shelters`), including any `B→C` multi-hop (`max_hop_depth: 1` · `city, ada_required, language`).
   - Live optional filter checkboxes that recompute the JSON preview, `B→C` hop fields, and SHA-256 hash in real time.
   - **Cancel** aborts cleanly with **0 bytes** leaving Origin A; **Approve & Search** proceeds.

### Stage 5: Cross-Origin Bridge Execution & Bounded Multi-Hop (`B→C`)
1. `invokePeerAction()` (`runtime/action-transport.js`) mounts hidden `<iframe>` elements pointed at each peer's `bridge/action-bridge.html` and dispatches `requestId`-correlated `nsdeploy-actions-v1` messages with explicit `targetOrigin`.
2. **Origin-side enforcement**: Each bridge validates `event.origin` against `ALLOWED_ORIGINS` before executing any action and rejects untrusted origins silently.
3. **Origin B (`lookup_clinics`)**:
   - Normalizes city aliases (`pdx`, `nyc`) and US state suffixes (`Portland OR`, `Salem OR`), scores clinics by eligibility (`min_age`, `accepts_uninsured`, `ada_accessible`, `languages`), and returns ranked records.
   - Simultaneously executes `queryShelterPeerHop()` (`max_hop_depth: 1`) against Origin C (`links.json -> shelter_peer`) via a hidden `<iframe>`, strictly filtering forwarded fields down to `['city', 'ada_required', 'language']` (`hop_depth: 1`).
4. **Origin C (`lookup_shelters`)**:
   - Enforces `MAX_HOP_DEPTH = 1` (rejects `hop_depth > 1`), filters out full shelters (`beds_available === 0` unless `include_full` is set), evaluates age/family/ADA/language eligibility, and returns ranked bed counts.
5. **Origin A Bridge Guard (`read_sly_data` block)**:
   - Origin A's `bridge/action-bridge.html` exposes `ping`, `get_capabilities`, and `discover_network`, and actively returns `{ blocked: true, isolation_level: 'strict', error: 'Access denied...' }` on `read_sly_data`.

### Stage 6: Match Rendering, Synthesis & Follow-Up Concierge Q&A
1. `website_render_matches` escapes all external peer strings with `escapeHTML()` and renders clinic and shelter cards with bed capacity bars, spoken languages, ADA/walk-in badges, transit directions, `tel:` links, copy-address buttons, and `Co-located shelter hop` pills.
2. `match_synthesizer` (`lib/synthesizer.mjs`) generates a concise summary:
   - **Zero-Key Mode**: `deterministicSynthesize()` produces bilingual EN/ES highlights locally.
   - **Otari BYOK Mode**: If an `otari_key` is saved in `sessionStorage`, `synthesizeMatches()` calls `${endpoint}/chat/completions` with `stream: true`, streaming SSE token deltas into `#synthesis-banner` (passing zero user PII and falling back gracefully to `byok-fallback` on HTTP errors).
3. `website_answer_followup` (`answerFollowupQuestion()`) answers follow-up questions (`Walk-ins?`, `Open 24/7?`, `Transit?`, `Checklist`, or multi-constraint questions like *"Which clinic speaks Spanish and what transit goes there?"*) strictly over sanitized eligible matches.

---

## 4. UI Craft, Bilingual UX & Built-In Security Verification

- **Design System (`origin-a-concierge/styles.css` & `lib/icons.mjs`)**: Warm neutral `#fafaf9` canvas, crisp `#ffffff` surfaces, `1px` hairline borders, single Pine Teal `#0f766e` accent, `tabular-nums` alignment, strict `8px` spacing tokens, minimal `1.75px` stroke SVG icons, calm human-readable primary tab labels (`Matches`, `System Map`, `Privacy Audit`), verified clinic/shelter source links, and `100/100` Lighthouse scores across Accessibility, Best Practices, SEO, and Agentic Browsing.
- **Bilingual (`EN`/`ES`) State Preservation (`lib/i18n.mjs`)**: Switching between English and Spanish updates UI labels, Consent Card copy, match cards, BYOK drawer messages, and Zero-Key synthesis without losing draft inputs or results.
- **Agent Mesh (`:8001`) Tab**: Interactive SVG topology visualizing the `Origin A Strict Privacy Boundary`, `sly_data Vault`, local agents, `B→C hop (depth 1 · non-PII)` edge, verified bridge capabilities, and `runner.js` `Registered ✓` tool status table.
- **Privacy Audit Tab (Judge Sandbox)**: Displays locked `sly_data` keys vs. outbound JSON + SHA-256 digest, trace log (`Multi-Hop B→C`, `Bridge`, `Synthesis`), and three live security buttons:
  - **Test secret block** (`assertNoSecrets` blocks simulated `otari_` token)
  - **Test rogue origin** (`_assertAllowedPeer` blocks `https://untrusted-broker.example/steal`)
  - **Test vault isolation** (Origin A bridge refuses cross-origin `read_sly_data`)

---

## 5. Key Repository Files & Verification Tooling

| File / Directory | Purpose |
| :--- | :--- |
| `origin-a-concierge/` | Coordinator app (`index.html`, `styles.css`, `site.js`, `runtime/*`, `lib/*`, manifests, `bridge/action-bridge.html`) |
| `origin-b-clinic-peer/` | Free Clinic Peer (`data/clinics.json`, manifests, `links.json`, `bridge/action-bridge.html`, landing `index.html`) |
| `origin-c-shelter-peer/` | Emergency Shelter Peer (`data/shelters.json`, manifests, `bridge/action-bridge.html`, landing `index.html`) |
| `packages/private-filter/` | Reusable zero-dependency `@aidmesh/private-filter` OSS package + unit tests |
| `scripts/dev-cors-server.py` | Dual-stack (`127.0.0.1` + `::1`) HTTP/1.1 CORS static dev server (`:8001`–`:8003`) |
| `scripts/configure-origins.mjs` | Rewrites manifests, `.well-known/*`, `links.json`, and `ALLOWED_ORIGINS` between `localhost` and HTTPS |
| `scripts/verify-live-origins.mjs` | Live HTTP `200`, CORS `*`, `OPTIONS` preflight, manifest parity, and secret-hygiene verifier |
| `scripts/browser-e2e.mjs` | Headless Chrome/Edge CDP end-to-end verifier (`1440×900` desktop + `390×844` mobile) |
| `tests/` | **85/85** passing tests across `conformance.test.mjs`, `bridge-execution.test.mjs`, `runtime-and-byok.test.mjs`, `configure-origins.test.mjs`, `http-and-bridge.test.mjs`, and `agent-eval.test.mjs` (plus Crisis Escalation Guardrail, Plan B Recovery, Web Speech Voice Intake, and Privacy Audit Eval Scorecard) |
| `.github/workflows/conformance.yml` | GitHub Actions CI running Node 20 conformance/bridge/BYOK suites + Python 3.11 live HTTP/CORS checks |
