---
trigger: manual
---

# Workflow 05 – Deploy, CORS & Otari Integration

## Steps

1. Create `scripts/dev-cors-server.py` serving three origins on ports 8001-8003 with `Access-Control-Allow-Origin: *`.
2. Test cross-origin fetches from Origin A to B and C manifests.
3. When BYOK key is present in `sessionStorage`, route LLM calls through Otari (`https://api.otari.ai/api/v1`).
4. Ensure API key never appears in any JSON file, URL, log, or cross-origin payload.
5. Prepare GitHub Pages deployment config (3 repos or 3 dirs with CORS headers via `_headers` file).
6. Verify: `python scripts/dev-cors-server.py` starts all three servers, manifests return HTTP 200.
