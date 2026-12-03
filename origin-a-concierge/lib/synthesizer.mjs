// synthesizer.mjs – Deterministic zero-key & optional BYOK Otari match synthesizer
// NEVER reads raw sly_data PII; operates strictly on sanitized query + public peer results.
// SPDX-License-Identifier: Apache-2.0

export function deterministicSynthesize({ query = {}, clinics = [], shelters = [], lang = 'en' }) {
  const city = query.city || (lang === 'es' ? 'tu zona' : 'your area');
  const eligibleClinics = clinics.filter((c) => c.eligible !== false);
  const eligibleShelters = shelters.filter((s) => s.eligible !== false);
  const totalOpenBeds = eligibleShelters.reduce((sum, s) => sum + (Number(s.beds_available) || 0), 0);

  const highlights = [];

  if (lang === 'es') {
    if (eligibleClinics.length > 0) {
      const top = eligibleClinics[0];
      highlights.push(`Atención Médica: ${eligibleClinics.length} clínica(s) elegible(s) en ${city}. Principal: ${top.name} (${top.hours}).`);
    } else if (query.needs === 'clinic' || query.needs === 'both') {
      highlights.push(`Atención Médica: No hubo coincidencias directas en "${city}". Prueba Portland, Salem, Seattle, New York, Austin, Chicago, San Francisco o Los Angeles.`);
    }
    if (eligibleShelters.length > 0) {
      const top = eligibleShelters[0];
      highlights.push(`Refugio: ${eligibleShelters.length} refugio(s) con ${totalOpenBeds} cama(s) disponibles en ${city}. Inmediato en ${top.name} (${top.beds_available} camas).`);
    } else if (query.needs === 'shelter' || query.needs === 'both') {
      highlights.push(`Refugio: No hay camas abiertas registradas en "${city}" ahora mismo.`);
    }
    if (query.uninsured) {
      highlights.push('Cobertura: Todas las clínicas listadas ofrecen tarifa ajustable o gratuita sin seguro médico.');
    }
    return {
      mode: 'zero-key',
      headline: `${eligibleClinics.length + eligibleShelters.length} Opción(es) Elegible(s) en ${city}`,
      highlights,
    };
  }

  if (eligibleClinics.length > 0) {
    const topClinic = eligibleClinics[0];
    highlights.push(
      `Medical Care: ${eligibleClinics.length} eligible community clinic(s) in ${city}. Top option: ${topClinic.name} (${topClinic.hours}; ${(topClinic.services || []).join(', ')}).`
    );
  } else if (clinics.length > 0) {
    highlights.push(
      `Medical Care: ${clinics.length} clinic(s) listed in ${city}, but age or accessibility filters flagged restrictions—call ahead to confirm.`
    );
  } else if (query.needs === 'clinic' || query.needs === 'both') {
    highlights.push(`Medical Care: No clinics matched "${city}". Try Portland, Salem, Seattle, New York, Austin, Chicago, San Francisco, or Los Angeles.`);
  }

  if (eligibleShelters.length > 0) {
    const topShelter = eligibleShelters[0];
    highlights.push(
      `Shelter Beds: ${eligibleShelters.length} eligible shelter(s) with ${totalOpenBeds} open bed(s) in ${city}. Closest immediate capacity: ${topShelter.name} (${topShelter.beds_available} open, ${topShelter.hours}).`
    );
  } else if (shelters.length > 0) {
    highlights.push(
      `Shelter Beds: ${shelters.length} shelter(s) in ${city}, though current household/age criteria excluded direct matches.`
    );
  } else if (query.needs === 'shelter' || query.needs === 'both') {
    highlights.push(`Shelter Beds: No open beds matched "${city}" right now. Try nearby cities or toggle family/ADA filters.`);
  }

  if (query.uninsured) {
    highlights.push('Zero-insurance friendly: Verified clinics accept uninsured patients on a sliding-scale / free basis.');
  }

  return {
    mode: 'zero-key',
    headline: `${eligibleClinics.length + eligibleShelters.length} Eligible Aid Match(es) in ${city}`,
    highlights,
  };
}

