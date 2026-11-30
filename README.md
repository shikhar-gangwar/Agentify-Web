<div align="center">

# 🛡️ AidMesh — Agentify Web Concierge

**Privacy-First, Multi-Origin Civic Aid Routing on the Open Agentic Web**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-0f766e?style=flat-square)](origin-a-concierge/runtime/LICENSE)
[![Spec: Open Agentic Web v0.2](https://img.shields.io/badge/Open_Agentic_Web-v0.2-0369a1?style=flat-square)](docs/ARCHITECTURE.md)
[![Runtime: Zero Backend](https://img.shields.io/badge/Backend_Required-Zero-16a34a?style=flat-square)](#architecture--privacy-boundary)
[![Mode: Zero-Key Ready](https://img.shields.io/badge/API_Key-Zero--Key_Ready_%2B_Otari_BYOK-d97706?style=flat-square)](#optional-ai-reasoning-zero-key--mozilla-otari-byok)
[![Tests: 64 Passing](https://img.shields.io/badge/Verified_Tests-64%2F64_Passing-15803d?style=flat-square)](#quick-start)

[Quick Start](#quick-start) &middot; [30-Second Judge Tour](#30-second-judge-tour) &middot; [Architecture](#architecture--privacy-boundary) &middot; [Security Model](#privacy--security-model) &middot; [Make It More Agentic](#making-the-project-more-agentic) &middot; [Docs](docs/WINNING_ROADMAP.md)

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
# 1. Run all 64 unit, conformance, bridge & live HTTP latency tests
node --test packages/private-filter/test.mjs tests/conformance.test.mjs tests/http-and-bridge.test.mjs

# 2. Verify origin URL & bridge allowlist consistency
node scripts/configure-origins.mjs --check

# 3. Launch all three dual-stack CORS origins (127.0.0.1 + ::1)
python scripts/dev-cors-server.py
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

1. **Plain-Language Intake + Auto PII Quarantine (`website_parse_intent`):**
   Type a natural goal containing accidental PII (e.g., `"My name is Elena Morales in Portland, OR, call 503-555-0192, family with baby wanting clinic and shelter tonight in Spanish"`) and click **Analyze & Prefill** — or click **Elena · Portland (Family)**. Names, phones, emails, and SSNs are quarantined strictly into local `sly_data`.
2. **Explicit User Consent Card:**
   Click **Review Consent & Find Help**. Toggle optional filters, verify which fields stay **Locked on Device**, and inspect the live canonical **JSON + SHA-256** proof before any peer `<iframe>` receives a byte.
3. **Parallel Cross-Origin Bridge Execution (`nsdeploy-actions-v1`):**
   Click **Approve & Query Peers**. Origin A queries `:8002` (`lookup_clinics`) and `:8003` (`lookup_shelters`) over validated `postMessage` channels, renders live bed meters & printable results, and answers follow-up questions (`Walk-ins?`, `Open 24/7?`, `Transit?`, `Checklist`) in `EN` or `ES`.
4. **Live Agent Mesh Inspector (`Agent Mesh (:8001)` Tab):**
   Inspect the **Origin A Strict Privacy Boundary** SVG topology — `sly_data Vault` stays sealed above the boundary while sanitized flows route from `privacy_gatekeeper` down to peer origins. Click any node to view its live Neuro-SAN JSON metadata and registered `website_*` table.
5. **Security Sandbox (`Privacy Audit` Tab):**
   Trigger **Simulate Secret / PII Leak**, **Simulate Rogue Origin**, and **Probe Origin A Bridge Isolation** to verify `assertNoSecrets()`, `_assertAllowedPeer()`, and Origin A's refusal of `read_sly_data` in real time.

</details>

---

## Key Highlights

| Capability | What It Does |
| :--- | :--- |
| **Bilingual Reactive UX (`EN` / `ES`)** | Motionable segmented tabs (`Matches` &middot; `Agent Mesh (:8001)` &middot; `Privacy Audit`), natural-language parser (`website_parse_intent`), follow-up concierge Q&A (`website_answer_followup`), 6 quick-city chips, live filters, copy-address buttons, and `window.print()` care plan output. |
| **Dual Discovery & Spec Artifacts** | Every origin publishes `/agent-manifest.json`, synced `/.well-known/agent-manifest.json`, `/.well-known/nsdeploy.json`, `<network>.network.json`, `links.json`, `.nojekyll`, `_headers`, `favicon.svg`, and `bridge/action-bridge.html`. |
| **Symmetric Inspection Bridges** | `:8001`, `:8002`, and `:8003` bridges expose `ping`, `get_capabilities`, and `discover_network` over `nsdeploy-actions-v1`, while Origin A actively blocks `read_sly_data`. |
| **Zero-Key Instant + Otari BYOK** | Full deterministic matching & synthesis works with **zero API key**; optional **Mozilla Otari** (`https://api.otari.ai/api/v1` with `provider:model` routing & `/models` check) enhances wording using zero-PII context. |
| **Sub-50ms Local Serving** | [scripts/dev-cors-server.py](scripts/dev-cors-server.py) runs dual-stack (`127.0.0.1` + `::1`) HTTP/1.1 keep-alive without reverse-DNS delays, paired with `<link rel="modulepreload">` hints in [index.html](origin-a-concierge/index.html). |

---

