---
trigger: manual
---

# Workflow 04 – Product UI & Zero-Key Mode

## Steps

1. Build the intake form UI in `origin-a-concierge/index.html` and `styles.css`.
2. Wire form submission in `site.js` to invoke `website_read_intake` → `website_filter_fields` → `website_render_matches`.
3. In zero-key mode, return hardcoded demo matches so the app works without an API key.
4. Add BYOK button that stores the key in `sessionStorage` only.
5. Add privacy badge (🔒) showing data locality status.
6. Verify: form submits, demo results render, no console errors, no network calls to external APIs.