function parseSynthesisLines(content) {
  return String(content || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter(Boolean);
}

async function readStreamingCompletion(res, onToken) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        const delta = parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content ?? '';
        if (delta) {
          fullText += delta;
          if (typeof onToken === 'function') {
            onToken(fullText, parseSynthesisLines(fullText));
          }
        }
      } catch {
        // Ignore malformed partial SSE keep-alive comments
      }
    }
  }
  return fullText.trim();
}

/**
 * Optional BYOK LLM synthesis via Mozilla Otari (https://api.otari.ai/api/v1)
 * or any OpenAI-compatible chat completions endpoint (supports SSE streaming when onToken is provided).
 * Strictly passes ONLY anonymized query & peer match results; apiKey stays in sessionStorage only.
 */
export async function synthesizeMatches({
  query = {},
  clinics = [],
  shelters = [],
  lang = 'en',
  apiKey = '',
  endpoint = 'https://api.otari.ai/api/v1',
  model = 'openai:gpt-4o-mini',
  onToken = null,
}) {
  const baseline = deterministicSynthesize({ query, clinics, shelters, lang });
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';

  if (!trimmedKey) {
    return baseline;
  }

  const sanitizedContext = {
    response_language: lang === 'es' ? 'Spanish' : 'English',
    query: {
      city: query.city || '',
      age: query.age ?? null,
      needs: query.needs || 'both',
      language: query.language || 'any',
      uninsured: Boolean(query.uninsured),
      family_household: Boolean(query.family_household),
      ada_required: Boolean(query.ada_required),
    },
    clinics: clinics.slice(0, 5).map((c) => ({
      name: c.name,
      city: c.city,
      eligible: c.eligible,
      eligibility_note: c.eligibility_note,
      services: c.services,
      languages: c.languages,
      ada_accessible: c.ada_accessible,
      transit: c.transit,
      hours: c.hours,
      address: c.address,
    })),
    shelters: shelters.slice(0, 5).map((s) => ({
      name: s.name,
      city: s.city,
      eligible: s.eligible,
      eligibility_note: s.eligibility_note,
      beds_available: s.beds_available,
      languages: s.languages,
      ada_accessible: s.ada_accessible,
      transit: s.transit,
      hours: s.hours,
      address: s.address,
    })),
  };

  const base = (endpoint || 'https://api.otari.ai/api/v1').replace(/\/+$/, '');
  const url = `${base}/chat/completions`;
  const wantsStream = typeof onToken === 'function';

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${trimmedKey}`,
      },
      body: JSON.stringify({
        model: model || 'openai:gpt-4o-mini',
        temperature: 0.2,
        max_tokens: 260,
        stream: wantsStream,
        messages: [
          {
            role: 'system',
            content:
              'You are AidMesh Match Synthesizer. Given anonymized eligibility results from clinic and shelter peers, return 3 concise, practical, compassionate next-step bullet points in the requested response_language. Never ask for or repeat personal PII.',
          },
          {
            role: 'user',
            content: JSON.stringify(sanitizedContext),
          },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`LLM endpoint returned HTTP ${res.status}`);
    }

    const contentType = res.headers?.get?.('content-type') || '';
    let content = '';
    if (wantsStream && res.body && contentType.includes('text/event-stream')) {
      content = await readStreamingCompletion(res, onToken);
    } else {
      const data = await res.json();
      content = data?.choices?.[0]?.message?.content?.trim() || '';
    }

    if (!content) {
      throw new Error('Empty response from LLM endpoint');
    }

    const lines = parseSynthesisLines(content);

    return {
      mode: 'byok',
      streamed: Boolean(wantsStream && contentType.includes('text/event-stream')),
      endpoint: base,
      model: model || 'openai:gpt-4o-mini',
      headline: `${baseline.headline} · AI Concierge Brief`,
      highlights: lines.length > 0 ? lines : [content],
    };
  } catch (err) {
    return {
      ...baseline,
      mode: 'byok-fallback',
      warning: `Otari / BYOK inference unavailable (${err.message}); showing deterministic synthesis instead.`,
    };
  }
}
