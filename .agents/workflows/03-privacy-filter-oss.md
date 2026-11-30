---
trigger: manual
---

# Workflow 03 – Privacy Filter OSS Module

## Steps

1. Create `packages/private-filter/index.mjs` exporting `filterPayload`, `assertNoSecrets`, `sha256Digest`.
2. `filterPayload(payload, allowedFields)` returns a new object with only allowed keys.
3. `assertNoSecrets(payload)` throws if JSON contains email, phone, or long-token patterns.
4. `sha256Digest(obj)` returns hex SHA-256 using `crypto.subtle` (browser) or `node:crypto` (Node).
5. Write `README.md` documenting the API.
6. Add tests in `tests/conformance.test.mjs` covering strip, block, and digest scenarios.
7. Verify: `node --test tests/conformance.test.mjs` passes all private-filter tests.
