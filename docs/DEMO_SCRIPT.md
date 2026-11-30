# AidMesh — 90-Second Demo Script

> **Format:** Public YouTube video strictly **under 2:00** (1:30–1:45 target). **MANDATORY:** Record using your own natural human voice — Devpost challenge rules prohibit AI-generated voiceovers.

---

## 0:00 — Hook (10 s)

> *"Every year millions of people are one crisis away from homelessness or skipping healthcare.
> Finding help shouldn't require knowing the right phone number.
> AidMesh lets a web browser match people to real local services
> without ever sending private information to a server — or even to us."*

**On screen:** Tab opens to `http://localhost:8001`.  
Calm landing page. City chips. EN | ES toggle.

---

## 0:10 — Zero-Key Demo (20 s)

> *"No account. No sign-in. Zero API key needed. I'll click the Elena demo — a family in Portland."*

1. Click **Elena · Portland (Family)** quick-demo chip — OR type a natural sentence containing a fake phone number into **"Ask AidMesh Agent"** and click **Analyze & Prefill** to watch `website_parse_intent` extract Portland/Spanish/family while quarantining the phone number in `sly_data`.
2. Form auto-fills cleanly. Click **Review Consent & Find Help**.
3. Consent modal slides in with backdrop blur.

> *"Before anything leaves this tab, we show you exactly what will be shared with peer sites — only civic query fields, never your name or contact info."*

5. Walk through consent card: shared tags listed in plain English. Toggle "Spanish-speaking services" on/off — SHA-256 digest re-computes live.

---

## 0:30 — Cross-Origin Peer Call (20 s)

> *"I click Approve. The browser sends a postMessage to hidden iframes — one at port 8002, one at port 8003.
> These are independent origins, like separate organizations.
> No data flows through our server."*

**On screen:** Browser DevTools → Network tab → no outbound XHR to our server; two `about:blank` iframe rows.

> *"Results back in under 100 milliseconds."*

6. Match cards render: clinic cards with walk-in/ADA badges, transit chips, language badges, Copy Address, `tel:` tap-to-call.
7. Scroll past clinic cards to shelter cards with `🛏️ 5 / 25 beds open` bar.

---

## 0:50 — Agent Mesh Graph & Privacy Guardrails (20 s)

> *"Let's switch to Agent Mesh (:8001) to see the live Neuro-SAN graph connecting our local intake coordinator, privacy gatekeeper, and remote peers — and test the browser guardrails."*

1. Click the **Agent Mesh (:8001)** segmented tab — click a node (`privacy_gatekeeper` / `clinic_peer`) to show registered `website_*` actions from `runner.js`.
2. Click the **Privacy Audit** tab:
   - Click **Simulate Secret / PII Leak** — red log: *"PrivacyViolationError"*, toast confirmation. No data sent.
   - Click **Simulate Rogue Origin** — blocks untrusted iframe origin before mount.
   - Click **Probe Origin A Bridge Isolation** — live `action-bridge.html` probe refuses cross-origin `read_sly_data`.

> *"Every rule is enforced inside the user's browser — never on a backend."*

---

## 1:05 — Bilingual & BYOK (10 s)

> *"Switch to Spanish — the full UI, consent card, and AI summary switch instantly, with no data loss."*

1. Click **ES** toggle — labels, placeholders, button text all update. Draft values preserved.
2. Open **AI & Otari** drawer. Paste a key → stored only in `sessionStorage`; status badge updates cleanly.

> *"If you bring your own Otari or OpenAI-compatible key, the match results are narrated by an LLM — still running 100% in your browser. Close the tab and the key is gone."*

---

## 1:15 — Close (15 s)

> *"AidMesh is 100% open source: zero backend, zero tracking, zero login.
> Three independent origins communicating only through the Open Agentic Web postMessage protocol.
> Every privacy rule is enforced by the browser and verified by 73 automated tests.
> We built it so any city can fork an origin, add their own data, and join the mesh."*

**On screen:** Terminal showing `node --test` output `73 pass, 0 fail`.

> *"AidMesh — open, private, local help."*

---

## Recording Tips

| Cue | Action |
|-----|--------|
| Keep DevTools → Network open during peer calls | Shows zero server XHR |
| Zoom browser to 110% | Cards are legible in 1080p |
| Record at 1920×1080 | Devpost embeds up to 1080p |
| Narrate consent modal slowly | Judges care most about privacy model |
| End on the git log `--oneline` | Demonstrates clean engineering discipline |

---

## Supplementary Screenshots (capture before recording)

1. **Landing page + Ask Agent** — glassmorphic header, natural-language goal bar, 3 quick scenarios
2. **Consent modal** — human-readable tags, locked `sly_data` pills, SHA-256 drawer expanded
3. **Match results + Follow-up Q&A** — clinic & shelter cards with filter chips & follow-up concierge answer
4. **Agent Mesh (:8001) SVG graph** — clickable Neuro-SAN topology + `runner.js` registered tools table
5. **Privacy Audit guardrails** — secret leak, rogue origin, and live Origin A bridge vault isolation pass
6. **DevTools Network tab** — zero backend XHR; static JSON + cross-origin manifests
7. **Terminal** — `73 pass, 0 fail` + `configure-origins.mjs --check`
