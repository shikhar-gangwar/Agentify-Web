---
trigger: manual
---

# Workflow 01 – Scaffold Origin A Concierge

## Steps

1. Create `origin-a-concierge/` directory tree.
2. Vendor or shim the reference runtime into `origin-a-concierge/runtime/`.
3. Create spec JSON files: `agent-manifest.json`, `aidmesh_concierge.network.json`, `links.json`, `.well-known/nsdeploy.json`, `.nojekyll`.
4. Create `bridge/action-bridge.html` with origin validation and consent protocol.
5. Build UI files: `index.html` (with `<link rel="agent-manifest">`), `styles.css`, `site.js`.
6. In `site.js`, boot the runtime and register `website_read_intake`, `website_filter_fields`, `website_render_matches`.
7. Verify: open `http://localhost:8001` with zero console errors.
