# private-filter

Zero-dependency isomorphic ES module for sanitizing user payloads before they cross origin boundaries in Open Agentic Web applications.

Works identically in modern browsers (`crypto.subtle`) and Node.js (`node:crypto`).

## API

### `filterPayload(payload, allowedFields)`
Returns a shallow/deep-cloned plain object containing only non-empty keys explicitly listed in `allowedFields`.

### `assertNoSecrets(payload)`
Recursively inspects string values in `payload` and throws `PrivacyViolationError` if any value matches:
- API key / token prefixes (`sk-`, `otari_`, `Bearer `, `ghp_`, `xoxb-`, `AIza`)
- 32+ character token-like strings
- US SSN patterns (`XXX-XX-XXXX`)
- Email addresses
- Phone numbers

### `sha256Digest(obj)`
Computes a deterministic lowercase 64-char hex SHA-256 digest over canonical (key-sorted) JSON.

### `filterWithAudit(rawProfile, allowedFields)`
Async helper combining allowlist filtering, redacted-key tracking, `assertNoSecrets(sanitized)`, and `sha256Digest(sanitized)`. Returns `{ sanitized, redactedKeys, sha256 }`.

## Usage

```js
import { filterWithAudit, PrivacyViolationError } from './index.mjs';

const raw = {
  name: 'Jane Doe',
  email: 'jane@example.com',
  ssn: '123-45-6789',
  age: 30,
  city: 'Portland',
  needs: 'both',
};

const { sanitized, redactedKeys, sha256 } = await filterWithAudit(raw, [
  'age',
  'city',
  'needs',
]);
// sanitized => { age: 30, city: 'Portland', needs: 'both' }
// redactedKeys => ['name', 'email', 'ssn']
// sha256 => 'a1b2c3...'
```

## License

Apache-2.0
