// site.js – AidMesh Concierge Coordinator (Origin A :8001)
// Orchestrates Neuro-SAN agent graph via runner.js, local sly_data isolation, natural-language goal parsing,
// private-filter PII stripping, Consent Card approval, cross-origin iframe postMessage bridges, and Zero-Key / Otari BYOK synthesis.
// SPDX-License-Identifier: Apache-2.0

import {
  _assertAllowedPeer,
  clearSlyData,
  discoverPeers,
  getSlyData,
  initRuntime,
  loadAgentArtifacts,
  registerAction,
  setSlyData,
} from './runtime/engine.js';
import { buildToolTable, executeActionStep } from './runtime/runner.js';
import { invokePeerAction } from './runtime/action-transport.js';
import { escapeHTML, mountRoot, renderConsentModal, renderMatches, showToast } from './runtime/ui.js';
import { assertNoSecrets, filterWithAudit, sha256Digest } from './lib/private-filter.mjs';
import { deterministicSynthesize, synthesizeMatches } from './lib/synthesizer.mjs';
import { answerFollowupQuestion, parseNaturalIntent } from './lib/agent-planner.mjs';
import { t } from './lib/i18n.mjs';

const ALLOWLISTED_OUTBOUND_FIELDS = [
  'city',
  'age',
  'needs',
  'language',
  'uninsured',
  'family_household',
  'ada_required',
];
const PRIVATE_SLY_FIELDS = ['name', 'phone', 'email', 'ssn_or_id', 'private_notes'];
const DEFAULT_OTARI_ENDPOINT = 'https://api.otari.ai/api/v1';
const DEFAULT_OTARI_MODEL = 'openai:gpt-4o-mini';
const QUICK_CITIES = ['Portland', 'Salem', 'Seattle', 'New York', 'Austin', 'Chicago'];

// ── 1. Initialize Runtime & Register All 5 Declared website_* Actions ───────
initRuntime({ origin: window.location.origin });
const root = mountRoot('app');

registerAction('website_parse_intent', {
  description: 'Parses natural-language aid prompt (EN/ES), quarantines detected PII into local sly_data, and returns safe slots',
  parameters: { prompt: { type: 'string' }, lang: { type: 'string' } },
  handler: async ({ prompt = '', lang = state.lang } = {}) => {
    const parsed = await parseNaturalIntent(prompt, {
      lang,
      apiKey: sessionStorage.getItem('otari_key') || '',
      endpoint: sessionStorage.getItem('otari_endpoint') || DEFAULT_OTARI_ENDPOINT,
      model: sessionStorage.getItem('otari_model') || DEFAULT_OTARI_MODEL,
    });
    if (Object.keys(parsed.quarantined).length > 0) {
      const existing = getSlyData('private_profile') || {};
      setSlyData('private_profile', { ...existing, ...parsed.quarantined });
    }
    return parsed;
  },
});

registerAction('website_read_intake', {
  description: 'Reads intake form into isolated Origin A sly_data (sessionStorage) without leaking PII',
  parameters: {},
  handler: () => {
    const form = document.getElementById('intake-form');
    if (!form) return { stored: false, fieldCount: 0, privateFieldCount: 0 };

    const rawForm = new FormData(form);
    const profile = {
      name: (rawForm.get('name') || '').toString().trim(),
      phone: (rawForm.get('phone') || '').toString().trim(),
      email: (rawForm.get('email') || '').toString().trim(),
      ssn_or_id: (rawForm.get('ssn_or_id') || '').toString().trim(),
      private_notes: (rawForm.get('private_notes') || '').toString().trim(),
      city: (rawForm.get('city') || '').toString().trim(),
      age: rawForm.get('age') ? Number(rawForm.get('age')) : undefined,
      needs: (rawForm.get('needs') || 'both').toString(),
      language: (rawForm.get('language') || '').toString().trim(),
      uninsured: form.querySelector('input[name="uninsured"]')?.checked || false,
      family_household: form.querySelector('input[name="family_household"]')?.checked || false,
      ada_required: form.querySelector('input[name="ada_required"]')?.checked || false,
    };

    Object.keys(profile).forEach((k) => {
      if (profile[k] === '' || profile[k] === false || profile[k] === undefined || Number.isNaN(profile[k])) {
        delete profile[k];
      }
    });

    setSlyData('private_profile', profile);
    sessionStorage.setItem('aidmesh_intake', JSON.stringify(profile));

    return {
      stored: true,
      fieldCount: Object.keys(profile).length,
      privateFieldCount: PRIVATE_SLY_FIELDS.filter((k) => profile[k] !== undefined).length,
    };
  },
});

registerAction('website_filter_fields', {
  description: 'Runs private-filter allowlisting, secret assertions, and SHA-256 digest over sly_data',
  parameters: { allowedFields: { type: 'array', items: { type: 'string' } } },
  handler: async ({ allowedFields = ALLOWLISTED_OUTBOUND_FIELDS } = {}) => {
    const rawProfile =
      getSlyData('private_profile') || JSON.parse(sessionStorage.getItem('aidmesh_intake') || '{}');
    return await filterWithAudit(rawProfile, allowedFields);
  },
});

registerAction('website_render_matches', {
  description: 'Safely renders cross-origin clinic and shelter matches into #match-list',
  parameters: { matches: { type: 'array' }, lang: { type: 'string' } },
  handler: ({ matches = [], lang = state.lang } = {}) => {
    const count = renderMatches(matches, { containerId: 'match-list', lang });
    return { rendered: count };
  },
});

