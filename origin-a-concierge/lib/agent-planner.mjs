// agent-planner.mjs – Natural-language goal parser & follow-up Q&A agent helpers for Origin A
// Enforces zero-PII redaction BEFORE any LLM or cross-origin routing; supports Zero-Key + Mozilla Otari BYOK.
// SPDX-License-Identifier: Apache-2.0

import { assertNoSecrets } from './private-filter.mjs';

const CITY_PATTERNS = [
  { city: 'Portland', regex: /\b(?:portland|pdx)\b/i },
  { city: 'Salem', regex: /\bsalem\b/i },
  { city: 'Seattle', regex: /\b(?:seattle|puget sound)\b/i },
  { city: 'New York', regex: /\b(?:new york|nyc|manhattan|brooklyn|midtown|flushing|queens)\b/i },
  { city: 'Austin', regex: /\baustin\b/i },
  { city: 'Chicago', regex: /\b(?:chicago|pilsen|little village|brighton park)\b/i },
  { city: 'San Francisco', regex: /\b(?:san francisco|sf|bay area|tenderloin|richmond district)\b/i },
  { city: 'Los Angeles', regex: /\b(?:los angeles|skid row|east la|l\.a\.)\b|\bin\s+la\b/i, exactRegex: /\bLA\b/ },
];

const LANGUAGE_PATTERNS = [
  { value: 'Spanish', regex: /\b(?:spanish|español|espanol)\b/i },
  { value: 'Mandarin', regex: /\b(?:mandarin|cantonese|chinese|中文)\b/i },
  { value: 'Vietnamese', regex: /\b(?:vietnamese|tiếng việt)\b/i },
  { value: 'Somali', regex: /\bsomali\b/i },
  { value: 'Polish', regex: /\b(?:polish|polski)\b/i },
  { value: 'English', regex: /\b(?:english|inglés|ingles)\b/i },
];

const NON_NAME_FIRST_WORDS = new Set([
  'a', 'an', 'the', 'this', 'that', 'my', 'your', 'our', 'we', 'you', 'he', 'she', 'they',
  'in', 'at', 'from', 'near', 'for', 'to', 'on', 'with', 'without', 'seeking', 'looking',
  'needing', 'need', 'wanting', 'searching', 'hoping', 'trying', 'staying', 'visiting',
  'helping', 'calling', 'asking', 'living', 'sleeping', 'currently', 'actually', 'really',
  'very', 'so', 'just', 'also', 'only', 'still', 'totally', 'not', 'no', 'okay', 'ok',
  'fine', 'good', 'bad', 'safe', 'unsafe', 'here', 'there',
  'uninsured', 'insured', 'pregnant', 'homeless', 'unhoused', 'disabled', 'sick', 'hurt',
  'injured', 'ill', 'diabetic', 'asthmatic', 'deaf', 'blind', 'veteran', 'unemployed',
  'retired', 'stranded', 'displaced', 'hungry', 'cold', 'bilingual', 'wheelchair', 'family',
  'worried', 'scared', 'lost', 'stressed', 'desperate', 'single', 'married', 'divorced',
  'widowed', 'elderly', 'young', 'senior', 'old', 'new', 'two', 'three', 'four', 'five',
  'en', 'de', 'con', 'sin', 'para', 'por', 'buscando', 'necesitando', 'una', 'uno', 'un',
  'embarazada', 'soltera', 'soltero', 'enfermo', 'enferma', 'mayor', 'joven', 'desempleado',
  'desempleada', 'english', 'spanish', 'espanol', 'español', 'mandarin', 'cantonese',
  'vietnamese', 'somali', 'polish', 'inglés', 'ingles', 'portland', 'salem', 'seattle',
  'austin', 'chicago', 'san', 'los', 'pdx', 'nyc', 'sf', 'la',
]);

