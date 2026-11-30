# AidMesh — Winning Roadmap & Challenge Blueprint (`cognizant-agenticweb.devpost.com`)

> Complete segmented path tailored to the official **Cognizant Open Agentic Web Challenge** rules, judging criteria, Mozilla Otari integration, and Open Agentic Web specification.

---

## 1. Official Challenge Snapshot

| Item | Verified Challenge Detail |
| :--- | :--- |
| **Event** | **Open Agentic Web Challenge** hosted by **Cognizant**, in collaboration with **Cognizant AI Lab**, **MIT Media Lab NANDA**, **Mozilla (Otari)**, and **AWS** |
| **Portal** | `https://cognizant-agenticweb.devpost.com/` |
| **Submission Period** | **Nov 11, 2026 – Jan 11, 2027 @ 8:00 AM PST** (`9:30 PM IST` / `16:00 UTC`) |
| **Judging Period** | **Jan 11, 2027 – Jan 18, 2027** |
| **Winners Announced** | **~Jan 19, 2027** (aligned with **World Economic Forum — Davos**) |
| **Total Prize Pool** | **$13,000 USD** (Cash + Mozilla Otari Credits + Swag + Social Promotion) |
| **1st Place** | **$5,000 USD + $1,500 Mozilla Otari credits** + Swag + Social Promotion |
| **2nd Place** | **$3,000 USD + $750 Mozilla Otari credits** + Swag + Social Promotion |
| **3rd Place** | **$2,000 USD + $500 Mozilla Otari credits** + Swag + Social Promotion |
| **Employee Prize** | **$250 Mozilla Otari credits** (Cognizant internal track) |

### Two-Stage Judging Rubric

1. **Stage One — Strict Pass / Fail Gate:**
   - Strictly complies with the **Open Agentic Web MVP Specification** (`github.com/cognizant-ai-labs/agentic-web`).
   - Runs purely on standard web technologies in current browsers with a **publicly accessible working URL**.
   - Released under an **open-source license** (Apache-2.0 across AidMesh + reusable OSS package).
2. **Stage Two — Four Equally Weighted Pillars:**
   - **Technological Implementation (25%)**: Depth & correctness of Open Agentic Web execution, manifest discovery, Neuro-SAN graph routing, cross-origin bridges, `sly_data` isolation, and Mozilla Otari BYOK support.
   - **Design (25%)**: Coherent, approachable, motion-rich consumer product rather than a brittle prototype.
   - **Potential Impact (25%)**: Real-world human problem solved **+ reusable open-source developer tools** shared back to the Open Agentic Web ecosystem (`@aidmesh/private-filter`).
   - **Quality of the Idea (25%)**: Creative federated web pattern proving personal agents and independent civic peers need zero central database.

### Strict Submission Rules Checklist
- Working **Public Live URL** (must operate out of the box with zero API key upfront, plus optional Otari BYOK).
- **Open-Source Repository URL** + standalone reusable tool documentation.
- High-resolution **Screenshots**.
- **Public YouTube Demo Video under 2:00 (`<= 1:45` target)**: **MANDATORY human voice narration by creator (AI voices are NOT permitted)**.
- Detailed project write-up + **Mozilla Otari feedback** (captured in `docs/OTARI_FEEDBACK.md`).

---

## 2. Gap Audit — What Was Missing & What We Upgraded

