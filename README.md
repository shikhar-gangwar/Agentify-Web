# AidMesh — Privacy-First Multi-Origin Civic Aid Network

> Built for the **Cognizant Open Agentic Web Challenge** · 100% Static · Browser-Executed · Zero Backend Agent Servers

**AidMesh** helps people seeking emergency shelter and free healthcare find eligible local services without surrendering sensitive personal data to third-party servers or centralized databases.

Instead of one backend collecting names, phone numbers, IDs, and medical notes, AidMesh coordinates **three independent static origins** directly inside the user's browser using the **Open Agentic Web** architecture:

| Origin | Port | Role | Holds Private Data? |
|--------|------|------|---------------------|
| `origin-a-concierge/` | `:8001` | **Personal Aid Concierge** (`intake_coordinator`, `privacy_gatekeeper`, `match_synthesizer`) | **Yes — strictly local in `sessionStorage` (`sly_data`)** |
| `origin-b-clinic-peer/` | `:8002` | **Free Clinic Eligibility Peer** (`clinic_lookup_agent`) | **No** — evaluates only non-PII eligibility fields |
| `origin-c-shelter-peer/` | `:8003` | **Emergency Shelter Availability Peer** (`shelter_lookup_agent`) | **No** — checks open beds, age & family policies |

---

## Key Highlights

- **Human-Centered Bilingual UX (`EN` / `ES`)**: Calm step-by-step intake with visual need cards, quick-city chips across 6 metro areas (`Portland`, `Salem`, `Seattle`, `New York`, `Austin`, `Chicago`), 1-click realistic demo personas (`Elena`, `Marcus`), and print-ready care summaries (`window.print()`).
- **Explicit User Consent Card**: Plain-language summary of outbound fields + locked local fields before any peer iframe mounts, interactive toggles to unshare optional attributes, live SHA-256 audit recomputation, and expandable raw JSON inspection.
- **Fast Dual-Stack Local Server & Module Preloading**: `scripts/dev-cors-server.py` serves IPv4 (`127.0.0.1`) + IPv6 (`::1`) HTTP/1.1 persistent connections with zero reverse-DNS lookups, reducing cold localhost connect times from ~2,000ms down to `< 50ms`, paired with `<link rel="modulepreload">` hints in `origin-a-concierge/index.html`.
- **Interactive Security Sandbox**: One-click **"Simulate Secret / PII Leak"** and **"Simulate Rogue Origin"** buttons let judges verify `assertNoSecrets()` and `_assertAllowedPeer()` protections live.
- **Zero-Key Instant Mode + Optional Otari BYOK**: Works completely without API keys; optionally connects to Mozilla Otari (`https://api.otari.ai/api/v1`) or OpenAI-compatible endpoints via a `sessionStorage`-only key using zero-PII prompt context.

---

## Architecture & Privacy Boundary

```mermaid
sequenceDiagram
  autonumber
  participant User as Browser User
  participant OriginA as Origin A :8001 (Concierge)
  participant Sly as sessionStorage (sly_data)
  participant Filter as private-filter.mjs
  participant Consent as Consent Card Modal
  participant BridgeB as Origin B :8002 iframe Bridge
  participant BridgeC as Origin C :8003 iframe Bridge
  participant Otari as Otari / BYOK LLM (Optional)

  User->>OriginA: Select needs, city & optional local notes
  OriginA->>Sly: website_read_intake() stores raw PII locally
  OriginA->>Filter: website_filter_fields() allowlists non-PII query fields
  Filter-->>OriginA: assertNoSecrets() + sanitized JSON + canonical SHA-256
  OriginA->>OriginA: _assertAllowedPeer() checks agent-manifest allowed_peers
  OriginA->>Consent: Review shared tags, toggle optional filters & inspect SHA-256
  User-->>Consent: Approve (or Cancel to keep 100% local)
  Consent->>BridgeB: Hidden iframe postMessage("nsdeploy-actions-v1", lookup_clinics)
  Consent->>BridgeC: Hidden iframe postMessage("nsdeploy-actions-v1", lookup_shelters)
  BridgeB-->>OriginA: nsdeploy-response (ranked clinics from data/clinics.json)
  BridgeC-->>OriginA: nsdeploy-response (ranked open shelters from data/shelters.json)
  alt Zero-Key Mode (default)
    OriginA->>OriginA: deterministicSynthesize() ranks matches locally (EN/ES)
  else Optional BYOK Active
    OriginA->>Otari: POST /chat/completions with sanitized matches ONLY (zero PII)
  end
  OriginA->>User: website_render_matches() + Privacy Verification Trace
```

