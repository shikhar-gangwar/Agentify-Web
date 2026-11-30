---
trigger: always_on
description: Enforces Cognizant Open Agentic Web MVP Spec, browser-only execution, CORS compliance, sessionStorage key isolation, iframe+postMessage peer bridge, sly_data privacy channels, and zero-key fallback.
---

# Open Agentic Web Challenge — Non-Negotiable Engineering Rules

1. **Zero Server-Side Agent Runtime**: All agent orchestration MUST run in the browser using standard open web technologies (HTML5, CSS3, ES Modules, JSON). Never introduce Node/Express/Python backend servers for agent execution. The only server-side component is a static file host with CORS headers.

2. **Spec-Compliant Static Artifacts**: Every agentic origin MUST publish:
   - `agent-manifest.json` (networks with `name`, `front_man`, `network_definition_path`, `llm_router`, `peer_policy`, `allowed_peers`, `sly_data_policy`, `actions.bridge`, `capabilities`)
   - `<network_name>.network.json` (data-only Neuro SAN agent graph compiled from HOCON; no executable code inside JSON — agents have `name`, `function`, `instructions`, `middleware[]`, optional `sly_data_schema`)
   - `links.json` (flat key→URL map binding named peer references to concrete peer-network URLs)
   - `.well-known/nsdeploy.json` (peer discovery descriptor with `schema_version`, `site_url`, `identity`, `networks[]`, `exports[]`, `imports[]`)
   - `.nojekyll` (empty file at repo root so GitHub Pages never strips `.well-known/`)
   - `runtime/` (vendored reference browser runtime from `cognizant-ai-labs/agentic-web`, Apache-2.0)
   - `bridge/action-bridge.html` (cross-origin iframe action bridge using `postMessage` with protocol `nsdeploy-actions-v1`)
   - `<link rel="agent-manifest" type="application/json" href="/agent-manifest.json">` in HTML `<head>`

3. **Strict BYOK & Privacy Isolation**:
   - Visitor API keys (Mozilla Otari `https://api.otari.ai/api/v1` or OpenAI-compatible) MUST stay strictly in `sessionStorage` and be cleared on tab close.
   - NEVER serialize API keys or raw private user profiles into outbound peer requests, URLs, logs, or public JSON files.
   - Private data flows through the **`sly_data` channel** — a tool-mediated private data pipe that NEVER enters the LLM context. Only deterministic CodedTools (like `website_filter_fields`) can read/write `sly_data`.
   - `sly_data_policy.isolation_level` MUST be `"strict"` and `allow_external_leak` MUST be `false`.
   - Every cross-origin peer action MUST pass through an explicit **User Consent Card** showing the peer origin URL, capability, and exact allowlisted fields leaving the tab.

4. **Cross-Origin Peer Protocol (iframe + postMessage)**:
   - Cross-origin actions use hidden `<iframe>` elements pointing to the peer's `bridge/action-bridge.html`.
   - Communication uses `window.postMessage` with type `nsdeploy-actions-v1` (request) and `nsdeploy-response` (response).
   - The peer bridge MUST validate `event.origin` against an allowlist before executing any action.
   - The coordinator (Origin A) MUST check `allowed_peers` via `_assertAllowedPeer` before creating any peer iframe.
   - CORS `Access-Control-Allow-Origin: *` headers are still required on peer origins for manifest/JSON discovery fetches.

5. **Zero-Key Judge Mode**: The UI, deterministic `website_*` site actions, privacy field filter, consent cards, and sample multi-origin trace MUST work immediately with zero API key entered. Entering a Mozilla Otari or BYOK key upgrades reasoning to live LLM inference.

6. **Isomorphic Zero-Dependency OSS Module**: `packages/private-filter/` MUST use pure standard ES modules + Web Crypto / `node:crypto` with zero external runtime npm dependencies so it runs identically in browsers and `node --test`.
