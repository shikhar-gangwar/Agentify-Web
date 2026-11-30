# Architecture Overview for AidMesh

## 1. Multi-Origin Topology

AidMesh consists of **three independent static origins** served concurrently over dual-stack IPv4/IPv6 HTTP/1.1 with CORS headers during local development (`scripts/dev-cors-server.py`) or deployed independently with `_headers`:

| Origin | Port | Role | Bound Network |
|--------|------|------|---------------|
| `origin-a-concierge/` | **8001** | Personal Aid Concierge – stores sensitive intake in `sessionStorage` (`sly_data`), strips PII, renders Consent Card, coordinates peer bridges, and synthesizes guidance in EN/ES. | `aidmesh_concierge` |
| `origin-b-clinic-peer/` | **8002** | Free Clinic Eligibility Peer – evaluates non-PII eligibility (`city`, `age`, `uninsured`, `language`, `ada_required`) against multi-city `data/clinics.json`. | `clinic_eligibility` |
| `origin-c-shelter-peer/` | **8003** | Emergency Shelter Availability Peer – checks open bed capacity, family policies, language, and ADA access in multi-city `data/shelters.json`. | `shelter_availability` |

All three origins consist solely of static HTML, CSS, ES Modules, and JSON with **zero backend agent runtime**.

---

## 2. Required Static Artifacts (Per Origin)

Every origin publishes the complete Open Agentic Web artifact set:

- `agent-manifest.json` and synced `.well-known/agent-manifest.json` — declare `spec_version`, `name`, `front_man`, `network_definition_path`, `networks[]`, `llm_router`, `peer_policy`, `allowed_peers[]`, `sly_data_policy`, `actions.bridge`, and `capabilities`.
- `<network_name>.network.json` — data-only Neuro-SAN agent definition containing `sly_data_schema` and `agents[]` (`name`, `type`, `function`, `instructions`, `middleware[]`, `actions[]`).
- `links.json` — flat key-to-URL map binding `clinic_peer` and `shelter_peer` on Origin A, and `{}` on leaf peers.
- `.well-known/nsdeploy.json` — discovery descriptor (`schema_version`, `protocol`, `site_url`, `identity`, `networks[]`, `exports[]`, `imports[]`).
- `.nojekyll` — empty marker preventing GitHub Pages from ignoring `.well-known/`.
- `_headers` — static deployment CORS (`Access-Control-Allow-Origin: *`) and UTF-8 MIME configuration.
- `bridge/action-bridge.html` — cross-origin iframe message handler validating `event.origin` and speaking `nsdeploy-actions-v1` / `nsdeploy-response` (Origin A's bridge explicitly blocks `read_sly_data` to enforce `allow_external_leak: false`).
- `<link rel="agent-manifest" type="application/json" href="/agent-manifest.json">` and `favicon.svg` in HTML `<head>`.

Origin A additionally provides:
- `runtime/` — `engine.js`, `runner.js`, `ui.js`, `cruse.js`, `action-transport.js`, `LICENSE`
- `lib/private-filter.mjs` — parity-verified copy of `packages/private-filter/index.mjs`
- `lib/agent-planner.mjs` — PII-quarantining EN/ES natural-language goal parser (`website_parse_intent`) & follow-up concierge Q&A (`website_answer_followup`)
- `lib/synthesizer.mjs` — Zero-Key deterministic and optional Otari BYOK synthesizer
- `lib/i18n.mjs` — client-side English / Spanish UI dictionary

---

## 3. `website_*` DOM Action Contracts

| Action | Registered Handler Signature | Behavior |
|--------|------------------------------|----------|
| `website_parse_intent` | `({ prompt, lang }) => Promise<{ slots, quarantined, redactedPrompt, mode }>` | Extracts clean query slots from natural EN/ES goals while quarantining inline emails, phones, SSNs, or names into Origin A `sly_data` before any routing or LLM call. |
| `website_read_intake` | `() => { stored, fieldCount, privateFieldCount }` | Reads DOM intake inputs into isolated `sly_data` (`sessionStorage` keys `aidmesh_sly:private_profile` and `aidmesh_intake`). |
| `website_filter_fields` | `({ allowedFields }) => Promise<{ sanitized, redactedKeys, sha256 }>` | Invokes `filterWithAudit()` from `lib/private-filter.mjs`, stripping private fields, calling `assertNoSecrets()`, and hashing canonical JSON with SHA-256. |
| `website_render_matches` | `({ matches, lang }) => { rendered }` | Escapes all peer strings via `escapeHTML()` and renders structured Clinic and Shelter cards inside `#match-list`. |
| `website_answer_followup` | `({ question, lang }) => Promise<{ answer, mode }>` | Answers follow-up user questions over sanitized peer matches using deterministic local analysis or optional Mozilla Otari BYOK (`zero-PII`). |

---

## 4. Low-Latency Request Design

1. **Dual-Stack Keep-Alive Dev Server**: `scripts/dev-cors-server.py` binds both `127.0.0.1` and `::1` per port using HTTP/1.1 persistent connections and skips blocking `getfqdn()` reverse-DNS calls, keeping local requests in the low single-digit/tens of milliseconds range.
2. **Module Preloading**: `origin-a-concierge/index.html` declares `<link rel="modulepreload">` tags for `site.js`, `runtime/*.js`, and `lib/*.mjs` so browsers download the ES module dependency tree concurrently on initial load.
3. **Parallel Peer Discovery & Concurrent Bridge Queries**: `discoverPeers()` and post-consent `invokePeerAction()` dispatch requests concurrently via `Promise.all` / `Promise.allSettled`.

---

## 5. Privacy & Cross-Origin Consent Boundary

1. **Local Storage (`sly_data`)**: Sensitive intake (`name`, `phone`, `email`, `ssn_or_id`, `private_notes`) and optional API keys (`otari_key`) remain strictly in `sessionStorage` on Origin A.
2. **Allowlist Gate (`private-filter`)**: Outbound queries keep only consented fields (`city`, `age`, `needs`, `language`, `uninsured`, `family_household`, `ada_required`). `assertNoSecrets()` blocks accidental emails, phones, SSNs, or API keys before leaving Origin A.
3. **Policy Enforcement (`_assertAllowedPeer`)**: Origin A validates peer origins against `allowed_peers` in `agent-manifest.json` before rendering the Consent Card or spawning any peer iframe.
4. **Explicit User Consent Card**: Before any cross-origin `postMessage`, `renderConsentModal()` displays peer origins, actions, shared badges, locked local fields, interactive optional field toggles, and live SHA-256 recomputation.
5. **Isolated Bridge Protocol**: Hidden `<iframe>` elements pointing to `:8002/bridge/action-bridge.html` and `:8003/bridge/action-bridge.html` exchange `requestId`-correlated `nsdeploy-actions-v1` / `nsdeploy-response` messages with explicit `targetOrigin` and sender validation (`ALLOWED_ORIGINS`).