---

## Quick Start

No npm install, bundlers, API keys, or backend servers required.

### 1. Run Unit, Conformance & Live HTTP Latency Tests

Requires Node.js 18+ and Python 3:

```bash
node --test packages/private-filter/test.mjs tests/conformance.test.mjs tests/http-and-bridge.test.mjs
```

### 2. Start All Three Static CORS Origins

```bash
python scripts/dev-cors-server.py
```

Open:
- **Concierge (Primary UI):** http://localhost:8001/
- **Clinic Eligibility Peer:** http://localhost:8002/
- **Shelter Availability Peer:** http://localhost:8003/

### 3. Production HTTPS Origin Switching

Before deploying Origins A, B, and C to independent static hosts (e.g., GitHub Pages + Cloudflare Pages / Netlify, using the included `_headers` files for CORS `*`):

```bash
node scripts/configure-origins.mjs \
  --origin-a https://aidmesh-concierge.example.com \
  --origin-b https://aidmesh-clinic.example.com \
  --origin-c https://aidmesh-shelter.example.com
```

Revert cleanly back to local development ports anytime:

```bash
node scripts/configure-origins.mjs --reset-local
```

---

## Repository Structure

```text
├── .agents/
│   ├── rules/open-agentic-web.md         # Spec invariants
│   └── workflows/                        # Phased development workflows
├── docs/
│   ├── ARCHITECTURE.md                   # Schemas, topology, & action contracts
│   └── DEVPOST_SUBMISSION.md             # Hackathon submission guide & demo script
├── origin-a-concierge/                   # Port 8001: Coordinator UI + Runtime
│   ├── _headers                          # Static host CORS & Content-Type rules
│   ├── .nojekyll
│   ├── .well-known/nsdeploy.json
│   ├── agent-manifest.json
│   ├── aidmesh_concierge.network.json
│   ├── links.json
│   ├── bridge/action-bridge.html
│   ├── lib/
│   │   ├── i18n.mjs                      # EN / ES localization strings
│   │   ├── private-filter.mjs            # Parity-checked copy of packages/private-filter
│   │   └── synthesizer.mjs               # Zero-key + Otari BYOK synthesizer
│   ├── runtime/                          # engine.js, runner.js, ui.js, cruse.js, action-transport.js
│   ├── index.html                        # Includes <link rel="agent-manifest"> & modulepreload
│   ├── styles.css                        # Responsive + print-ready civic styling
│   └── site.js
├── origin-b-clinic-peer/                 # Port 8002: Clinic Eligibility Peer
├── origin-c-shelter-peer/                # Port 8003: Emergency Shelter Peer
├── packages/private-filter/              # Standalone zero-dep OSS filter + test.mjs
├── scripts/
│   ├── dev-cors-server.py                # Fast dual-stack HTTP/1.1 CORS static server
│   └── configure-origins.mjs             # Reversible dev <-> prod origin updater
└── tests/
    ├── conformance.test.mjs              # Spec, manifest, parity, i18n & security checks
    └── http-and-bridge.test.mjs          # Live HTTP/200, OPTIONS preflight & <50ms latency tests
```

## License

Apache-2.0
