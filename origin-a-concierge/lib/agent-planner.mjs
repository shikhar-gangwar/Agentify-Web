// agent-planner.mjs – Natural-language goal parser & follow-up Q&A agent helpers for Origin A
// Enforces zero-PII redaction BEFORE any LLM or cross-origin routing; supports Zero-Key + Mozilla Otari BYOK.
// SPDX-License-Identifier: Apache-2.0

import { assertNoSecrets } from './private-filter.mjs';

const CITY_PATTERNS = [
  { city: 'Portland', regex: /\b(?:portland|pdx)\b/i },
  { city: 'Salem', regex: /\bsalem\b/i },
  { city: 'Seattle', regex: /\b(?:seattle|puget sound)\b/i },
  { city: 'New York', regex: /\b(?:new york|nyc|manhattan|brooklyn|midtown)\b/i },
  { city: 'Austin', regex: /\baustin\b/i },
  { city: 'Chicago', regex: /\b(?:chicago|pilsen)\b/i },
];

const LANGUAGE_PATTERNS = [
  { value: 'Spanish', regex: /\b(?:spanish|español|espanol)\b/i },
  { value: 'Mandarin', regex: /\b(?:mandarin|chinese|中文)\b/i },
  { value: 'Vietnamese', regex: /\b(?:vietnamese|tiếng việt)\b/i },
  { value: 'Somali', regex: /\bsomali\b/i },
  { value: 'Polish', regex: /\b(?:polish|polski)\b/i },
  { value: 'English', regex: /\b(?:english|inglés|ingles)\b/i },
];

const NON_NAME_FIRST_WORDS = new Set([
  'a', 'an', 'the', 'in', 'at', 'from', 'near', 'seeking', 'looking', 'needing', 'need',
  'uninsured', 'pregnant', 'homeless', 'disabled', 'sick', 'hurt', 'ill', 'en', 'de',
  'buscando', 'sin', 'con', 'para', 'una', 'uno', 'un', 'here', 'trying', 'staying',
  'visiting', 'helping', 'calling', 'asking', 'living', 'sleeping', 'currently', 'really',
  'very', 'so', 'just', 'also', 'only', 'still', 'totally', 'single', 'married', 'elderly',
  'diabetic', 'deaf', 'blind', 'veteran', 'unemployed', 'stranded', 'displaced', 'hungry',
  'cold', 'bilingual', 'wheelchair', 'family', 'pregnant', 'worried', 'scared', 'lost',
]);

function hasTerm(text, pattern) {
  return new RegExp(`(?:^|[^\\p{L}\\p{N}_])(?:${pattern})(?=$|[^\\p{L}\\p{N}_])`, 'iu').test(text);
}

/**
 * Extracts accidental PII (email, phone, SSN, self-introduced name) from a natural-language
 * prompt so sensitive details are stored strictly inside local sly_data and masked before any routing/LLM call.
 */