| Area | Earlier Gap | Remediation Applied |
| :--- | :--- | :--- |
| **Spec Dual Discovery** | Only `/agent-manifest.json` existed; `/.well-known/agent-manifest.json` was missing | Added synced `.well-known/agent-manifest.json` on all 3 origins (`8001`, `8002`, `8003`), enforced by `configure-origins.mjs --check` & `conformance.test.mjs` |
| **Origin A (`:8001`) Agentification** | `site.js` loaded `aidmesh_concierge.network.json` statically without wiring `runner.js` or natural-language planning | Wired `runner.js` (`buildToolTable`, `executeActionStep`), added `lib/agent-planner.mjs` (`website_parse_intent` + `website_answer_followup`), live SVG Neuro-SAN graph tab, and follow-up concierge Q&A |
| **Origin A Action Bridge** | Only exposed basic `ping` and short `get_capabilities` | Upgraded `origin-a-concierge/bridge/action-bridge.html` with `discover_network` and active `read_sly_data` block proof tested from Privacy Audit tab |
| **Mozilla Otari API Integration** | Generic `gpt-4o-mini` placeholder without Otari `provider:model` conventions or live endpoint probe | Added `openai:gpt-4o-mini`, `anthropic:claude-3-5-sonnet`, `meta-llama/Llama-3.1-8B-Instruct` presets + live `GET /models` **Test Otari Endpoint** button |
| **UI Calmness & Motion** | Crowded stacked right-hand panels & plain checkboxes | Rebuilt with sticky glass topbar, expandable Mesh status pill, tactile switches, segmented tabs (`Matches` \| `Agent Mesh (:8001)` \| `Privacy Audit`), live SVG animated dataflow edges, copy-address buttons, and floating glass toasts |
| **SVG MIME Type** | Windows registry `.svg` MIME risk + missing `favicon.svg` | Added `favicon.svg` on `:8001`–`:8003` + explicit `.svg -> image/svg+xml` in `scripts/dev-cors-server.py` (verified via HTTP test suite) |
| **Automation Tests** | 55 tests did not verify `agent-planner`, `/.well-known/agent-manifest.json`, or `favicon.svg` | Expanded suite to **73/73 passing tests** across unit, spec conformance, VM bridge execution, SSE BYOK streaming, origin-config rewriting, and dual-stack live HTTP latency |

---

## 3. Segmented Path to 1st Place (`Segment 0` → `Segment 7`)

### Segment 0: Foundation, Rules & Spec Architecture — `[DONE]`
- **Files:** `.agents/rules/open-agentic-web.md`, `docs/ARCHITECTURE.md`, `README.md`, `.editorconfig`, `.gitignore`
- **Outcome:** Locked non-negotiable browser-only, `sly_data` strict isolation, and Zero-Key + BYOK invariants.

### Segment 1: Origin A Coordinator Runtime (`:8001`) — `[DONE & UPGRADED]`
- **Files:** `origin-a-concierge/agent-manifest.json`, `.well-known/agent-manifest.json`, `.well-known/nsdeploy.json`, `aidmesh_concierge.network.json`, `links.json`, `runtime/*`, `bridge/action-bridge.html`
- **Outcome:** Publishes dual manifests, 3-agent Neuro-SAN graph (`intake_coordinator`, `privacy_gatekeeper`, `match_synthesizer`), 5 live `website_*` actions via `runner.js`, and explicit cross-origin `sly_data` denial on its action bridge.

### Segment 2: Independent Cross-Origin Peers (`:8002` & `:8003`) — `[DONE & UPGRADED]`
- **Files:** `origin-b-clinic-peer/*`, `origin-c-shelter-peer/*`, `scripts/dev-cors-server.py`
- **Outcome:** Two sovereign CORS `*` static origins covering 6 cities (`Portland`, `Salem`, `Seattle`, `New York`, `Austin`, `Chicago`), ADA/language/walk-in/bed-meter metadata, and cohesive peer status pages.

### Segment 3: Reusable OSS Privacy Package (`@aidmesh/private-filter`) — `[DONE]`
- **Files:** `packages/private-filter/index.mjs`, `package.json`, `README.md`, `test.mjs`, parity copy `origin-a-concierge/lib/private-filter.mjs`
- **Outcome:** Zero-dependency ES module + Web Crypto / `node:crypto` canonical SHA-256 audit + recursive secret/PII scanner (`PrivacyViolationError`), ready to share cleanly for Devpost *Potential Impact* points.

### Segment 4: Agentic UX, Motion & Conversational Planning — `[DONE & UPGRADED]`
- **Files:** `origin-a-concierge/lib/agent-planner.mjs`, `lib/synthesizer.mjs`, `lib/i18n.mjs`, `runtime/ui.js`, `site.js`, `styles.css`, `index.html`
- **Outcome:** Bilingual (`EN`/`ES`) natural-language prompt extraction with automatic PII quarantine, live animated Neuro-SAN SVG topology tab, keyboard-trapped Consent Card, follow-up concierge chat, filter chips, print-ready care summary, and Judge Security Sandbox.