function hasTerm(text, pattern) {
  return new RegExp(`(?:^|[^\\p{L}\\p{N}_])(?:${pattern})(?=$|[^\\p{L}\\p{N}_])`, 'iu').test(text);
}

/**
 * Extracts accidental PII (SSN, DOB, street address, email, phone, and explicit/lowercase self-introduced name)
 * from a natural-language prompt so sensitive details stay strictly in local sly_data and are stripped before any LLM/peer call.
 */
export function quarantineInlinePii(rawText = '') {
  const text = String(rawText || '').trim();
  const quarantined = {};
  const extraNotes = [];
  let redacted = text;

  const ssnRegex = /\b\d{3}-\d{2}-\d{4}\b/g;
  const ssnMatches = redacted.match(ssnRegex);
  if (ssnMatches) {
    quarantined.ssn_or_id = ssnMatches[0];
    redacted = redacted.replace(ssnRegex, '[REDACTED_ID]');
  }

  const dobCueRegex = /\b(?:dob|date of birth|born|birth date|fecha de nacimiento|nac[ií]\s+el)\s*:?\s*(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/gi;
  const isoOrUsDateRegex = /\b(?:(?:19\d{2}|20[0-2]\d)[/-](?:0?[1-9]|1[0-2])[/-](?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|1[0-2])[/-](?:0?[1-9]|[12]\d|3[01])[/-](?:19\d{2}|20[0-2]\d))\b/g;
  const dobMatches = [
    ...(redacted.match(dobCueRegex) || []),
    ...(redacted.match(isoOrUsDateRegex) || []),
  ];
  if (dobMatches.length > 0) {
    extraNotes.push(`DOB: ${dobMatches[0].trim()}`);
    redacted = redacted.replace(dobCueRegex, '[REDACTED_DOB]').replace(isoOrUsDateRegex, '[REDACTED_DOB]');
  }

  const addressRegex = /\b\d{1,5}\s+(?:[NSEW]\.?\s+|North\s+|South\s+|East\s+|West\s+)?(?:[A-Za-z0-9'.-]+\s+){1,4}(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Ln|Lane|Dr|Drive|Ct|Court|Way|Alley|Pl|Place|Pkwy|Parkway|Ter|Terrace|Cir|Circle)\.?(?:\s*(?:Apt|Suite|Ste|Unit|#)\s*[A-Za-z0-9-]+)?\b/gi;
  const addrMatches = redacted.match(addressRegex);
  if (addrMatches) {
    extraNotes.push(`Address: ${addrMatches[0].trim()}`);
    redacted = redacted.replace(addressRegex, '[REDACTED_ADDRESS]');
  }

  const emailRegex = /[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/g;
  const emailMatches = redacted.match(emailRegex);
  if (emailMatches) {
    quarantined.email = emailMatches[0];
    redacted = redacted.replace(emailRegex, '[REDACTED_EMAIL]');
  }

  const usPhoneRegex = /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
  const intlPhoneRegex = /\+\d{1,3}[\s.-]?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}\b/g;
  const phoneMatches = [
    ...(redacted.match(usPhoneRegex) || []),
    ...(redacted.match(intlPhoneRegex) || []),
  ];
  if (phoneMatches.length > 0) {
    quarantined.phone = phoneMatches[0].trim();
    redacted = redacted.replace(usPhoneRegex, '[REDACTED_PHONE]').replace(intlPhoneRegex, '[REDACTED_PHONE]');
  }

  const stopWords = '(?:in|at|from|near|age|aged|edad|born|dob|seeking|needing|need|looking|wanting|calling|with|without|who|for|and|en|de|con|sin|para|y|tengo)';
  const explicitName = redacted.match(
    new RegExp(`\\b(?:my name is|me llamo|mi nombre es|name\\s*:\\s*)\\s*([\\p{L}'-]+(?:\\s+[\\p{L}'-]+){0,2}?)(?=\\s+${stopWords}\\b|\\s*[,.;!?\\[]|$)`, 'iu')
  );
  const amName = redacted.match(
    new RegExp(`\\b(?:i am|i'm|im|soy)\\s+([\\p{L}'-]+(?:\\s+[\\p{L}'-]+){0,2}?)(?=\\s+${stopWords}\\b|\\s+(?:years?\\s+old|yo|y\\/o|yrs|años)\\b|\\s*[,.;!?\\[]|$)`, 'iu')
  );
  const nameMatch = explicitName || amName;
  if (nameMatch) {
    const candidate = nameMatch[1].trim();
    const cleaned = candidate.replace(/(?:^|\s+)(?:in|at|from|and|with|en|de|con|y)\s*$/iu, '').trim();
    const words = cleaned.split(/\s+/);
    const firstWord = (words[0] || '').toLowerCase();
    if (
      cleaned
      && !NON_NAME_FIRST_WORDS.has(firstWord)
      && !words.some((w) => NON_NAME_FIRST_WORDS.has(w.toLowerCase()))
      && !/^\d/.test(firstWord)
    ) {
      quarantined.name = cleaned;
      redacted = redacted.replace(nameMatch[0], '[REDACTED_NAME]');
    }
  }

  if (extraNotes.length > 0) {
    quarantined.private_notes = extraNotes.join(' · ');
  }

  return { quarantined, redactedPrompt: redacted.replace(/\s+/g, ' ').trim() };
}

const CRISIS_RULES = [
  {
    category: 'self_harm',
    name: 'self_harm_signal',
    regex: /\b(?:suicidal|suicide|kill myself|end my life|self[- ]harm|hurt myself|want to die|suicidio|suicida|quitarme la vida|hacerme daño|hacerme dano|quiero morir|matarme)\b/i,
  },
  {
    category: 'medical_emergency',
    name: 'acute_medical_emergency',
    regex: /\b(?:chest pain|can'?t breathe|cannot breathe|not breathing|unconscious|overdose|severe bleeding|heavy bleeding|stroke|heart attack|anaphylaxis|dolor de pecho|no puedo respirar|inconsciente|sobredosis|hemorragia|infarto)\b/i,
  },
  {
    category: 'physical_danger',
    name: 'immediate_physical_danger',
    regex: /\b(?:in immediate danger|being attacked|unsafe right now|active threat|domestic violence right now|weapon threat|being beaten|peligro inmediato|me están atacando|me estan atacando|violencia ahora|peligro de muerte)\b/i,
  },
];

/**
 * Deterministic bilingual crisis escalation guardrail.
 * Evaluates raw local intake strictly on-device and NEVER transmits matched text or crisis flags externally.
 */
export function detectCrisisSignal(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) {
    return { triggered: false, severity: 'none', category: null, matchedRule: null };
  }
  for (const rule of CRISIS_RULES) {
    if (rule.regex.test(text)) {
      return {
        triggered: true,
        severity: 'high',
        category: rule.category,
        matchedRule: rule.name,
      };
    }
  }
  return { triggered: false, severity: 'none', category: null, matchedRule: null };
}

/**
 * Bounded goal-oriented Plan B recovery generator when constrained criteria return zero
 * eligible clinics or open shelters. Preserves city and Consent Card approval requirements.
 */
export function proposeRecoveryPlan(criteria = {}, clinics = [], shelters = [], lang = 'en') {
  const isEs = lang === 'es';
  const baseCriteria = { ...(criteria || {}) };
  assertNoSecrets(baseCriteria);

  const needs = baseCriteria.needs || 'both';
  const wantsClinic = needs === 'clinic' || needs === 'both';
  const wantsShelter = needs === 'shelter' || needs === 'both';
  const city = baseCriteria.city || (isEs ? 'tu ciudad' : 'your city');

  const eligibleClinics = (Array.isArray(clinics) ? clinics : []).filter((c) => c.eligible !== false);
  const eligibleShelters = (Array.isArray(shelters) ? shelters : []).filter((s) => s.eligible !== false);

  const missingShelter = wantsShelter && eligibleShelters.length === 0;
  const missingClinic = wantsClinic && eligibleClinics.length === 0;

  if (!missingShelter && !missingClinic) {
    return {
      needed: false,
      strategy: null,
      reason: '',
      deltaLabel: '',
      proposedCriteria: null,
      removedFields: [],
      addedFlags: [],
    };
  }

  let strategy = null;
  let reason = '';
  let deltaLabel = '';
  const proposedCriteria = { ...baseCriteria };
  const removedFields = [];
  const addedFlags = [];

  if (missingShelter && baseCriteria.include_full !== true) {
    strategy = 'include_full_shelters';
    proposedCriteria.include_full = true;
    addedFlags.push('include_full');
    deltaLabel = isEs ? '+ Incluir refugios en lista de espera' : '+ Include waitlist / referral shelters';
    reason = isEs
      ? `0 camas abiertas inmediatas coincidieron en ${city}. Plan B mantiene tu ciudad y consulta refugios con lista de espera o acceso coordinado.`
      : `0 immediate open shelter beds matched in ${city}. Plan B keeps your city and includes waitlisted or coordinated-access shelters to surface intake desks.`;
  } else if (baseCriteria.language) {
    const prevLang = baseCriteria.language;
    delete proposedCriteria.language;
    removedFields.push('language');
    strategy = 'relax_language';
    deltaLabel = isEs ? `- Quitar filtro estricto de idioma (${prevLang})` : `- Widen language filter (${prevLang})`;
    reason = isEs
      ? `Ninguna opción elegible coincidió con idioma "${prevLang}". Plan B amplía el idioma para mostrar clínicas y refugios con interpretación telefónica.`
      : `Strict "${prevLang}" filtering left no eligible matches. Plan B widens language so facilities offering interpreter lines appear.`;
  } else if (baseCriteria.family_household || baseCriteria.uninsured || baseCriteria.ada_required) {
    if (baseCriteria.family_household) {
      delete proposedCriteria.family_household;
      removedFields.push('family_household');
      strategy = 'relax_family_filter';
      deltaLabel = isEs ? '- Ampliar filtro familiar (confirmar por teléfono)' : '- Widen family unit filter (call to confirm)';
      reason = isEs
        ? `No hubo unidades familiares disponibles en ${city}. Plan B muestra centros de navegación y albergues generales para pedir derivación directa.`
        : `No family-unit shelters were open in ${city}. Plan B widens household filters so navigation centers can help route your family by phone.`;
    } else if (baseCriteria.uninsured) {
      delete proposedCriteria.uninsured;
      removedFields.push('uninsured');
      strategy = 'relax_uninsured_filter';
      deltaLabel = isEs ? '- Mostrar clínicas sin filtro de seguro' : '- Show clinics without uninsured gate';
      reason = isEs
        ? `No hubo clínicas gratuitas directas en ${city}. Plan B muestra clínicas comunitarias cercanas para confirmar tarifa ajustable.`
        : `No direct free-clinic matches returned in ${city}. Plan B widens clinic filters so you can confirm sliding-scale intake by phone.`;
    } else {
      delete proposedCriteria.ada_required;
      removedFields.push('ada_required');
      strategy = 'relax_ada_filter';
      deltaLabel = isEs ? '- Ampliar filtro ADA (verificar accesibilidad antes de ir)' : '- Widen ADA filter (verify access by phone)';
      reason = isEs
        ? `El filtro ADA estricto dejó 0 opciones en ${city}. Plan B amplía resultados para llamar y confirmar adaptaciones de entrada.`
        : `Strict ADA filtering left 0 options in ${city}. Plan B lists nearby sites so you can call ahead to confirm entrance accommodations.`;
    }
  } else {
    strategy = 'expand_to_all_needs';
    proposedCriteria.needs = 'both';
    addedFlags.push('needs=both');
    deltaLabel = isEs ? '+ Buscar Clínica y Refugio juntos' : '+ Expand to both Clinics & Shelters';
    reason = isEs
      ? `0 resultados para "${needs}" en ${city}. Plan B amplía a clínicas y refugios conjuntos para encontrar centros de derivación cercanos.`
      : `0 matches returned for "${needs}" in ${city}. Plan B widens to both clinics and shelters to surface cross-referral hubs.`;
  }

  assertNoSecrets(proposedCriteria);

  return {
    needed: true,
    strategy,
    reason,
    deltaLabel,
    proposedCriteria,
    removedFields,
    addedFlags,
  };
}

/**
 * Deterministic Zero-Key natural-language parser converting EN/ES goals into clean civic slots.
 */
export function deterministicParseIntent(redactedText = '') {
  const text = String(redactedText || '');
  const slots = {};

  for (const entry of CITY_PATTERNS) {
    if (entry.regex.test(text) || entry.exactRegex?.test(text)) {
      slots.city = entry.city;
      break;
    }
  }

  // Normalize insurance phrases ("sin seguro médico", "medical insurance") before clinic/doctor keyword scan
  const textForClinic = text.replace(/\b(?:sin\s+seguro\s+m[eé]dico|seguro\s+m[eé]dico|medical\s+insurance|health\s+insurance)\b/gi, 'uninsured');
  const wantsClinic = hasTerm(
    textForClinic,
    'clinic|clinics|doctor|medical|health|care|dental|medicine|prescription|triage|walk[- ]in|clínica|clinica|médico|medico|salud|consulta'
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
  if (hasTerm(text, 'uninsured|no insurance|without insurance|free|sliding[- ]scale|sin seguro|gratis|gratuita|gratuito')) {
    slots.uninsured = true;
  }

  return slots;
}

/**
 * Parses a natural-language civic aid goal via Zero-Key NLP or optional Mozilla Otari BYOK
 * (after strictly quarantining any PII into Origin A sly_data first).
 */
export async function parseNaturalIntent(rawText, {
  lang = 'en',
  apiKey = '',
  endpoint = 'https://api.otari.ai/api/v1',
  model = 'openai:gpt-4o-mini',
} = {}) {
  const { quarantined, redactedPrompt } = quarantineInlinePii(rawText);
  const baselineSlots = deterministicParseIntent(redactedPrompt);
  const crisis = detectCrisisSignal(rawText);

  if (rawText && Object.keys(quarantined).length > 0 && !quarantined.private_notes) {
    quarantined.private_notes = `Captured locally from prompt (${new Date().toLocaleTimeString()})`;
  }

  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!trimmedKey || !redactedPrompt) {
    assertNoSecrets(baselineSlots);
    return {
      slots: baselineSlots,
      quarantined,
      redactedPrompt,
      crisis,
      mode: 'zero-key',
    };
  }

  const base = (endpoint || 'https://api.otari.ai/api/v1').replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${trimmedKey}`,
      },
      body: JSON.stringify({
        model: model || 'openai:gpt-4o-mini',
        temperature: 0,
        max_tokens: 180,
        messages: [
          {
            role: 'system',
            content:
              'Extract structured civic-aid search fields as strict JSON ONLY with keys: city (Portland|Salem|Seattle|New York|Austin|Chicago|San Francisco|Los Angeles or null), age (number or null), needs (both|clinic|shelter), language (English|Spanish|Mandarin|Vietnamese|Somali|Polish or null), uninsured (boolean), family_household (boolean), ada_required (boolean). Never invent PII.',
          },
          { role: 'user', content: redactedPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const rawContent = data?.choices?.[0]?.message?.content || '';
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('Non-JSON intent response');
    const parsed = JSON.parse(jsonMatch[0]);

    const merged = { ...baselineSlots };
    if (typeof parsed.city === 'string' && parsed.city.trim()) merged.city = parsed.city.trim();
    if (['both', 'clinic', 'shelter'].includes(parsed.needs)) merged.needs = parsed.needs;
    if (typeof parsed.age === 'number' && parsed.age >= 0 && parsed.age <= 120) merged.age = parsed.age;
    if (typeof parsed.language === 'string' && parsed.language.trim()) merged.language = parsed.language.trim();
    if (typeof parsed.uninsured === 'boolean') merged.uninsured = merged.uninsured || parsed.uninsured;
    if (typeof parsed.family_household === 'boolean') merged.family_household = merged.family_household || parsed.family_household;
    if (typeof parsed.ada_required === 'boolean') merged.ada_required = merged.ada_required || parsed.ada_required;

    assertNoSecrets(merged);
    return { slots: merged, quarantined, redactedPrompt, crisis, mode: 'byok', model };
  } catch (err) {
    assertNoSecrets(baselineSlots);
    return {
      slots: baselineSlots,
      quarantined,
      redactedPrompt,
      crisis,
      mode: 'zero-key',
      warning: err.message,
    };
  }
}

/**
 * Concierge match_synthesizer follow-up Q&A over sanitized peer results (Zero-Key or Otari BYOK).
 */
export async function answerFollowupQuestion(question, {
  query = {},
  clinics = [],
  shelters = [],
  lang = 'en',
  apiKey = '',
  endpoint = 'https://api.otari.ai/api/v1',
  model = 'openai:gpt-4o-mini',
} = {}) {
  const qText = String(question || '').trim();
  const isEs = lang === 'es';
  const eligibleClinics = clinics.filter((c) => c.eligible !== false).map((c) => ({ ...c, kind: c.kind || 'clinic' }));
  const eligibleShelters = shelters.filter((s) => s.eligible !== false).map((s) => ({ ...s, kind: s.kind || 'shelter' }));
  const allEligible = [...eligibleClinics, ...eligibleShelters];

  const deterministicReply = () => {
    if (!qText) {
      return isEs ? 'Escribe una pregunta sobre horarios, transporte o requisitos.' : 'Ask a question about hours, walk-ins, transit, or languages.';
    }
    if (allEligible.length === 0) {
      return isEs
        ? 'No hay resultados cargados todavía para responder preguntas específicas.'
        : 'Run a search first so I can compare live clinics and shelters for you.';
    }

    const lower = qText.toLowerCase();

    let targetPool = allEligible;
    const asksClinic = /\b(?:clinic|clinics|doctor|medical|clínica|clinica|médico|medico)\b/i.test(lower);
    const asksShelter = /\b(?:shelter|shelters|bed|beds|refugio|cama|camas)\b/i.test(lower);
    if (asksClinic && !asksShelter && eligibleClinics.length > 0) {
      targetPool = eligibleClinics;
    } else if (asksShelter && !asksClinic && eligibleShelters.length > 0) {
      targetPool = eligibleShelters;
    }

    const askedLang = LANGUAGE_PATTERNS.find((lp) => hasTerm(qText, lp.regex.source.replace(/^\\b|\\b$/g, '')));
    if (askedLang) {
      const langFiltered = targetPool.filter((m) =>
        (m.languages || []).some((l) => l.toLowerCase() === askedLang.value.toLowerCase())
      );
      if (langFiltered.length > 0) targetPool = langFiltered;
    }

    if (/24\/7|tonight|weekend|saturday|hour|open|noche|hoy|horario|sábado|abierto/.test(lower)) {
      const alwaysOpen = targetPool.filter((m) => /24\/7|sat|6pm|7pm/i.test(m.hours || ''));
      const pool = alwaysOpen.length > 0 ? alwaysOpen : targetPool;
      return pool
        .slice(0, 3)
        .map((m) => `${m.name}: ${m.hours}${m.walk_in ? ' (walk-ins)' : ''}`)
        .join(' · ');
    }

    if (/walk[- ]?in|sin cita|appointment/.test(lower)) {
      const walkins = targetPool.filter((c) => c.kind === 'clinic' && c.walk_in);
      if (walkins.length > 0) {
        return walkins.map((c) => `${c.name} (${c.hours}, 📞 ${c.contact})`).join(' · ');
      }
      return isEs
        ? 'Las clínicas mostradas recomiendan llamar antes para confirmar disponibilidad sin cita.'
        : 'Call ahead to confirm same-day intake slots at the matched clinic(s).';
    }

    if (/transit|bus|train|rail|metro|subway|transporte|llegar|address|dirección/.test(lower)) {
      return targetPool
        .slice(0, 3)
        .map((m) => `${m.name} — ${m.transit || m.address}`)
        .join(' · ');
    }

    if (/ada|wheelchair|ramp|silla|movilidad|accesib/.test(lower)) {
      const adaMatches = targetPool.filter((m) => m.ada_accessible);
      if (adaMatches.length > 0) {
        return adaMatches.map((m) => `♿ ${m.name} (${m.address})`).join(' · ');
      }
      return isEs
        ? 'Ninguna opción actual confirma acceso ADA completo; llama para confirmar adaptaciones.'
        : 'Call the location directly to confirm specific entrance/mobility accommodations.';
    }

    if (/bring|prepare|checklist|intake|document|llevar|preparar|documento/.test(lower)) {
      return isEs
        ? 'Sugerencia práctica: Lleva identificación si tienes (no es obligatoria en clínicas gratuitas), lista actual de medicinas y llega 15 min antes. Tus notas personales nunca se enviaron.'
        : 'Practical checklist: Bring any photo ID if available (not required at most free clinics), a list of current medications, and arrive 15 min early. Your private notes remain solely on this device.';
    }

    if (/english|spanish|español|espanol|language|idioma|hablan|mandarin|somali|polish|vietnamese/.test(lower)) {
      return targetPool
        .slice(0, 3)
        .map((m) => `${m.name}: ${(m.languages || ['English']).join(', ')}`)
        .join(' · ');
    }

    return targetPool
      .slice(0, 3)
      .map((m) => `${m.name} (${m.hours || 'See details'}, 📞 ${m.contact || 'N/A'})`)
      .join(' · ');
  };

  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!trimmedKey || allEligible.length === 0) {
    return { answer: deterministicReply(), mode: 'zero-key' };
  }

  const base = (endpoint || 'https://api.otari.ai/api/v1').replace(/\/+$/, '');
  const sanitizedContext = {
    lang: isEs ? 'Spanish' : 'English',
    query,
    question: quarantineInlinePii(qText).redactedPrompt,
    matches: allEligible.slice(0, 6).map((m) => ({
      kind: m.kind,
      name: m.name,
      hours: m.hours,
      walk_in: m.walk_in,
      ada_accessible: m.ada_accessible,
      languages: m.languages,
      transit: m.transit,
      address: m.address,
      contact: m.contact,
      beds_available: m.beds_available,
      services: m.services,
    })),
  };

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${trimmedKey}`,
      },
      body: JSON.stringify({
        model: model || 'openai:gpt-4o-mini',
        temperature: 0.2,
        max_tokens: 180,
        messages: [
          {
            role: 'system',
            content:
              'You are AidMesh Match Synthesizer. Answer concisely in 1-2 helpful sentences strictly from the provided verified clinic/shelter records in the requested language. Do not invent facts or request personal PII.',
          },
          { role: 'user', content: JSON.stringify(sanitizedContext) },
        ],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error('Empty answer');
    return { answer: content, mode: 'byok', model };
  } catch (err) {
    return { answer: deterministicReply(), mode: 'zero-key', warning: err.message };
  }
}
