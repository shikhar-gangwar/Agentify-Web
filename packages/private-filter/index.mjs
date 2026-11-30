// Private-filter OSS module – zero-dependency isomorphic implementation
// SPDX-License-Identifier: Apache-2.0

/**
 * Thrown when outbound payloads appear to contain secrets, API keys, or disallowed PII.
 */
export class PrivacyViolationError extends Error {
  constructor(message, { field = null, pattern = null } = {}) {
    super(message);
    this.name = 'PrivacyViolationError';
    this.field = field;
    this.pattern = pattern;
  }
}

/**
 * Produces a deterministic key-sorted copy of any JSON-serialisable value.
 */
export function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      const entry = value[key];
      if (entry !== undefined) {
        sorted[key] = canonicalize(entry);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Keeps only keys explicitly listed in `allowedFields` from `payload`.
 * Returns a plain sanitized object safe to serialize across origins.
 */
export function filterPayload(payload, allowedFields = []) {
  if (!payload || typeof payload !== 'object') return {};
  if (!Array.isArray(allowedFields)) {
    throw new TypeError('allowedFields must be an array of field names');
  }
  const filtered = {};
  for (const key of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      const value = payload[key];
      if (value !== undefined && value !== '') {
        filtered[key] = (value && typeof value === 'object')
          ? JSON.parse(JSON.stringify(value))
          : value;
      }
    }
  }
  return filtered;
}

const SECRET_RULES = [
  { name: 'openai_style_key', regex: /\bsk-[A-Za-z0-9_-]{6,}\b/i },
  { name: 'otari_api_key', regex: /\botari_[A-Za-z0-9_-]{6,}\b/i },
  { name: 'bearer_token', regex: /\bBearer\s+[A-Za-z0-9._-]{6,}/i },
  { name: 'provider_token', regex: /\b(?:ghp|gho|github_pat|xoxb|xoxp|AIza)[A-Za-z0-9_-]{8,}\b/ },
  { name: 'ssn', regex: /\b\d{3}-\d{2}-\d{4}\b/ },
  { name: 'email', regex: /[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/ },
  { name: 'phone', regex: /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/ },
  { name: 'long_token', regex: /[A-Za-z0-9_-]{32,}/ }
];

function scanValueForSecrets(value, path = 'payload') {
  if (typeof value === 'string') {
    for (const rule of SECRET_RULES) {
      if (rule.regex.test(value)) {
        throw new PrivacyViolationError(
          `Potential secret or PII detected in ${path} (${rule.name})`,
          { field: path, pattern: rule.name }
        );
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => scanValueForSecrets(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      scanValueForSecrets(entry, `${path}.${key}`);
    }
  }
}

/**
 * Throws PrivacyViolationError if any value in `payload` matches API key, token,
 * SSN, email, or phone number patterns.
 */
export function assertNoSecrets(payload) {
  if (payload === null || payload === undefined) return;
  scanValueForSecrets(payload, 'payload');
}

/**
 * Computes canonical SHA-256 digest (hex) of a JSON-serialisable object.
 * Works both in browser (crypto.subtle) and Node (node:crypto).
 */
export async function sha256Digest(obj) {
  const canonicalJson = JSON.stringify(canonicalize(obj));
  const data = new TextEncoder().encode(canonicalJson);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const hash = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Full privacy gatekeeper pipeline:
 * 1. Allowlist-filters rawProfile to allowedFields
 * 2. Records redactedKeys
 * 3. Asserts no accidental secrets/PII slipped into allowlisted values
 * 4. Computes deterministic SHA-256 audit digest
 */
export async function filterWithAudit(rawProfile, allowedFields = []) {
  const safeInput = (rawProfile && typeof rawProfile === 'object') ? rawProfile : {};
  const sanitized = filterPayload(safeInput, allowedFields);
  const redactedKeys = Object.keys(safeInput).filter(
    k => !Object.prototype.hasOwnProperty.call(sanitized, k) && safeInput[k] !== '' && safeInput[k] !== undefined
  );
  assertNoSecrets(sanitized);
  const sha256 = await sha256Digest(sanitized);
  return { sanitized, redactedKeys, sha256 };
}
