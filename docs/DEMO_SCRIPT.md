# AidMesh — 90-Second Demo Script

> **Format:** Screencast / Loom recording. Narrate at a natural pace; timestamps are soft cues.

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

1. Click **Elena · Portland (Family)** quick-demo chip.
2. Form auto-fills: City = Portland, needs = "clinic + shelter", family household = yes, Spanish preferred.
3. Click **Find Resources →**.
4. Consent modal slides in.

> *"Before anything leaves this tab, we show you exactly what will be shared with peer sites — only civic query fields, never your name or contact info."*

5. Walk through consent card: shared tags listed in plain English. Toggle "Spanish-speaking services" on/off — SHA-256 digest re-computes live.

---

## 0:30 — Cross-Origin Peer Call (20 s)

> *"I click Approve. The browser sends a postMessage to hidden iframes — one at port 8002, one at port 8003.
> These are independent origins, like separate organizations.
> No data flows through our server."*

**On screen:** Browser DevTools → Network tab → no outbound XHR to our server; two `about:blank` iframe rows.

> *"Results back in under 100 milliseconds."*

6. Match cards render: clinic cards with bed-meter bars, transit chips, language badges, ADA icon, `tel:` tap-to-call.
7. Scroll past clinic cards to shelter cards with `🛏 2 / 12 beds` bar.

---

## 0:50 — Privacy Guardrails (15 s)

> *"What happens if someone tries to sneak an API key into the notes field?"*

1. Scroll to **Privacy Guardrails** section.
2. Click **Simulate Secret Leak** — red banner: *"PrivacyViolationError: secret pattern detected."* No data sent.
3. Click **Simulate Rogue Origin** — red banner: *"Peer origin not in allowed_peers list."* Iframe never created.

> *"The browser itself enforces the rules — not a backend."*

---

## 1:05 — Bilingual & BYOK (10 s)

> *"Switch to Spanish — the full UI, consent card, and AI summary switch instantly, with no data loss."*

1. Click **ES** toggle — labels, placeholders, button text all update. Draft values preserved.
2. Open **API Key** drawer. Type a key → stored only in sessionStorage; shown as `****` in the UI.

> *"If you bring your own Otari or OpenAI-compatible key, the match results are narrated by an LLM — still running 100% in your browser. Close the tab and the key is gone."*

---

## 1:15 — Close (15 s)

> *"AidMesh is 100% open source: zero backend, zero tracking, zero login.
> Three independent origins communicating only through the Open Agentic Web postMessage protocol.
> Every privacy rule is enforced by the browser and verified by 55 automated tests.
> We built it so any city can fork an origin, add their own data, and join the mesh."*

**On screen:** GitHub repo — 9 clean commits. Test output `55 pass, 0 fail`.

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

1. **Landing page** — city chips + quick-demo personas visible
2. **Consent modal** — human-readable tags, SHA-256 drawer expanded
3. **Match results** — clinic card + shelter card side by side
4. **Secret-leak error banner** — red PrivacyViolationError
5. **Rogue-origin error banner** — red _assertAllowedPeer message
6. **DevTools Network tab** — no server XHR visible
7. **Terminal** — `55 pass, 0 fail, 709ms`