### Segment 5: Automated Spec & Latency Verification — `[DONE]`
- **Files:** `tests/conformance.test.mjs`, `tests/bridge-execution.test.mjs`, `tests/runtime-and-byok.test.mjs`, `tests/configure-origins.test.mjs`, `tests/http-and-bridge.test.mjs`, `scripts/verify-live-origins.mjs`, `scripts/browser-e2e.mjs`, `.github/workflows/conformance.yml`
- **Verify:**
  ```bash
  node scripts/configure-origins.mjs --check
  node --test packages/private-filter/test.mjs tests/conformance.test.mjs tests/bridge-execution.test.mjs tests/runtime-and-byok.test.mjs tests/configure-origins.test.mjs tests/http-and-bridge.test.mjs
  ```
- **Outcome:** **73/73 passing** in `< 700ms`; `< 50ms` average localhost latency via dual-stack HTTP/1.1 keep-alive server.

### Segment 6: Public Multi-Origin HTTPS Deployment & Live Otari Verification — `[NEXT · ACTION REQUIRED]`
- **Goal:** Move from `localhost:8001–8003` to 3 separate live HTTPS static origins and test live **Mozilla Otari** credits end-to-end.
- **Exact Steps:**
  1. **Public GitHub Repo (`[DONE]`):** https://github.com/shikhar-gangwar/Agentify-Web (`main`, CI green).
  2. Deploy **Origin A** (`origin-a-concierge/`) to GitHub Pages (with `.nojekyll` preserving `.well-known/`) or Cloudflare Pages.
  3. Deploy **Origin B** (`origin-b-clinic-peer/`) and **Origin C** (`origin-c-shelter-peer/`) to two independent Cloudflare Pages or Netlify origins (reading `_headers` for `Access-Control-Allow-Origin: *`).
  4. Rewrite all manifests, `.well-known/agent-manifest.json`, `.well-known/nsdeploy.json`, `links.json`, and `bridge/action-bridge.html` allowlists in one command:
     ```bash
     node scripts/configure-origins.mjs \
       --origin-a https://<your-concierge-origin> \
       --origin-b https://<your-clinic-peer-origin> \
       --origin-c https://<your-shelter-peer-origin>
     node scripts/configure-origins.mjs --check
     ```
  5. Open the public Origin A URL in a fresh Incognito tab:
     - Verify Zero-Key demo (`Elena` prompt & Consent Card) fetches HTTPS Origins B & C cleanly with zero CORS errors.
     - Paste your **Mozilla Otari** key (`https://api.otari.ai/api/v1`, model `openai:gpt-4o-mini`), click **Test Otari Endpoint**, run a follow-up question, and finalize notes in `docs/OTARI_FEEDBACK.md`.

### Segment 7: Human-Narrated Demo Video, Screenshots & Devpost Submission — `[FINAL · BY JAN 10, 2027]`
- **Goal:** Submit a complete, rule-compliant Devpost entry **24+ hours before Jan 11, 2027 @ 8:00 AM PST**.
- **Exact Steps:**
  1. Follow `docs/DEMO_SCRIPT.md` to record a crisp `<= 1:45` YouTube video using **your own natural human voice** (never AI TTS — disqualified per Devpost rules).
  2. Capture the 7 1080p screenshots listed in `docs/DEMO_SCRIPT.md` (`Ask Agent`, `Consent Card`, `Matches + Follow-up`, `Agent Mesh SVG`, `Privacy Audit Guardrails`, `DevTools Network Tab`, `73/73 Test Output`).
  3. Paste project copy from `docs/DEVPOST_SUBMISSION.md` + `docs/OTARI_FEEDBACK.md` into `https://cognizant-agenticweb.devpost.com/` and verify every box in `docs/SUBMISSION_CHECKLIST.md`.
