# AidMesh — Pre-Submission Checklist (`cognizant-agenticweb.devpost.com`)

Use this before submitting on Devpost (deadline **Jan 11, 2027 @ 8:00 AM PST / 9:30 PM IST**; submit 24h early).

---

## 1. Code Quality & Automated Tests
- [x] `node --test packages/private-filter/test.mjs tests/conformance.test.mjs tests/bridge-execution.test.mjs tests/runtime-and-byok.test.mjs tests/configure-origins.test.mjs tests/http-and-bridge.test.mjs tests/agent-eval.test.mjs` → **85 pass, 0 fail**
- [x] `node scripts/configure-origins.mjs --check` → passes with synced root + `.well-known/agent-manifest.json` + `.well-known/agent-card.json`
- [x] Zero hardcoded API keys in any file
- [x] `.gitignore` excludes `skills/`, `.vscode/`, `*.log`, `__pycache__/`

## 2. Open Agentic Web Spec Compliance (all 3 origins)
- [x] `/agent-manifest.json` AND `/.well-known/agent-manifest.json` synced on all 3 origins (`sly_data_policy.isolation_level: "strict"`, `allow_external_leak: false`)
- [x] `/.well-known/agent-card.json` published across all 3 origins + WebMCP (`navigator.modelContext`) tools registered on Origin A + MCP JSON-RPC 2.0 (`tools/list`, `tools/call`) supported across bridges
- [x] `aidmesh_concierge.network.json` executed declaratively via `runtime/runner.js` (`executeAgentNetwork`) with all 5 `website_*` actions (`website_parse_intent`, `website_read_intake`, `website_filter_fields`, `website_render_matches`, `website_answer_followup`)
- [x] `.well-known/nsdeploy.json` has `schema_version`, `site_url`, `identity`, `networks[]`, `exports[]`, `imports[]`
- [x] `bridge/action-bridge.html` validates `event.origin` against `ALLOWED_ORIGINS` before executing any action (Origin A blocks `read_sly_data` over both `nsdeploy-actions-v1` and MCP `tools/call`)
- [x] `<link rel="agent-manifest">` & `favicon.svg` present on every origin
- [x] `.nojekyll` & `_headers` (`Access-Control-Allow-Origin: *`) present on every origin

## 3. Privacy Model
- [x] PII fields (`name`, `phone`, `email`, `ssn_or_id`, `private_notes`) never cross `postMessage` or LLM prompts (`quarantineInlinePii` masks inline prompt PII too)
- [x] API keys stored only in `sessionStorage`, never `localStorage`, cookies, URL params, or logs
- [x] `assertNoSecrets()` guards outbound payloads before `postToBridge()`
- [x] Consent modal shown before every cross-origin peer call, with live optional-field toggles + SHA-256 recomputation

## 4. UI / UX & Agentic Interaction
- [x] Zero-Key mode works immediately with no API key
- [x] EN / ES language toggle preserves draft inputs, tab state, and filters cleanly
- [x] Natural-language goal prompt + 3 quick scenarios (Elena, Marcus, Sofía)
- [x] Segmented tabs (`Matches`, `System Map`, `Privacy Audit`) + calm pipeline + follow-up Q&A + verified civic directories across 8 cities (`OpenReferral HSDS v3`) + floating toasts
- [x] Result filter chips (`All`, `Clinics`, `Shelters`, `Walk-ins`, `ADA Only`) + Copy Address + `tel:` links + Bed Meter bars
- [x] Judge Security Sandbox: Leak Guard, Rogue Origin, Origin A Bridge Vault Probe, and **Verified Agent Eval Rubric** scorecard all work live
- [x] Autonomous Goal-Oriented Plan B Recovery re-opens Consent Card with updated JSON + SHA-256 on 0-match constrained queries
- [x] Deterministic Bilingual Crisis Escalation Guardrail (`role="alert"` Immediate Help Banner `911`/`988`/`211`) triggers strictly locally with 0% false positives on routine shelter queries
- [x] Progressive-enhancement bilingual Web Speech Voice Intake (`en-US`/`es-ES`, cleanly hidden when unsupported, quarantined via `quarantineInlinePii()`)

## 5. Performance
- [x] `<link rel="modulepreload">` covers all 9 Origin A ES module entrypoints
- [x] Dual-stack IPv4 + IPv6 server keeps localhost latency `< 50ms` average with `image/svg+xml` MIME support

## 6. Production HTTPS Deployment & Live Otari Verification
- [ ] Deploy Origin A (`origin-a-concierge/`) to GitHub Pages
- [ ] Deploy Origin B (`origin-b-clinic-peer/`) and Origin C (`origin-c-shelter-peer/`) to independent static CORS hosts (Cloudflare Pages / Netlify)
- [ ] Run `node scripts/configure-origins.mjs --origin-a https://... --origin-b https://... --origin-c https://...` and `--check`
- [ ] Verify live Incognito cross-origin execution across all 3 HTTPS domains
- [ ] Test Mozilla Otari key (`https://api.otari.ai/api/v1` / `openai:gpt-4o-mini`) via **AI & Otari -> Test Otari Endpoint** and complete `docs/OTARI_FEEDBACK.md`

## 7. Devpost Submission Package
- [x] **GitHub repo** public with all changes pushed (`https://github.com/shikhar-gangwar/Agentify-Web`, `main`) + `@aidmesh/private-filter` documented
- [ ] **YouTube Demo Video** uploaded publicly (`<= 1:45`, `< 2:00` limit, **natural human narration — NO AI voice**)
- [ ] **7 Screenshots** uploaded (`docs/DEMO_SCRIPT.md` shot list)
- [ ] **Title, Description, Built With, Public Live URL, Repo URL, Otari Feedback** submitted on `https://cognizant-agenticweb.devpost.com/`
