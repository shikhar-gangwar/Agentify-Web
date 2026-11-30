---
trigger: manual
---

# Workflow 02 – Build Peer Origins

## Steps

1. Create `origin-b-clinic-peer/` with `.nojekyll`, `.well-known/nsdeploy.json`, `agent-manifest.json`, `clinic_eligibility.network.json`, `links.json`.
2. Add `data/clinics.json` with sample clinic records.
3. Create `bridge/action-bridge.html` exposing `lookup_clinics` action with origin validation.
4. Create `origin-c-shelter-peer/` with the same structure but `shelter_availability.network.json` and `data/shelters.json`.
5. Create `bridge/action-bridge.html` for shelter peer exposing `lookup_shelters`.
6. Add simple `index.html` landing pages for each peer.
7. Verify: JSON files parse, required keys present, bridges respond to `ping`.