export function quarantineInlinePii(rawText = '') {
  const text = String(rawText || '').trim();
  const quarantined = {};
  let redacted = text;

  const ssnRegex = /\b\d{3}-\d{2}-\d{4}\b/g;
  const ssnMatches = redacted.match(ssnRegex);
  if (ssnMatches) {
    quarantined.ssn_or_id = ssnMatches[0];
    redacted = redacted.replace(ssnRegex, '[REDACTED_ID]');
  }

  const emailRegex = /[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/g;
  const emailMatches = redacted.match(emailRegex);
  if (emailMatches) {
    quarantined.email = emailMatches[0];
    redacted = redacted.replace(emailRegex, '[REDACTED_EMAIL]');
  }

  const phoneRegex = /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
  const phoneMatches = redacted.match(phoneRegex);
  if (phoneMatches) {
    quarantined.phone = phoneMatches[0].trim();
    redacted = redacted.replace(phoneRegex, '[REDACTED_PHONE]');
  }

  // Explicit intro ("my name is / me llamo / mi nombre es") vs descriptive ("I am / I'm")
  const explicitName = redacted.match(
    /\b(?:my name is|me llamo|mi nombre es)\s+([\p{L}]+(?:\s+[\p{L}]+)?)/iu
  );
  const amName = redacted.match(
    /\b(?:i am|i'm|im|soy)\s+([\p{Lu}][\p{L}]+(?:\s+[\p{Lu}][\p{L}]+)?)/u
  );
  const nameMatch = explicitName || amName;
  if (nameMatch) {
    const candidate = nameMatch[1].trim();
    const cleaned = candidate.replace(/(?:^|\s+)(?:in|at|from|and|with|en|de|con|y)\s*$/iu, '').trim();
    const firstWord = (cleaned.split(/\s+/)[0] || '').toLowerCase();
    if (cleaned && !NON_NAME_FIRST_WORDS.has(firstWord) && !/^\d/.test(firstWord)) {
      quarantined.name = cleaned;
      redacted = redacted.replace(nameMatch[0], '[REDACTED_NAME]');
    }
  }

  return { quarantined, redactedPrompt: redacted.replace(/\s+/g, ' ').trim() };
}

/**
 * Deterministic Zero-Key natural-language parser converting EN/ES goals into clean civic slots.
 */
export function deterministicParseIntent(redactedText = '') {
  const text = String(redactedText || '');
  const slots = {};

  for (const entry of CITY_PATTERNS) {
    if (entry.regex.test(text)) {
      slots.city = entry.city;
      break;
    }
  }

  const wantsClinic = hasTerm(
    text,
    'clinic|clinics|doctor|medical|health|care|dental|medicine|prescription|walk[- ]in|clínica|clinica|médico|medico|salud|consulta'
  );
  const wantsShelter = hasTerm(
    text,
    'shelter|shelters|bed|beds|housing|sleep|tonight|refuge|refugio|cama|camas|alojamiento|dormir|noche'
  );
  const wantsBoth =
    hasTerm(text, 'both|clinic and shelter|clínica y refugio|ambos') || (wantsClinic && wantsShelter);

  if (wantsBoth) slots.needs = 'both';
  else if (wantsClinic) slots.needs = 'clinic';
  else if (wantsShelter) slots.needs = 'shelter';
  else slots.needs = 'both';

  const unitGuard = '(?!\\s*(?:blocks?|miles?|km|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|kids?|children|hijos?|niñ[oa]s?|beds?|camas?))';
  const ageMatch =
    text.match(new RegExp(`\\b(?:age|edad|tengo|am|años)\\s*:?\\s*(\\d{1,3})\\b${unitGuard}`, 'i')) ||
    text.match(/\b(\d{1,3})\s*(?:yo|y\/o|yrs|years old|year old|años)\b/i);
  if (ageMatch) {
    const n = Number(ageMatch[1]);
    if (n >= 0 && n <= 120) slots.age = n;
  }

  for (const lp of LANGUAGE_PATTERNS) {
    if (hasTerm(text, lp.regex.source.replace(/^\\b|\\b$/g, ''))) {
      slots.language = lp.value;
      break;
    }
  }

  if (hasTerm(text, 'family|families|kids|children|child|baby|daughter|son|familia|hijos|niños|bebé|bebe')) {
    slots.family_household = true;
  }
  if (hasTerm(text, 'ada|wheelchair|mobility|accessible|accessibility|ramp|silla de ruedas|accesible|movilidad')) {
    slots.ada_required = true;
  }
  if (hasTerm(text, 'uninsured|no insurance|without insurance|free|sliding[- ]scale|sin seguro|gratis')) {
    slots.uninsured = true;
  }

  return slots;
}

/**
 * Parses a natural-language civic aid goal via Zero-Key NLP or optional Mozilla Otari BYOK
 * (after strictly quarantining any PII into Origin A sly_data first).
 */
