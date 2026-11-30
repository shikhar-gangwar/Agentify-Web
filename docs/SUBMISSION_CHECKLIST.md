# AidMesh — Pre-Submission Checklist

Use this before hitting **Submit** on Devpost.

---

## 1. Code Quality
- [ ] `node --test packages/private-filter/test.mjs tests/conformance.test.mjs tests/http-and-bridge.test.mjs` → **55 pass, 0 fail**
- [ ] `node scripts/configure-origins.mjs --check` → passes with no errors
- [ ] Zero hardcoded API keys in any file (`git grep -r "sk-" -- '*.js' '*.mjs' '*.html'` → empty)
- [ ] `.gitignore` excludes `skills/`, `.vscode/`, `*.log`, `__pycache__/`

## 2. Open Agentic Web Spec Compliance (all 3 origins)
- [ ] `agent-manifest.json` has `spec_version`, `front_man`, `networks[]`, `sly_data_policy.isolation_level: "strict"`, `allow_external_leak: false`
- [ ] `.well-known/nsdeploy.json` has `schema_version`, `site_url`, `identity`, `networks[]`, `exports[]`, `imports[]`
- [ ] `bridge/action-bridge.html` validates `event.origin` against `ALLOWED_ORIGINS` before executing any action
- [ ] `<link rel="agent-manifest">` present in every `index.html`
- [ ] `.nojekyll` exists in every origin root
- [ ] `_headers` sets `Access-Control-Allow-Origin: *` on every origin

## 3. Privacy Model
- [ ] No PII field (name, phone, email, ssn_or_id, private_notes) appears in any `postMessage` payload
- [ ] API keys stored only in `sessionStorage`, never `localStorage`, cookies, URL params, or logs
- [ ] `assertNoSecrets()` guards every outbound payload before `postToBridge()`
- [ ] Consent modal shown before every cross-origin peer call
- [ ] SHA-256 digest re-computes when user toggles optional fields

## 4. UI / UX
- [ ] Zero-Key mode works with no API key (demo matches render from bridge data)
- [ ] EN / ES language toggle preserves all form draft values
- [ ] Quick-demo personas (Elena, Marcus) fill the form correctly
- [ ] Clinic cards show: name, address, hours, transit, languages, ADA badge, `tel:` link
- [ ] Shelter cards show: name, beds-available bar, family flag, transit, ADA badge
- [ ] Privacy guardrail buttons work: "Simulate Secret Leak" → PrivacyViolationError; "Simulate Rogue Origin" → _assertAllowedPeer error
- [ ] Responsive layout at 1440px, 768px, 390px (iPhone SE)

## 5. Performance
- [ ] All assets served with `Cache-Control: public, max-age=5` (dev) or long-lived (prod)
- [ ] `<link rel="modulepreload">` for all 6 ES module entrypoints in `index.html`
- [ ] Peer bridge responses arrive in < 100ms on localhost (verified by http-and-bridge tests)
- [ ] OPTIONS preflight returns 204 with CORS headers

## 6. Devpost Submission Form
- [ ] **Title:** AidMesh — Privacy-First Multi-Origin Civic Aid Matching
- [ ] **Tagline:** Browser-native, zero-backend, zero-tracking — connecting crisis resources across independent origins
- [ ] **What it does** text from `docs/DEVPOST_SUBMISSION.md` pasted in
- [ ] **Built With** tags: `html5`, `css3`, `javascript`, `open-agentic-web`, `web-crypto-api`, `postmessage`, `python`, `mozilla-otari`
- [ ] **Demo video** uploaded (90 s max, 1080p, narrated)
- [ ] **Screenshots** uploaded (7 from `docs/DEMO_SCRIPT.md` list)
- [ ] **GitHub repo URL** (public) linked — includes all 9 commits
- [ ] Team members added (if applicable)
- [ ] Challenge category confirmed: **Open Agentic Web Challenge**

## 7. Production Deployment (if deploying before submit)
- [ ] Origin A deployed to GitHub Pages (repo `aidmesh-concierge`)
- [ ] Origin B deployed to Cloudflare Pages / Netlify (independent site)
- [ ] Origin C deployed to Cloudflare Pages / Netlify (independent site)
- [ ] `node scripts/configure-origins.mjs --origin-a https://... --origin-b https://... --origin-c https://...` applied
- [ ] `node scripts/configure-origins.mjs --check` passes on production URLs
- [ ] Live cross-origin browser test passes (open Origin A, run Elena demo, matches from B & C appear)
- [ ] HTTPS on all 3 origins (required for `postMessage` same-security-context in production)

---

*Last updated by AidMesh Dev Agent — 55/55 tests passing*