registerAction('website_answer_followup', {
  description: 'Answers user follow-up questions using only sanitized match records in Zero-Key or Otari BYOK mode',
  parameters: { question: { type: 'string' }, lang: { type: 'string' } },
  handler: async ({ question = '', lang = state.lang } = {}) => {
    return await answerFollowupQuestion(question, {
      query: state.lastOutboundPayload || {},
      clinics: state.lastClinics,
      shelters: state.lastShelters,
      lang,
      apiKey: sessionStorage.getItem('otari_key') || '',
      endpoint: sessionStorage.getItem('otari_endpoint') || DEFAULT_OTARI_ENDPOINT,
      model: sessionStorage.getItem('otari_model') || DEFAULT_OTARI_MODEL,
    });
  },
});

// ── 2. Application State ─────────────────────────────────────────────────────
const state = {
  lang: 'en',
  activeTab: 'matches', // 'matches' | 'mesh' | 'audit'
  activeFilter: 'all',  // 'all' | 'clinic' | 'shelter' | 'walk_in' | 'ada'
  selectedAgentNode: 'intake_coordinator',
  peerDrawerOpen: false,
  byokDrawerOpen: false,
  pipelineExpanded: true,
  manifest: null,
  network: null,
  toolTable: [],
  links: {},
  peers: [],
  discoveryMs: null,
  trace: [],
  lastClinics: [],
  lastShelters: [],
  lastSynthesis: null,
  lastFollowup: null,
  lastDigest: null,
  lastBridgeMs: null,
  lastOutboundPayload: null,
  busy: false,
};

const PIPELINE_STEPS = [
  { id: 'intake', icon: '📋', en: 'intake_coordinator · Read sly_data', es: 'intake_coordinator · Leer sly_data' },
  { id: 'filter', icon: '🔒', en: 'privacy_gatekeeper · Strip & Hash', es: 'privacy_gatekeeper · Filtrar y Hash' },
  { id: 'consent', icon: '✅', en: 'Consent Gate · User Approval', es: 'Puerta Consentimiento · Aprobación' },
  { id: 'bridge', icon: '🌐', en: 'Origin B & C · postMessage Bridges', es: 'Origen B y C · Puentes postMessage' },
  { id: 'synthesize', icon: '🤖', en: 'match_synthesizer · Rank & Guide', es: 'match_synthesizer · Resumir' },
];
const pipelineStatus = new Map();
PIPELINE_STEPS.forEach((s) => pipelineStatus.set(s.id, { status: 'pending', msg: '', timeMs: null }));

// Expose non-sensitive diagnostic handle on window for spec tools & judges (NEVER contains PII or API keys)
window.__AIDMESH_AGENT__ = {
  getRegisteredActions: () => Object.keys(window.registeredActions || {}),
  getToolTable: () => state.toolTable,
  getNetworkName: () => state.network?.name || 'aidmesh_concierge',
};

// ── 3. Form Draft Capture & Restore ──────────────────────────────────────────
function captureDraftValues() {
  const form = document.getElementById('intake-form');
  if (!form) return null;
  return {
    askPrompt: document.getElementById('ask-prompt-input')?.value || '',
    followupPrompt: document.getElementById('followup-input')?.value || '',
    needs: form.querySelector('input[name="needs"]:checked')?.value || 'both',
    city: form.elements.city?.value || '',
    age: form.elements.age?.value || '',
    language: form.elements.language?.value || '',
    uninsured: Boolean(form.elements.uninsured?.checked),
    family_household: Boolean(form.elements.family_household?.checked),
    ada_required: Boolean(form.elements.ada_required?.checked),
    name: form.elements.name?.value || '',
    phone: form.elements.phone?.value || '',
    email: form.elements.email?.value || '',
    ssn_or_id: form.elements.ssn_or_id?.value || '',
    private_notes: form.elements.private_notes?.value || '',
    detailsOpen: Boolean(document.getElementById('private-details-box')?.open),
  };
}

function restoreDraftValues(draft) {
  if (!draft) return;
  const askEl = document.getElementById('ask-prompt-input');
  if (askEl) askEl.value = draft.askPrompt || '';
  const fEl = document.getElementById('followup-input');
  if (fEl) fEl.value = draft.followupPrompt || '';
  const form = document.getElementById('intake-form');
  if (!form) return;
  const needRadio = form.querySelector(`input[name="needs"][value="${draft.needs}"]`);
  if (needRadio) needRadio.checked = true;
  if (form.elements.city) form.elements.city.value = draft.city;
  if (form.elements.age) form.elements.age.value = draft.age;
  if (form.elements.language) form.elements.language.value = draft.language;
  if (form.elements.uninsured) form.elements.uninsured.checked = draft.uninsured;
  if (form.elements.family_household) form.elements.family_household.checked = draft.family_household;
  if (form.elements.ada_required) form.elements.ada_required.checked = draft.ada_required;
  if (form.elements.name) form.elements.name.value = draft.name;
  if (form.elements.phone) form.elements.phone.value = draft.phone;
  if (form.elements.email) form.elements.email.value = draft.email;
  if (form.elements.ssn_or_id) form.elements.ssn_or_id.value = draft.ssn_or_id;
  if (form.elements.private_notes) form.elements.private_notes.value = draft.private_notes;
  const detailsBox = document.getElementById('private-details-box');
  if (detailsBox && draft.detailsOpen) detailsBox.open = true;
  syncCityChips();
  updatePrivateCountBadge();
}

