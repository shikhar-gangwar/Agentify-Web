// test.mjs – Standalone unit tests for @aidmesh/private-filter
// Run with: node --test packages/private-filter/test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PrivacyViolationError,
  assertNoSecrets,
  canonicalize,
  filterPayload,
  filterWithAudit,
  sha256Digest,
} from './index.mjs';

describe('@aidmesh/private-filter unit suite', () => {
  it('handles null, undefined, primitives, and deep-clones allowed nested objects', () => {
    assert.deepStrictEqual(filterPayload(null, ['city']), {});
    assert.deepStrictEqual(filterPayload(undefined, ['city']), {});
    assert.deepStrictEqual(filterPayload('text', ['city']), {});

    const nested = { meta: { tags: ['urgent'] }, name: 'Alice', blank: '' };
    const filtered = filterPayload(nested, ['meta', 'blank']);
    assert.deepStrictEqual(filtered, { meta: { tags: ['urgent'] } });
    filtered.meta.tags.push('mutated');
    assert.deepStrictEqual(nested.meta.tags, ['urgent']);
  });

  it('throws TypeError when allowedFields is not an array', () => {
    assert.throws(() => filterPayload({ city: 'Portland' }, 'city'), TypeError);
  });

  it('blocks secret patterns recursively in nested arrays and objects', () => {
    const cases = [
      { key: 'sk-proj-abc12345' },
      { otari: 'otari_test_998877' },
      { header: 'Bearer abcdef123456' },
      { gh: 'ghp_1234567890abcdef' },
      { google: 'AIzaSyDummyKey12345' },
      { aws: 'AKIAIOSFODNN7EXAMPLE' },
      { jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456' },
      { birth: { dob: 'DOB 04/12/1992' } },
      { addr: '727 W Burnside St' },
      { nested: [{ note: 'SSN is 123-45-6789' }] },
      { contact: { email: 'user@civic.org' } },
      { nestedPhone: ['Call 503-555-0199'] },
      { rawToken: 'abcdefghijklmnopqrstuvwxyz012345' },
    ];
    for (const c of cases) {
      assert.throws(() => assertNoSecrets(c), PrivacyViolationError);
    }
  });

  it('allows normal civic-aid query fields including multi-word city names', () => {
    for (const city of ['New York', 'San Francisco', 'Los Angeles', 'Portland']) {
      assert.doesNotThrow(() =>
        assertNoSecrets({
          city,
          age: 34,
          needs: 'both',
          language: 'Spanish',
          uninsured: true,
          family_household: true,
          ada_required: false,
        })
      );
    }
  });

  it('canonicalize produces identical SHA-256 across key order permutations', async () => {
    const a = { z: [1, { b: 2, a: 1 }], a: 'Portland' };
    const b = { a: 'Portland', z: [1, { a: 1, b: 2 }] };
    assert.deepStrictEqual(JSON.stringify(canonicalize(a)), JSON.stringify(canonicalize(b)));
    assert.strictEqual(await sha256Digest(a), await sha256Digest(b));
  });

  it('filterWithAudit aborts if user enters PII or secret inside allowlisted field', async () => {
    await assert.rejects(
      () => filterWithAudit({ city: 'elena@example.org', name: 'Elena' }, ['city']),
      PrivacyViolationError
    );
  });
});
