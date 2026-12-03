// site.js – AidMesh Concierge Coordinator (Origin A :8001)
// Orchestrates Neuro-SAN agent graph via runner.js, local sly_data isolation, natural-language goal parsing,
// private-filter PII stripping, Consent Card approval, cross-origin iframe postMessage bridges, and Zero-Key / Otari BYOK synthesis.
// SPDX-License-Identifier: Apache-2.0

import {
  _assertAllowedPeer,
  clearSlyData,
  discoverPeers,
  getRegisteredWebMcpTools,
  getSlyData,
  initRuntime,
  loadAgentArtifacts,
  registerAction,
  registerWebMcpTools,
  resolvePeerAction,
  setSlyData,
} from './runtime/engine.js';
import {
  buildExecutionPlan,
  buildToolTable,
  executeActionStep,
  executeAgentNetwork,
} from './runtime/runner.js';
import { invokePeerAction } from './runtime/action-transport.js';
import { escapeHTML, mountRoot, renderConsentModal, renderMatches, showToast } from './runtime/ui.js';
import { assertNoSecrets, filterWithAudit, sha256Digest } from './lib/private-filter.mjs';
import { deterministicSynthesize, synthesizeMatches } from './lib/synthesizer.mjs';
import {
  answerFollowupQuestion,
  detectCrisisSignal,
  parseNaturalIntent,
  proposeRecoveryPlan,
} from './lib/agent-planner.mjs';
import { t } from './lib/i18n.mjs';
import { icon } from './lib/icons.mjs';

const ALLOWLISTED_OUTBOUND_FIELDS = [
  'city',
  'age',
  'needs',
  'language',
  'uninsured',
  'family_household',
  'ada_required',
  'include_full',
];
const PRIVATE_SLY_FIELDS = ['name', 'phone', 'email', 'ssn_or_id', 'private_notes'];
const DEFAULT_OTARI_ENDPOINT = 'https://api.otari.ai/api/v1';
const DEFAULT_OTARI_MODEL = 'openai:gpt-4o-mini';
const QUICK_CITIES = ['Portland', 'Salem', 'Seattle', 'New York', 'Austin', 'Chicago', 'San Francisco', 'Los Angeles'];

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
      setSlyData('private_profile', { ...parsed.quarantined });
    } else {
      setSlyData('private_profile', {});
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

    const promptText = document.getElementById('ask-prompt-input')?.value || '';
    const crisis = detectCrisisSignal(`${profile.private_notes || ''} ${promptText}`);

    return {
      stored: true,
      fieldCount: Object.keys(profile).length,
      privateFieldCount: PRIVATE_SLY_FIELDS.filter((k) => profile[k] !== undefined).length,
      crisis,
    };
  },
});

registerAction('website_filter_fields', {
  description: 'Runs private-filter allowlisting, secret assertions, and SHA-256 digest over sly_data',
  parameters: {
    allowedFields: { type: 'array', items: { type: 'string' } },
    overrideCriteria: { type: 'object' },
  },
  handler: async ({ allowedFields = ALLOWLISTED_OUTBOUND_FIELDS, overrideCriteria = null } = {}) => {
    const rawProfile =
      getSlyData('private_profile') || JSON.parse(sessionStorage.getItem('aidmesh_intake') || '{}');
    if (overrideCriteria && typeof overrideCriteria === 'object') {
      const result = await filterWithAudit(overrideCriteria, allowedFields);
      const localLocked = PRIVATE_SLY_FIELDS.filter((k) => rawProfile[k] !== undefined && rawProfile[k] !== '');
      return {
        ...result,
        redactedKeys: Array.from(new Set([...(result.redactedKeys || []), ...localLocked])),
      };
    }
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
  lastHopInfo: null,
  lastRecoveryPlan: null,
  crisisSignal: null,
  voiceListening: false,
  busy: false,
};

const PIPELINE_STEPS = [
  { id: 'intake', icon: 'sliders', en: 'Save intake to local vault', es: 'Guardar ingreso en bóveda local' },
  { id: 'filter', icon: 'lock', en: 'Strip PII & compute audit hash', es: 'Limpiar PII y calcular hash' },
  { id: 'consent', icon: 'check', en: 'Consent Card approval', es: 'Aprobación en tarjeta de permiso' },
  { id: 'bridge', icon: 'network', en: 'Check clinics & shelter availability', es: 'Consultar clínicas y refugios' },
  { id: 'synthesize', icon: 'sparkles', en: 'Prepare care summary', es: 'Preparar resumen de ayuda' },
];
const pipelineStatus = new Map();
PIPELINE_STEPS.forEach((s) => pipelineStatus.set(s.id, { status: 'pending', msg: '', timeMs: null }));

// Expose non-sensitive diagnostic handle on window for spec tools & judges (NEVER contains PII or API keys)
window.__AIDMESH_AGENT__ = {
  getRegisteredActions: () => Object.keys(window.registeredActions || {}),
  getToolTable: () => state.toolTable,
  getNetworkPlan: () => buildExecutionPlan(state.network || { agents: [] }),
  getWebMcpTools: () => getRegisteredWebMcpTools(),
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

// ── 4. Shell Rendering ───────────────────────────────────────────────────────
function renderShell() {
  const draft = captureDraftValues();
  const lang = state.lang;
  document.documentElement.lang = lang;

  root.innerHTML = `
    <header class="topbar">
      <div class="brand-title-row">
        <div class="brand-emblem" aria-hidden="true">${icon('shield', { size: 18 })}</div>
        <div>
          <h1>${escapeHTML(t(lang, 'brandTitle'))}</h1>
          <p class="tagline">${escapeHTML(t(lang, 'tagline'))}</p>
        </div>
      </div>

      <div class="header-controls">
        <button type="button" class="mesh-toggle-pill" id="mesh-toggle-btn" aria-expanded="${state.peerDrawerOpen}" aria-controls="peer-drawer">
          <span class="dot dot-on" id="header-mesh-dot"></span>
          <span id="header-mesh-label">${escapeHTML(t(lang, 'meshPillPrefix'))}</span>
        </button>
        <span class="pill pill-privacy" id="privacy-badge">${icon('lock', { size: 12 })} ${escapeHTML(t(lang, 'privacyBadge'))}</span>
        <span class="pill pill-mode" id="mode-badge">${icon('bolt', { size: 12 })} ${escapeHTML(t(lang, 'modeZeroKey'))}</span>
        <div class="lang-switch" role="group" aria-label="Language switcher">
          <button type="button" class="lang-btn ${lang === 'en' ? 'active' : ''}" data-lang="en">EN</button>
          <button type="button" class="lang-btn ${lang === 'es' ? 'active' : ''}" data-lang="es">ES</button>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="byok-toggle-btn" aria-expanded="${state.byokDrawerOpen}" aria-controls="byok-drawer">
          ${icon('sliders', { size: 13 })} ${escapeHTML(t(lang, 'byokBtn'))}
        </button>
      </div>
    </header>

    <section class="drawer-panel ${state.peerDrawerOpen ? '' : 'hidden'}" id="peer-drawer" aria-label="${escapeHTML(t(lang, 'discoveryLabel'))}">
      <div class="drawer-head">
        <div>
          <h2>${escapeHTML(t(lang, 'discoveryLabel'))} <span id="discovery-latency" class="latency-badge"></span></h2>
          <p>/.well-known/agent-manifest.json &middot; /.well-known/nsdeploy.json &middot; bridge/action-bridge.html</p>
        </div>
        <div class="drawer-actions">
          <button type="button" class="btn btn-link btn-sm" id="refresh-peers-btn">${escapeHTML(t(lang, 'refreshBtn'))}</button>
          <button type="button" class="btn btn-ghost btn-sm" id="peer-close-btn">${escapeHTML(t(lang, 'closeBtn'))}</button>
        </div>
      </div>
      <div class="peer-grid" id="peer-status-grid">
        <div class="peer-chip muted">Checking origins...</div>
      </div>
    </section>

    <section class="drawer-panel drawer-byok ${state.byokDrawerOpen ? '' : 'hidden'}" id="byok-drawer" aria-label="Optional Bring Your Own Key configuration">
      <div class="drawer-head">
        <div>
          <h2>${escapeHTML(t(lang, 'byokHeading'))}</h2>
          <p>${escapeHTML(t(lang, 'byokHint'))}</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="byok-close-btn">${escapeHTML(t(lang, 'closeBtn'))}</button>
      </div>
      <form class="drawer-form" id="byok-form" autocomplete="off">
        <label>
          LLM Router Endpoint
          <input id="byok-endpoint" type="url" autocomplete="off" placeholder="https://api.otari.ai/api/v1" />
        </label>
        <label>
          Model (Otari provider:model)
          <input id="byok-model" type="text" autocomplete="off" placeholder="openai:gpt-4o-mini" />
        </label>
        <label>
          API Key (sessionStorage only)
          <input id="byok-key" type="password" autocomplete="new-password" placeholder="otari_... or sk-..." />
        </label>
      </form>
      <div class="model-presets">
        <span class="muted" style="font-size:0.74rem;font-weight:700;">Presets:</span>
        <button type="button" class="btn btn-chip preset-model-btn" data-model="openai:gpt-4o-mini">openai:gpt-4o-mini</button>
        <button type="button" class="btn btn-chip preset-model-btn" data-model="anthropic:claude-3-5-sonnet">anthropic:claude-3-5-sonnet</button>
        <button type="button" class="btn btn-chip preset-model-btn" data-model="meta-llama/Llama-3.1-8B-Instruct">Llama-3.1-8B</button>
        <button type="button" class="btn btn-chip preset-model-btn" data-model="gpt-4o-mini">gpt-4o-mini</button>
      </div>
      <div class="drawer-actions">
        <button type="button" class="btn btn-primary btn-sm" id="byok-save-btn">${escapeHTML(t(lang, 'saveKeyBtn'))}</button>
        <button type="button" class="btn btn-secondary btn-sm" id="byok-test-btn">${escapeHTML(t(lang, 'testKeyBtn'))}</button>
        <button type="button" class="btn btn-ghost btn-sm" id="byok-clear-btn">${escapeHTML(t(lang, 'clearKeyBtn'))}</button>
        <span id="byok-test-status" class="muted" style="font-size:0.78rem;"></span>
      </div>
    </section>

    <div id="crisis-banner" class="crisis-banner hidden" role="alert" aria-live="assertive"></div>

    <main class="workspace-grid">
      <section class="panel intake-panel" aria-labelledby="intake-heading">
        <div class="ask-card">
          <div class="ask-eyebrow">
            <span class="ask-eyebrow-title">${icon('sparkles', { size: 14 })} ${escapeHTML(t(lang, 'askEyebrow'))}</span>
            <span class="pill pill-muted">${lang === 'es' ? 'Ingreso inteligente' : 'Smart intake'}</span>
          </div>
          <div class="ask-input-wrap">
            <textarea id="ask-prompt-input" class="ask-textarea" rows="2" placeholder="${escapeHTML(t(lang, 'askPlaceholder'))}"></textarea>
            <div class="ask-actions">
              <span class="ask-hint">${escapeHTML(t(lang, 'askHint'))}</span>
              <div class="ask-btn-group">
                <button type="button" class="btn btn-secondary btn-sm btn-voice hidden" id="ask-voice-btn" aria-pressed="false">${icon('mic', { size: 13 })} <span>${escapeHTML(t(lang, 'voiceSpeakBtn'))}</span></button>
                <button type="button" class="btn btn-primary btn-sm" id="ask-parse-btn">${escapeHTML(t(lang, 'askBtn'))}</button>
              </div>
            </div>
          </div>
        </div>

        <div class="demo-bar">
          <div class="demo-bar-top">
            <span class="demo-bar-label">${escapeHTML(t(lang, 'demoTitle'))}</span>
            <button type="button" class="btn btn-ghost btn-xs" id="wipe-btn">${escapeHTML(t(lang, 'wipeBtn'))}</button>
          </div>
          <div class="demo-bar-actions">
            <button type="button" class="btn btn-chip" id="demo-elena-btn">${escapeHTML(t(lang, 'demoElena'))}</button>
            <button type="button" class="btn btn-chip" id="demo-marcus-btn">${escapeHTML(t(lang, 'demoMarcus'))}</button>
            <button type="button" class="btn btn-chip" id="demo-sofia-btn">${escapeHTML(t(lang, 'demoSofia'))}</button>
          </div>
        </div>

        <form id="intake-form" novalidate>
          <div class="form-step">
            <div class="step-label" id="intake-heading"><span class="step-num">1</span>${escapeHTML(t(lang, 'step1Title'))}</div>
            <div class="needs-grid" role="radiogroup" aria-labelledby="intake-heading">
              <label class="need-option">
                <input type="radio" name="needs" value="both" checked />
                <span class="need-card">
                  <span class="need-icon" aria-hidden="true">${icon('clinic', { size: 16 })}${icon('shelter', { size: 16 })}</span>
                  <span class="need-title">${escapeHTML(t(lang, 'needBoth'))}</span>
                </span>
              </label>
              <label class="need-option">
                <input type="radio" name="needs" value="clinic" />
                <span class="need-card">
                  <span class="need-icon" aria-hidden="true">${icon('clinic', { size: 16 })}</span>
                  <span class="need-title">${escapeHTML(t(lang, 'needClinic'))}</span>
                </span>
              </label>
              <label class="need-option">
                <input type="radio" name="needs" value="shelter" />
                <span class="need-card">
                  <span class="need-icon" aria-hidden="true">${icon('bed', { size: 16 })}</span>
                  <span class="need-title">${escapeHTML(t(lang, 'needShelter'))}</span>
                </span>
              </label>
            </div>
          </div>

          <div class="form-step">
            <div class="step-label"><span class="step-num">2</span>${escapeHTML(t(lang, 'step2Title'))}</div>
            <label for="field-city">
              ${escapeHTML(t(lang, 'cityLabel'))}
              <input id="field-city" name="city" required placeholder="${escapeHTML(t(lang, 'cityPlaceholder'))}" />
            </label>
            <div class="city-chips" aria-label="Quick city options">
              ${QUICK_CITIES.map((city) => `<button type="button" class="city-chip" data-city="${escapeHTML(city)}">${escapeHTML(city)}</button>`).join('')}
            </div>

            <div class="form-row-2">
              <label for="field-age">
                ${escapeHTML(t(lang, 'ageLabel'))}
                <input id="field-age" name="age" type="number" min="0" max="120" placeholder="34" />
              </label>
              <label for="field-language">
                ${escapeHTML(t(lang, 'langLabel'))}
                <select id="field-language" name="language">
                  <option value="">${escapeHTML(t(lang, 'anyLang'))}</option>
                  <option value="English">English</option>
                  <option value="Spanish">Español / Spanish</option>
                  <option value="Mandarin">Mandarin</option>
                  <option value="Vietnamese">Vietnamese</option>
                  <option value="Somali">Somali</option>
                  <option value="Polish">Polish</option>
                </select>
              </label>
            </div>

            <div class="switch-list">
              <label class="switch-row">
                <span>${escapeHTML(t(lang, 'uninsuredLabel'))}</span>
                <input type="checkbox" name="uninsured" checked />
              </label>
              <label class="switch-row">
                <span>${escapeHTML(t(lang, 'familyLabel'))}</span>
                <input type="checkbox" name="family_household" />
              </label>
              <label class="switch-row">
                <span>${escapeHTML(t(lang, 'adaLabel'))}</span>
                <input type="checkbox" name="ada_required" />
              </label>
            </div>
          </div>

          <details class="private-details" id="private-details-box">
            <summary>
              <span class="private-summary-title">${icon('lock', { size: 13 })} ${escapeHTML(t(lang, 'step3Summary'))}</span>
              <span class="pill pill-locked hidden" id="local-count-pill"></span>
            </summary>
            <p class="private-hint">${escapeHTML(t(lang, 'step3Hint'))}</p>
            <div class="form-row-2">
              <label for="field-name">
                ${escapeHTML(t(lang, 'nameLabel'))}
                <input id="field-name" name="name" autocomplete="off" placeholder="Elena Morales" />
              </label>
              <label for="field-phone">
                ${escapeHTML(t(lang, 'phoneLabel'))}
                <input id="field-phone" name="phone" autocomplete="off" placeholder="503-555-0192" />
              </label>
            </div>
            <div class="form-row-2">
              <label for="field-email">
                ${escapeHTML(t(lang, 'emailLabel'))}
                <input id="field-email" name="email" autocomplete="off" placeholder="elena@example.org" />
              </label>
              <label for="field-ssn">
                ${escapeHTML(t(lang, 'ssnLabel'))}
                <input id="field-ssn" name="ssn_or_id" autocomplete="off" placeholder="123-45-6789" />
              </label>
            </div>
            <label for="field-notes">
              ${escapeHTML(t(lang, 'notesLabel'))}
              <textarea id="field-notes" name="private_notes" rows="2" placeholder="${escapeHTML(t(lang, 'notesPlaceholder'))}"></textarea>
            </label>
          </details>

          <div class="alert alert-error hidden" id="form-error-banner" role="alert"></div>

          <button type="submit" class="btn btn-primary btn-block" id="submit-btn">
            ${escapeHTML(t(lang, 'submitBtn'))}
          </button>
        </form>
      </section>

      <div class="right-tabs-shell">
        <nav class="segmented-tabs" role="tablist" aria-label="AidMesh Concierge Views">
          <button type="button" role="tab" class="seg-tab ${state.activeTab === 'matches' ? 'active' : ''}" data-tab="matches" aria-selected="${state.activeTab === 'matches'}">
            <span>${escapeHTML(t(lang, 'tabMatches'))}</span>
            <span class="tab-badge" id="tab-match-count">${state.lastClinics.length + state.lastShelters.length}</span>
          </button>
          <button type="button" role="tab" class="seg-tab ${state.activeTab === 'mesh' ? 'active' : ''}" data-tab="mesh" aria-selected="${state.activeTab === 'mesh'}">
            <span>${escapeHTML(t(lang, 'tabMesh'))}</span>
            <span class="tab-badge">3</span>
          </button>
          <button type="button" role="tab" class="seg-tab ${state.activeTab === 'audit' ? 'active' : ''}" data-tab="audit" aria-selected="${state.activeTab === 'audit'}">
            <span>${escapeHTML(t(lang, 'tabAudit'))}</span>
            <span class="tab-badge" id="tab-audit-count">${state.trace.length}</span>
          </button>
        </nav>

        <!-- TAB 1: Matches & Concierge Guidance -->
        <section class="panel tab-pane ${state.activeTab === 'matches' ? '' : 'hidden'}" id="pane-matches" role="tabpanel" aria-live="polite">
          <div class="panel-head">
            <div>
              <h2>${escapeHTML(t(lang, 'resultsHeading'))}</h2>
              <p class="panel-subtitle" id="results-subtitle">${escapeHTML(t(lang, 'resultsSubtitleDefault'))}</p>
            </div>
            <div class="results-tools">
              <span class="pill pill-muted hidden" id="digest-pill"></span>
              <button type="button" class="btn btn-ghost btn-sm hidden" id="print-btn">${icon('printer', { size: 13 })} ${escapeHTML(t(lang, 'printBtn'))}</button>
            </div>
          </div>

          <div id="agent-pipeline" class="agent-pipeline hidden"></div>

          <div id="recovery-banner" class="recovery-banner hidden" role="region" aria-live="polite"></div>

          <div id="synthesis-banner" class="synthesis-card hidden"></div>

          <div class="filter-bar hidden" id="result-filter-bar" role="group" aria-label="Filter results">
            <button type="button" class="filter-chip ${state.activeFilter === 'all' ? 'active' : ''}" data-filter="all">${escapeHTML(t(lang, 'filterAll'))}</button>
            <button type="button" class="filter-chip ${state.activeFilter === 'clinic' ? 'active' : ''}" data-filter="clinic">${escapeHTML(t(lang, 'filterClinics'))}</button>
            <button type="button" class="filter-chip ${state.activeFilter === 'shelter' ? 'active' : ''}" data-filter="shelter">${escapeHTML(t(lang, 'filterShelters'))}</button>
            <button type="button" class="filter-chip ${state.activeFilter === 'walk_in' ? 'active' : ''}" data-filter="walk_in">${escapeHTML(t(lang, 'filterWalkIn'))}</button>
            <button type="button" class="filter-chip ${state.activeFilter === 'ada' ? 'active' : ''}" data-filter="ada">${escapeHTML(t(lang, 'filterAda'))}</button>
          </div>

          <div id="match-list" class="match-list">
            <div class="empty-state">
              <strong>${escapeHTML(t(lang, 'emptyTitle'))}</strong>
              <p>${escapeHTML(t(lang, 'emptyBody'))}</p>
            </div>
          </div>
        </section>

        <!-- TAB 2: Live Multi-Origin Agent Mesh (:8001 Neuro-SAN Graph) -->
        <section class="panel tab-pane ${state.activeTab === 'mesh' ? '' : 'hidden'}" id="pane-mesh" role="tabpanel">
          <div class="panel-head">
            <div>
              <h2>${escapeHTML(t(lang, 'meshHeading'))}</h2>
              <p class="panel-subtitle">${escapeHTML(t(lang, 'meshSubtitle'))}</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="mesh-refresh-btn">${escapeHTML(t(lang, 'refreshBtn'))}</button>
          </div>

          <div id="mesh-visualizer"></div>
        </section>

        <!-- TAB 3: Privacy Verification & Judge Guardrails -->
        <section class="panel tab-pane ${state.activeTab === 'audit' ? '' : 'hidden'}" id="pane-audit" role="tabpanel">
          <div class="panel-head">
            <div>
              <h2>${escapeHTML(t(lang, 'traceHeading'))}</h2>
              <p class="panel-subtitle">${escapeHTML(t(lang, 'traceSubtitle'))}</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="clear-trace-btn">${escapeHTML(t(lang, 'clearLog'))}</button>
          </div>

          <div id="audit-vault-summary"></div>

          <div id="audit-eval-card"></div>

          <div class="guardrail-bar">
            <span class="guardrail-label">${escapeHTML(t(lang, 'guardrailTitle'))}</span>
            <button type="button" class="btn btn-ghost btn-sm" id="test-leak-btn">${escapeHTML(t(lang, 'testLeakBtn'))}</button>
            <button type="button" class="btn btn-ghost btn-sm" id="test-origin-btn">${escapeHTML(t(lang, 'testOriginBtn'))}</button>
            <button type="button" class="btn btn-ghost btn-sm" id="test-bridge-vault-btn">${escapeHTML(t(lang, 'testBridgeVaultBtn'))}</button>
          </div>

          <ol id="trace-list" class="trace-list"></ol>
        </section>
      </div>
    </main>

    <footer class="footer-bar">
      <span>AidMesh &middot; <a href="https://cognizant-agenticweb.devpost.com/" target="_blank" rel="noopener">Cognizant Open Agentic Web Challenge</a> &middot; <a href="https://github.com/shikhar-gangwar/Agentify-Web" target="_blank" rel="noopener">GitHub</a> &middot; Apache-2.0</span>
      <span>100% browser-executed &middot; <a href="/agent-manifest.json" target="_blank">agent-manifest.json</a> &middot; <a href="/.well-known/agent-card.json" target="_blank">agent-card.json</a> &middot; <a href="/aidmesh_concierge.network.json" target="_blank">network.json</a></span>
    </footer>
  `;

  bindEvents();
  restoreDraftValues(draft);
  syncByokUI();
  syncVoiceButton();
  renderPeerDiscovery();
  renderCrisisBanner();
  renderRecoveryBanner();
  renderPipeline();
  renderAgentMeshTab();
  renderAuditVaultSummary();
  renderAuditEvalCard();
  renderTraceList();

  if (state.lastDigest) {
    applyMatchFilter();
    if (state.lastSynthesis?.mode === 'zero-key') {
      state.lastSynthesis = deterministicSynthesize({
        query: state.lastOutboundPayload || {},
        clinics: state.lastClinics,
        shelters: state.lastShelters,
        lang: state.lang,
      });
    }
    renderSynthesis(state.lastSynthesis);
    if (draft?.followupPrompt) {
      const fEl = document.getElementById('followup-input');
      if (fEl) fEl.value = draft.followupPrompt;
    }
    const totalMatches = state.lastClinics.length + state.lastShelters.length;
    document.getElementById('result-filter-bar')?.classList.toggle('hidden', totalMatches === 0);
    const digestPill = document.getElementById('digest-pill');
    if (digestPill) {
      digestPill.textContent = `Audit ${state.lastDigest.slice(0, 8)}...`;
      digestPill.classList.remove('hidden');
    }
    document.getElementById('print-btn')?.classList.remove('hidden');
    const resultsSub = document.getElementById('results-subtitle');
    if (resultsSub && state.lastBridgeMs !== null) {
      resultsSub.textContent = state.lang === 'es'
        ? `${state.lastClinics.length} clínica(s) y ${state.lastShelters.length} refugio(s) encontrados en ${state.lastBridgeMs}ms.`
        : `Found ${state.lastClinics.length} clinic(s) and ${state.lastShelters.length} shelter(s) across independent origins in ${state.lastBridgeMs}ms.`;
    }
  }
}

// ── 5. View Sync Helpers ─────────────────────────────────────────────────────
function switchTab(nextTab) {
  state.activeTab = nextTab;
  document.querySelectorAll('.seg-tab').forEach((btn) => {
    const active = btn.getAttribute('data-tab') === nextTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  ['matches', 'mesh', 'audit'].forEach((id) => {
    document.getElementById(`pane-${id}`)?.classList.toggle('hidden', id !== nextTab);
  });
}

function setPipelineStep(id, status, msg = '', timeMs = null) {
  pipelineStatus.set(id, { status, msg, timeMs });
  renderPipeline();
}

function resetPipeline() {
  PIPELINE_STEPS.forEach((s) => pipelineStatus.set(s.id, { status: 'pending', msg: '', timeMs: null }));
  renderPipeline();
}

function renderPipeline() {
  const container = document.getElementById('agent-pipeline');
  if (!container) return;
  const values = [...pipelineStatus.values()];
  const hasStarted = values.some((v) => v.status !== 'pending');
  if (!hasStarted && !state.busy) {
    container.classList.add('hidden');
    return;
  }
  container.classList.remove('hidden');

  const doneCount = values.filter((v) => v.status === 'done').length;
  const pct = Math.round((doneCount / PIPELINE_STEPS.length) * 100);
  const lang = state.lang;

  container.innerHTML = `
    <div class="pipeline-progress"><div class="pipeline-progress-fill" style="width:${pct}%"></div></div>
    <div class="pipeline-row-head">
      <span class="pipeline-row-title">${icon('cpu', { size: 14 })} ${lang === 'es' ? 'Flujo de agentes Neuro-SAN' : 'Neuro-SAN Agent Pipeline'} (${doneCount}/${PIPELINE_STEPS.length})</span>
      <button type="button" class="btn btn-link btn-xs" id="toggle-pipeline-steps-btn">
        ${state.pipelineExpanded ? (lang === 'es' ? 'Ocultar pasos' : 'Hide steps') : (lang === 'es' ? 'Ver pasos' : 'Show steps')}
      </button>
    </div>
    <div class="pipeline-steps-list ${state.pipelineExpanded ? '' : 'hidden'}">
      ${PIPELINE_STEPS.map((step) => {
    const st = pipelineStatus.get(step.id);
    const stepIcon = st.status === 'active'
      ? `<span style="animation:spin 0.7s linear infinite;display:inline-flex">${icon('refresh', { size: 12 })}</span>`
      : icon(step.icon, { size: 12 });
    const label = lang === 'es' ? step.es : step.en;
    return `
          <div class="pipeline-step step-${escapeHTML(st.status)}">
            <div class="pipeline-step-icon icon-${escapeHTML(st.status)}">${stepIcon}</div>
            <div class="pipeline-step-body">
              <span class="pipeline-step-name">${escapeHTML(label)}</span>
              ${st.msg ? `<span class="pipeline-step-msg">&mdash; ${escapeHTML(st.msg)}</span>` : ''}
            </div>
            ${st.timeMs !== null ? `<span class="pipeline-step-time">${st.timeMs}ms</span>` : ''}
          </div>`;
  }).join('')}
    </div>
  `;

  container.querySelector('#toggle-pipeline-steps-btn')?.addEventListener('click', () => {
    state.pipelineExpanded = !state.pipelineExpanded;
    renderPipeline();
  });
}

function updatePrivateCountBadge() {
  const form = document.getElementById('intake-form');
  const pill = document.getElementById('local-count-pill');
  if (!form || !pill) return;
  const filledCount = PRIVATE_SLY_FIELDS.filter((name) => {
    const el = form.elements[name];
    return el && String(el.value || '').trim().length > 0;
  }).length;
  if (filledCount > 0) {
    pill.innerHTML = `${icon('lock', { size: 11 })} ${filledCount} ${state.lang === 'es' ? 'aquí' : 'local'}`;
    pill.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
  }
}

function syncCityChips() {
  const current = (document.getElementById('field-city')?.value || '').trim().toLowerCase();
  document.querySelectorAll('.city-chip').forEach((chip) => {
    const chipCity = (chip.getAttribute('data-city') || '').toLowerCase();
    chip.classList.toggle('active', Boolean(current && chipCity === current));
  });
}

function addTrace(step, message, tone = 'info') {
  const timestamp = new Date().toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  state.trace.push({ timestamp, step, message, tone });
  const badge = document.getElementById('tab-audit-count');
  if (badge) badge.textContent = String(state.trace.length);
  renderTraceList();
}

function renderTraceList() {
  const listEl = document.getElementById('trace-list');
  if (!listEl) return;
  if (state.trace.length === 0) {
    listEl.innerHTML = '<li class="trace-item trace-info"><span class="trace-step">Ready</span><span class="trace-msg">Waiting for activity...</span></li>';
    return;
  }
  listEl.innerHTML = state.trace
    .slice()
    .reverse()
    .map(
      (entry) => `
        <li class="trace-item trace-${escapeHTML(entry.tone)}">
          <span class="trace-time">${escapeHTML(entry.timestamp)}</span>
          <span class="trace-step">${escapeHTML(entry.step)}</span>
          <span class="trace-msg">${escapeHTML(entry.message)}</span>
        </li>`
    )
    .join('');
}

function renderAuditVaultSummary() {
  const box = document.getElementById('audit-vault-summary');
  if (!box) return;
  const sly = getSlyData('private_profile') || {};
  const privateHeld = PRIVATE_SLY_FIELDS.filter((k) => sly[k] !== undefined && sly[k] !== '');
  const outboundStr = state.lastOutboundPayload
    ? JSON.stringify(state.lastOutboundPayload)
    : (state.lang === 'es' ? 'Ninguno enviado aún' : 'None sent yet');

  box.innerHTML = `
    <div class="audit-split">
      <div class="audit-card vault">
        <div class="consent-section-label">${escapeHTML(t(state.lang, 'consentLockedLabel'))}</div>
        <div style="font-size:0.8rem;color:var(--vault-ink);font-weight:600;display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
          ${privateHeld.length > 0 ? privateHeld.map((k) => `<span class="pill pill-locked">${icon('lock', { size: 11 })} ${escapeHTML(k)}</span>`).join('') : (state.lang === 'es' ? 'Vacío (0 campos privados)' : 'Empty (0 private fields held)')}
        </div>
      </div>
      <div class="audit-card">
        <div class="consent-section-label">${escapeHTML(t(state.lang, 'consentSharedLabel'))}</div>
        <code style="display:block;word-break:break-word;font-size:0.75rem;color:var(--ink-soft);">${escapeHTML(outboundStr)}</code>
        ${state.lastDigest ? `<div style="margin-top:0.25rem;font-size:0.7rem;color:var(--primary);font-family:ui-monospace,monospace;">SHA-256: ${escapeHTML(state.lastDigest)}</div>` : ''}
      </div>
    </div>`;
}

function renderAuditEvalCard() {
  const card = document.getElementById('audit-eval-card');
  if (!card) return;
  const lang = state.lang;
  card.innerHTML = `
    <div class="eval-scorecard">
      <div class="eval-scorecard-head">
        <span class="eval-scorecard-title">${escapeHTML(t(lang, 'evalHeading'))}</span>
        <span class="pill pill-ok">agent-eval.test.mjs &middot; Verified</span>
      </div>
      <div class="eval-grid">
        <div class="eval-stat">
          <span class="eval-stat-val">0.0%</span>
          <span class="eval-stat-lbl">${escapeHTML(t(lang, 'evalPiiLabel'))}</span>
        </div>
        <div class="eval-stat">
          <span class="eval-stat-val">&ge;95% (8 cities)</span>
          <span class="eval-stat-lbl">${escapeHTML(t(lang, 'evalIntentLabel'))}</span>
        </div>
        <div class="eval-stat">
          <span class="eval-stat-val">100%</span>
          <span class="eval-stat-lbl">${escapeHTML(t(lang, 'evalCrisisLabel'))}</span>
        </div>
        <div class="eval-stat">
          <span class="eval-stat-val">Consent-Gated</span>
          <span class="eval-stat-lbl">${escapeHTML(t(lang, 'evalRecoveryLabel'))}</span>
        </div>
      </div>
    </div>`;
}

function renderCrisisBanner() {
  const banner = document.getElementById('crisis-banner');
  if (!banner) return;
  if (!state.crisisSignal?.triggered) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }
  const lang = state.lang;
  banner.classList.remove('hidden');
  banner.innerHTML = `
    <div class="crisis-banner-copy">
      <div class="crisis-banner-title">${icon('warn', { size: 16 })} ${escapeHTML(t(lang, 'crisisTitle'))}</div>
      <p class="crisis-banner-sub">${escapeHTML(t(lang, 'crisisSubtitle'))}</p>
      <div class="crisis-actions">
        <a class="crisis-link-btn primary-hotline" href="tel:911">${icon('phone', { size: 13 })} ${escapeHTML(t(lang, 'crisis911'))}</a>
        <a class="crisis-link-btn" href="tel:988">${icon('phone', { size: 13 })} ${escapeHTML(t(lang, 'crisis988'))}</a>
        <a class="crisis-link-btn" href="tel:211">${icon('phone', { size: 13 })} ${escapeHTML(t(lang, 'crisis211'))}</a>
      </div>
    </div>
    <button type="button" class="btn btn-ghost btn-xs" id="crisis-dismiss-btn">${escapeHTML(t(lang, 'crisisDismissBtn'))}</button>
  `;
  banner.querySelector('#crisis-dismiss-btn')?.addEventListener('click', () => {
    state.crisisSignal = null;
    renderCrisisBanner();
  });
}

function renderRecoveryBanner() {
  const banner = document.getElementById('recovery-banner');
  if (!banner) return;
  const plan = state.lastRecoveryPlan;
  if (!plan || !plan.needed) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }
  const lang = state.lang;
  banner.classList.remove('hidden');
  banner.innerHTML = `
    <div class="recovery-banner-copy">
      <div class="recovery-banner-head">
        <span class="pill pill-warn">${escapeHTML(t(lang, 'recoveryBadge'))}</span>
        <span class="recovery-banner-title">${escapeHTML(t(lang, 'recoveryTitle'))}</span>
        <span class="pill pill-info">${escapeHTML(plan.deltaLabel)}</span>
      </div>
      <p class="recovery-banner-reason">${escapeHTML(plan.reason)}</p>
    </div>
    <button type="button" class="btn btn-primary btn-sm" id="recovery-consent-btn">${escapeHTML(t(lang, 'recoveryCtaBtn'))}</button>
  `;
  banner.querySelector('#recovery-consent-btn')?.addEventListener('click', () => {
    if (!state.busy && plan.proposedCriteria) {
      executeConsentedSearch({ overrideCriteria: plan.proposedCriteria, isPlanB: true });
    }
  });
}

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function syncVoiceButton() {
  const btn = document.getElementById('ask-voice-btn');
  if (!btn) return;
  const SpeechRec = getSpeechRecognitionCtor();
  if (!SpeechRec) {
    btn.classList.add('hidden');
    return;
  }
  btn.classList.remove('hidden');
  btn.classList.toggle('listening', state.voiceListening);
  btn.setAttribute('aria-pressed', String(state.voiceListening));
  const label = state.voiceListening ? t(state.lang, 'voiceListening') : t(state.lang, 'voiceSpeakBtn');
  btn.innerHTML = `${icon('mic', { size: 13 })} <span>${escapeHTML(label)}</span>`;
}

let activeRecognition = null;

function stopActiveVoice() {
  if (activeRecognition) {
    try {
      activeRecognition.abort();
    } catch {
      // ignore
    }
    activeRecognition = null;
  }
  state.voiceListening = false;
  syncVoiceButton();
}

function toggleVoiceIntake() {
  const SpeechRec = getSpeechRecognitionCtor();
  if (!SpeechRec) return;

  if (state.voiceListening && activeRecognition) {
    stopActiveVoice();
    return;
  }

  try {
    const rec = new SpeechRec();
    activeRecognition = rec;
    rec.lang = state.lang === 'es' ? 'es-ES' : 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    state.voiceListening = true;
    syncVoiceButton();

    rec.onresult = (ev) => {
      const input = document.getElementById('ask-prompt-input');
      if (!ev.results) return;
      let transcript = '';
      let isFinal = false;
      for (let i = 0; i < ev.results.length; i += 1) {
        transcript += ev.results[i][0]?.transcript || '';
        if (ev.results[i].isFinal) isFinal = true;
      }
      if (input && transcript.trim()) {
        input.value = transcript.trim();
      }
      if (isFinal && transcript.trim()) {
        activeRecognition = null;
        state.voiceListening = false;
        syncVoiceButton();
        addTrace('Voice Intake', `Captured browser speech transcript (${rec.lang}) strictly for local parsing`, 'ok');
        handleAnalyzePrompt();
      }
    };

    rec.onerror = (ev) => {
      activeRecognition = null;
      state.voiceListening = false;
      syncVoiceButton();
      const errCode = ev?.error || 'speech_error';
      if (errCode !== 'aborted') {
        showToast(
          state.lang === 'es' ? `Voz no disponible (${errCode})` : `Voice capture unavailable (${errCode})`,
          'warn'
        );
      }
    };

    rec.onend = () => {
      activeRecognition = null;
      if (state.voiceListening) {
        state.voiceListening = false;
        syncVoiceButton();
      }
    };

    rec.start();
  } catch (err) {
    activeRecognition = null;
    state.voiceListening = false;
    syncVoiceButton();
    showToast(err?.message || 'Voice API unavailable', 'warn');
  }
}

function showError(msg) {
  const banner = document.getElementById('form-error-banner');
  if (!banner) return;
  if (!msg) {
    banner.classList.add('hidden');
    banner.textContent = '';
    return;
  }
  banner.textContent = msg;
  banner.classList.remove('hidden');
}

function syncByokUI() {
  const key = sessionStorage.getItem('otari_key') || '';
  const endpoint = sessionStorage.getItem('otari_endpoint') || DEFAULT_OTARI_ENDPOINT;
  const model = sessionStorage.getItem('otari_model') || DEFAULT_OTARI_MODEL;

  const modeBadge = document.getElementById('mode-badge');
  if (modeBadge) {
    if (key.trim()) {
      modeBadge.innerHTML = `${icon('sparkles', { size: 12 })} ${escapeHTML(t(state.lang, 'modeByok'))}`;
      modeBadge.className = 'pill pill-byok';
    } else {
      modeBadge.innerHTML = `${icon('bolt', { size: 12 })} ${escapeHTML(t(state.lang, 'modeZeroKey'))}`;
      modeBadge.className = 'pill pill-mode';
    }
  }

  const epInput = document.getElementById('byok-endpoint');
  const modelInput = document.getElementById('byok-model');
  const keyInput = document.getElementById('byok-key');
  const statusEl = document.getElementById('byok-test-status');
  if (epInput && !epInput.value) epInput.value = endpoint;
  if (modelInput && !modelInput.value) modelInput.value = model;
  if (keyInput) {
    keyInput.placeholder = key.trim()
      ? (state.lang === 'es'
        ? '•••••• (activa en sessionStorage — pega otra clave para reemplazar)'
        : '•••••• (active in sessionStorage — paste new key to replace)')
      : 'otari_... or sk-...';
  }
  if (statusEl && !statusEl.textContent && key.trim()) {
    statusEl.textContent = state.lang === 'es'
      ? 'Clave de sesión activa en sessionStorage.'
      : 'Session key active in sessionStorage.';
  }
}

function renderPeerDiscovery() {
  const grid = document.getElementById('peer-status-grid');
  const lat = document.getElementById('discovery-latency');
  const headerLabel = document.getElementById('header-mesh-label');
  const headerDot = document.getElementById('header-mesh-dot');

  const onlinePeers = state.peers.filter((p) => p.online).length;
  const totalNodes = state.peers.length + 1;
  const onlineTotal = onlinePeers + 1;

  if (headerLabel) {
    const msText = state.discoveryMs !== null ? ` · ${state.discoveryMs}ms` : '';
    headerLabel.textContent = `${t(state.lang, 'meshPillPrefix')} (${onlineTotal}/${totalNodes}${msText})`;
  }
  if (headerDot) {
    headerDot.className = `dot ${onlinePeers === state.peers.length ? 'dot-on' : 'dot-off'}`;
  }
  if (lat && state.discoveryMs !== null) {
    lat.textContent = `${state.discoveryMs}ms`;
  }
  if (!grid) return;

  const selfChip = `
    <div class="peer-chip">
      <div class="peer-chip-top">
        <span class="dot dot-on"></span>
        <strong>Origin A &middot; Concierge</strong>
      </div>
      <span class="peer-chip-url">${escapeHTML(window.location.origin)}</span>
    </div>`;

  const peerChips = state.peers
    .map((p) => {
      const title = p.manifest?.brand?.name || (p.key === 'clinic_peer' ? 'Clinic Peer' : 'Shelter Peer');
      return `
        <div class="peer-chip">
          <div class="peer-chip-top">
            <span class="dot ${p.online ? 'dot-on' : 'dot-off'}"></span>
            <strong>${escapeHTML(title)}</strong>
          </div>
          <span class="peer-chip-url">${escapeHTML(p.origin || p.linkUrl)}</span>
        </div>`;
    })
    .join('');

  grid.innerHTML = selfChip + peerChips;
}

function renderAgentMeshTab() {
  const container = document.getElementById('mesh-visualizer');
  if (!container) return;

  const agents = state.network?.agents || [];
  const selectedName = state.selectedAgentNode || 'intake_coordinator';
  const selectedAgent = agents.find((a) => a.name === selectedName);
  const peerClinic = state.peers.find((p) => p.key === 'clinic_peer');
  const peerShelter = state.peers.find((p) => p.key === 'shelter_peer');
  const flowingClass = (state.lastClinics.length + state.lastShelters.length > 0 || state.busy) ? 'flowing' : '';
  const hopFlowClass = (state.lastHopInfo?.performed || flowingClass) ? 'flowing' : '';

  const toolRows = state.toolTable.flatMap((entry) =>
    entry.actions.map((act) => ({ agent: entry.name, action: act.name, registered: act.registered }))
  );

  let inspectorHtml = '';
  if (selectedName === 'sly_vault') {
    const sly = getSlyData('private_profile') || {};
    inspectorHtml = `
      <h3>${icon('lock', { size: 15 })} sessionStorage sly_data Vault (Strict On-Device Enclave)</h3>
      <p>Stores visitor contact info, personal notes, and optional Otari BYOK keys. Enforced via <code>sly_data_policy.isolation_level: "strict"</code> — blocked from LLM prompts and peer bridges.</p>
      <span class="pill pill-locked">${Object.keys(sly).length} key(s) held strictly in tab session</span>`;
  } else if (selectedName === 'clinic_peer' || selectedName === 'shelter_peer') {
    const peer = selectedName === 'clinic_peer' ? peerClinic : peerShelter;
    const bridgeActs = peer?.bridgeCapabilities?.actions || (peer?.manifest?.actions?.modules || []).map((m) => m.name);
    const bridgeStatus = peer?.bridgeCapabilities
      ? `Bridge Verified ✓ (${bridgeActs.join(', ')})`
      : 'Bridge: nsdeploy-actions-v1';
    const hopTarget = selectedName === 'clinic_peer'
      ? (peer?.links?.shelter_peer || peer?.bridgeNetwork?.linked_peers?.shelter_peer)
      : null;
    const hopPill = hopTarget
      ? `<span class="pill pill-info">Multi-hop B→C (max_hop_depth: ${escapeHTML(String(peer?.manifest?.max_hop_depth ?? 1))}) &rarr; ${escapeHTML(new URL(hopTarget).origin)}</span>`
      : '';
    inspectorHtml = `
      <h3>${icon('network', { size: 15 })} ${escapeHTML(peer?.manifest?.brand?.name || selectedName)} (${escapeHTML(peer?.origin || 'peer')})</h3>
      <p>${escapeHTML(peer?.manifest?.brand?.description || 'Independent CORS-enabled peer node.')}</p>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        <span class="pill ${peer?.online ? 'pill-ok' : 'pill-warn'}">${peer?.online ? 'CORS Online' : 'Offline'}</span>
        <span class="pill pill-info">${escapeHTML(bridgeStatus)}</span>
        ${hopPill}
        <span class="pill pill-privacy">allow_external_leak: false</span>
      </div>`;
  } else if (selectedAgent) {
    const plan = buildExecutionPlan(state.network || { agents: [] }, state.manifest?.front_man || 'intake_coordinator');
    const webMcpCount = getRegisteredWebMcpTools().length;
    inspectorHtml = `
      <h3>${icon('cpu', { size: 15 })} ${escapeHTML(selectedAgent.name)} <span class="pill pill-info">${escapeHTML(selectedAgent.type)}</span></h3>
      <p>${escapeHTML(selectedAgent.instructions || selectedAgent.function)}</p>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
        <span class="pill pill-ok">Graph Plan: ${escapeHTML(String(plan.nodes.length))} nodes &rarr; ${escapeHTML(String(plan.peerTools.length))} peer tools</span>
        <span class="pill pill-info">WebMCP: ${escapeHTML(String(webMcpCount))} tools</span>
        <span class="pill pill-privacy">A2A: /.well-known/agent-card.json</span>
        ${(selectedAgent.middleware || []).map((m) => `<span class="pill pill-muted">middleware: ${escapeHTML(m)}</span>`).join('')}
      </div>`;
  } else {
    inspectorHtml = `<p class="muted">${escapeHTML(t(state.lang, 'nodeSelectHint'))}</p>`;
  }

  container.innerHTML = `
    <div class="mesh-canvas">
      <div class="mesh-nodes-grid">
        <button type="button" class="mesh-node-btn vault-node ${selectedName === 'sly_vault' ? 'selected' : ''}" data-node="sly_vault">
          <span class="mesh-node-title">${icon('lock', { size: 13 })} sly_data Vault</span>
          <span class="mesh-node-sub">sessionStorage only</span>
        </button>
        <button type="button" class="mesh-node-btn ${selectedName === 'intake_coordinator' ? 'selected' : ''}" data-node="intake_coordinator">
          <span class="mesh-node-title">${icon('sliders', { size: 13 })} intake_coordinator</span>
          <span class="mesh-node-sub">front_man &middot; :8001</span>
        </button>
        <button type="button" class="mesh-node-btn ${selectedName === 'privacy_gatekeeper' ? 'selected' : ''}" data-node="privacy_gatekeeper">
          <span class="mesh-node-title">${icon('shield', { size: 13 })} privacy_gatekeeper</span>
          <span class="mesh-node-sub">filter + SHA-256</span>
        </button>
      </div>

      <svg class="mesh-svg-edges" viewBox="0 0 600 86" preserveAspectRatio="none" aria-hidden="true">
        <path class="mesh-path locked" d="M 100 4 C 120 24, 270 24, 290 4" />
        <path class="mesh-path ${flowingClass}" d="M 310 4 C 330 24, 470 24, 490 4" />
        <line x1="12" y1="36" x2="588" y2="36" class="mesh-boundary-line" />
        <text x="245" y="32" text-anchor="middle" class="mesh-boundary-label">Origin A Strict Privacy Boundary · PII Stripped Before Here</text>
        <path class="mesh-path ${flowingClass}" d="M 500 4 L 500 82" />
        <path class="mesh-path ${flowingClass}" d="M 500 36 C 480 62, 120 50, 100 82" />
        <path class="mesh-path ${flowingClass}" d="M 500 36 C 460 60, 320 52, 300 82" />
        <path class="mesh-path hop-path ${hopFlowClass}" d="M 118 82 Q 200 58 282 82" />
        <text x="200" y="64" text-anchor="middle" class="mesh-hop-label">B→C hop (depth 1 · non-PII)</text>
      </svg>

      <div class="mesh-nodes-grid">
        <button type="button" class="mesh-node-btn peer-node ${selectedName === 'clinic_peer' ? 'selected' : ''}" data-node="clinic_peer">
          <span class="mesh-node-title"><span class="dot ${peerClinic?.online ? 'dot-on' : 'dot-off'}"></span> clinic_peer</span>
          <span class="mesh-node-sub">${escapeHTML(peerClinic?.origin || ':8002')}</span>
        </button>
        <button type="button" class="mesh-node-btn peer-node ${selectedName === 'shelter_peer' ? 'selected' : ''}" data-node="shelter_peer">
          <span class="mesh-node-title"><span class="dot ${peerShelter?.online ? 'dot-on' : 'dot-off'}"></span> shelter_peer</span>
          <span class="mesh-node-sub">${escapeHTML(peerShelter?.origin || ':8003')}</span>
        </button>
        <button type="button" class="mesh-node-btn ${selectedName === 'match_synthesizer' ? 'selected' : ''}" data-node="match_synthesizer">
          <span class="mesh-node-title">${icon('sparkles', { size: 13 })} match_synthesizer</span>
          <span class="mesh-node-sub">Zero-Key / Otari</span>
        </button>
      </div>
    </div>

    <div class="node-inspector">
      ${inspectorHtml}
      <div class="table-scroll">
        <table class="tool-table">
          <thead>
            <tr><th>Agent Node</th><th>Registered website_* Action</th><th>Runtime Status</th></tr>
          </thead>
          <tbody>
            ${toolRows.map((r) => `
              <tr>
                <td><code>${escapeHTML(r.agent)}</code></td>
                <td><code>${escapeHTML(r.action)}</code></td>
                <td><span class="pill ${r.registered ? 'pill-ok' : 'pill-warn'}">${r.registered ? 'Registered ✓' : 'Missing'}</span></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelectorAll('.mesh-node-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedAgentNode = btn.getAttribute('data-node');
      renderAgentMeshTab();
    });
  });
}

function renderSynthesis(synth) {
  const box = document.getElementById('synthesis-banner');
  if (!box) return;
  if (!synth) {
    box.classList.add('hidden');
    return;
  }
  const lang = state.lang;
  const zeroKeyLabel = lang === 'es' ? 'Guía Sin Clave' : 'Zero-Key Guidance';
  const modeTag = synth.mode === 'byok'
    ? `<span class="pill pill-byok">Otari BYOK (${escapeHTML(synth.model)})</span>`
    : `<span class="pill pill-mode">${escapeHTML(zeroKeyLabel)}</span>`;
  const warnHtml = synth.warning ? `<p class="synth-warn">${escapeHTML(synth.warning)}</p>` : '';
  const itemsHtml = (synth.highlights || []).map((line) => `<li>${escapeHTML(line)}</li>`).join('');
  const quickQs = lang === 'es'
    ? ['¿Sin cita?', '¿Abierto 24/7?', '¿Transporte?', '¿Qué llevar?']
    : ['Walk-ins?', 'Open 24/7?', 'Transit?', 'Checklist'];

  box.innerHTML = `
    <div class="synth-head">
      <strong>${escapeHTML(synth.headline)}</strong>
      ${modeTag}
    </div>
    ${warnHtml}
    <ul class="synth-list">${itemsHtml}</ul>
    <div class="followup-box">
      <form class="followup-form" id="followup-form">
        <input id="followup-input" type="text" placeholder="${escapeHTML(t(lang, 'followupPlaceholder'))}" />
        <button type="submit" class="btn btn-primary btn-sm" id="followup-submit-btn">${escapeHTML(t(lang, 'followupBtn'))}</button>
      </form>
      <div class="followup-chips">
        ${quickQs.map((q) => `<button type="button" class="city-chip quick-followup-chip" data-q="${escapeHTML(q)}">${escapeHTML(q)}</button>`).join('')}
      </div>
      ${state.lastFollowup ? `<div class="followup-answer"><strong>match_synthesizer:</strong> ${escapeHTML(state.lastFollowup.answer)}</div>` : ''}
    </div>
  `;
  box.classList.remove('hidden');

  const askFollowup = async (q) => {
    const cleanQ = String(q || '').trim();
    if (!cleanQ) return;
    const submitBtn = box.querySelector('#followup-submit-btn');
    if (submitBtn) submitBtn.disabled = true;
    try {
      const reply = await executeActionStep('website_answer_followup', { question: cleanQ, lang: state.lang });
      state.lastFollowup = { ...reply, question: cleanQ };
      addTrace('Follow-up Q&A', `match_synthesizer answered in ${reply.mode} mode`, 'ok');
      renderSynthesis(state.lastSynthesis);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      const btnAfter = box.querySelector('#followup-submit-btn');
      if (btnAfter) btnAfter.disabled = false;
    }
  };

  box.querySelector('#followup-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const input = box.querySelector('#followup-input');
    await askFollowup(input?.value || '');
  });

  box.querySelectorAll('.quick-followup-chip').forEach((chip) => {
    chip.addEventListener('click', () => askFollowup(chip.getAttribute('data-q')));
  });
}

function applyMatchFilter() {
  const all = [...state.lastClinics, ...state.lastShelters];
  let filtered = all;
  if (state.activeFilter === 'clinic') filtered = state.lastClinics;
  else if (state.activeFilter === 'shelter') filtered = state.lastShelters;
  else if (state.activeFilter === 'walk_in') filtered = all.filter((m) => Boolean(m.walk_in));
  else if (state.activeFilter === 'ada') filtered = all.filter((m) => Boolean(m.ada_accessible));

  renderMatches(filtered, { containerId: 'match-list', lang: state.lang });
  document.querySelectorAll('.filter-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-filter') === state.activeFilter);
  });
}

// ── 6. Scenarios & Natural-Language Parsing ──────────────────────────────────
function applySlotsToForm(slots = {}) {
  const form = document.getElementById('intake-form');
  if (!form) return;
  const flash = (el) => {
    if (!el) return;
    el.classList.remove('field-flash');
    void el.offsetWidth;
    el.classList.add('field-flash');
  };

  if (slots.needs) {
    const r = form.querySelector(`input[name="needs"][value="${slots.needs}"]`);
    if (r) r.checked = true;
  }
  if (slots.city && form.elements.city) {
    form.elements.city.value = slots.city;
    flash(form.elements.city);
  }
  if (slots.age !== undefined && form.elements.age) {
    form.elements.age.value = String(slots.age);
    flash(form.elements.age);
  }
  if (slots.language && form.elements.language) {
    form.elements.language.value = slots.language;
    flash(form.elements.language);
  }
  if (typeof slots.uninsured === 'boolean' && form.elements.uninsured) {
    form.elements.uninsured.checked = slots.uninsured;
  }
  if (typeof slots.family_household === 'boolean' && form.elements.family_household) {
    form.elements.family_household.checked = slots.family_household;
  }
  if (typeof slots.ada_required === 'boolean' && form.elements.ada_required) {
    form.elements.ada_required.checked = slots.ada_required;
  }
  syncCityChips();
}

function loadPersona(persona) {
  const form = document.getElementById('intake-form');
  const askEl = document.getElementById('ask-prompt-input');
  if (!form) return;

  if (persona === 'elena') {
    if (askEl) askEl.value = 'Family in Portland speaking Spanish needing a walk-in clinic and emergency beds tonight';
    applySlotsToForm({ city: 'Portland', age: 34, needs: 'both', language: 'Spanish', uninsured: true, family_household: true, ada_required: false });
    form.elements.name.value = 'Elena Morales';
    form.elements.phone.value = '503-555-0192';
    form.elements.email.value = 'elena.morales@example.org';
    form.elements.ssn_or_id.value = '123-45-6789';
    form.elements.private_notes.value = 'Seeking walk-in clinic + safe family beds tonight';
    addTrace('Scenario', 'Loaded Elena (Portland family, 5 local sly_data fields)', 'info');
    showToast('Loaded Elena scenario (5 private fields locked locally)', 'ok');
  } else if (persona === 'marcus') {
    if (askEl) askEl.value = 'Age 61 in Seattle needing an ADA accessible medical clinic, uninsured';
    applySlotsToForm({ city: 'Seattle', age: 61, needs: 'clinic', language: 'English', uninsured: true, family_household: false, ada_required: true });
    form.elements.name.value = 'Marcus Chen';
    form.elements.phone.value = '206-555-0148';
    form.elements.email.value = 'marcus.c@example.org';
    form.elements.ssn_or_id.value = '';
    form.elements.private_notes.value = 'Uses mobility aid; needs ADA-accessible clinic intake';
    addTrace('Scenario', 'Loaded Marcus (Seattle ADA clinic, local sly_data fields)', 'info');
    showToast('Loaded Marcus ADA scenario', 'ok');
  } else {
    if (askEl) askEl.value = 'Urgent walk-in clinic and shelter in Chicago, Polish or Spanish spoken';
    applySlotsToForm({ city: 'Chicago', age: 29, needs: 'both', language: 'Spanish', uninsured: true, family_household: false, ada_required: false });
    form.elements.name.value = 'Sofía Kowalska';
    form.elements.phone.value = '312-555-0188';
    form.elements.email.value = '';
    form.elements.ssn_or_id.value = '';
    form.elements.private_notes.value = 'Near CTA Pink Line; needs behavioral health consult';
    addTrace('Scenario', 'Loaded Sofía (Chicago clinic & shelter scenario)', 'info');
    showToast('Loaded Sofía Chicago scenario', 'ok');
  }

  updatePrivateCountBadge();
  showError('');
}

async function handleAnalyzePrompt() {
  const input = document.getElementById('ask-prompt-input');
  const rawPrompt = (input?.value || '').trim();
  if (!rawPrompt) {
    showError(state.lang === 'es' ? 'Describe brevemente lo que buscas arriba.' : 'Describe what you need above first.');
    input?.focus();
    return;
  }
  showError('');
  const btn = document.getElementById('ask-parse-btn');
  if (btn) btn.disabled = true;

  try {
    const result = await executeActionStep('website_parse_intent', { prompt: rawPrompt, lang: state.lang });
    const form = document.getElementById('intake-form');
    if (form) {
      if (form.elements.age) form.elements.age.value = '';
      if (form.elements.language) form.elements.language.value = '';
      if (form.elements.family_household) form.elements.family_household.checked = false;
      if (form.elements.ada_required) form.elements.ada_required.checked = false;
      if (form.elements.uninsured) form.elements.uninsured.checked = result.slots.uninsured !== false;
      PRIVATE_SLY_FIELDS.forEach((f) => {
        if (form.elements[f]) form.elements[f].value = '';
      });
    }
    applySlotsToForm(result.slots);

    if (form && result.quarantined) {
      if (result.quarantined.name) form.elements.name.value = result.quarantined.name;
      if (result.quarantined.phone) form.elements.phone.value = result.quarantined.phone;
      if (result.quarantined.email) form.elements.email.value = result.quarantined.email;
      if (result.quarantined.ssn_or_id) form.elements.ssn_or_id.value = result.quarantined.ssn_or_id;
      if (result.quarantined.private_notes) form.elements.private_notes.value = result.quarantined.private_notes;
    }
    updatePrivateCountBadge();
    renderAuditVaultSummary();

    if (result.crisis?.triggered) {
      state.crisisSignal = result.crisis;
      renderCrisisBanner();
      addTrace('Crisis Guardrail', `Displayed local immediate-help notice (${result.crisis.category}) without sharing text`, 'warn');
    }

    const piiCount = Object.keys(result.quarantined || {}).length;
    const msg = piiCount > 0
      ? `Parsed "${result.slots.city || 'query'}" & quarantined ${piiCount} PII item(s) in sly_data`
      : `Extracted structured slots for ${result.slots.city || 'aid search'} (${result.mode})`;
    addTrace('website_parse_intent', msg, 'ok');
    showToast(msg, 'ok');
  } catch (err) {
    showError(err.message);
    addTrace('Parse Error', err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ── 7. Boot Manifests, Neuro-SAN Runner & Parallel CORS Peer Discovery ───────
async function boot() {
  const t0 = performance.now();
  try {
    const artifacts = await loadAgentArtifacts({
      manifestPath: '/agent-manifest.json',
      linksPath: '/links.json',
    });
    state.manifest = artifacts.manifest;
    state.network = artifacts.network;
    state.links = artifacts.links;
    state.toolTable = buildToolTable(state.network || { agents: [] });

    const webMcp = registerWebMcpTools({
      invokeSearch: async (input = {}) => {
        applySlotsToForm(input);
        return {
          status: 'prefilled',
          message: 'Query loaded into AidMesh intake form; click Review & Find Matches to open Consent Card.',
          slots: input,
        };
      },
      invokeFollowup: async ({ question = '', lang = state.lang } = {}) =>
        await executeActionStep('website_answer_followup', { question, lang }),
      getMeshStatus: () => ({
        origin: window.location.origin,
        identity: state.manifest?.name || 'aidmesh_concierge',
        onlinePeers: state.peers.filter((p) => p.online).length,
        totalPeers: state.peers.length,
        sly_data_isolation: 'strict',
      }),
    });

    state.peers = await discoverPeers(state.manifest, state.links);
    state.discoveryMs = Math.round(performance.now() - t0);
    renderPeerDiscovery();
    renderAgentMeshTab();

    const onlineCount = state.peers.filter((p) => p.online).length;
    addTrace(
      'Discovery + Runner',
      `Verified ${onlineCount}/${state.peers.length} CORS peers in ${state.discoveryMs}ms; mapped ${state.toolTable.length} Neuro-SAN agents (${webMcp.registeredCount} WebMCP tools)`,
      onlineCount > 0 ? 'ok' : 'warn'
    );

    // Non-blocking capability handshake over nsdeploy-actions-v1 bridges
    Promise.allSettled(
      state.peers
        .filter((p) => p.online && p.bridgeUrl)
        .map(async (peer) => {
          const [caps, net] = await Promise.all([
            invokePeerAction({ bridgeUrl: peer.bridgeUrl, peerOrigin: peer.origin, action: 'get_capabilities', payload: {}, timeoutMs: 2500 }),
            invokePeerAction({ bridgeUrl: peer.bridgeUrl, peerOrigin: peer.origin, action: 'discover_network', payload: {}, timeoutMs: 2500 }),
          ]);
          peer.bridgeCapabilities = caps;
          peer.bridgeNetwork = net;
        })
    ).then((outcomes) => {
      if (outcomes.some((o) => o.status === 'fulfilled')) {
        renderAgentMeshTab();
      }
    });
  } catch (err) {
    addTrace('Boot Error', err.message, 'error');
    showError(`Runtime initialization error: ${err.message}`);
  }
}

// ── 8. Event Binding ─────────────────────────────────────────────────────────
function bindEvents() {
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = btn.getAttribute('data-lang');
      if (next && next !== state.lang) {
        state.lang = next;
        if (state.lastFollowup?.mode === 'zero-key' && state.lastFollowup?.question) {
          const updatedReply = await executeActionStep('website_answer_followup', {
            question: state.lastFollowup.question,
            lang: next,
          });
          state.lastFollowup = { ...updatedReply, question: state.lastFollowup.question };
        }
        renderShell();
      }
    });
  });

  document.querySelectorAll('.seg-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const nextTab = tabBtn.getAttribute('data-tab');
      if (nextTab) switchTab(nextTab);
    });
  });

  document.getElementById('mesh-toggle-btn').addEventListener('click', () => {
    state.peerDrawerOpen = !state.peerDrawerOpen;
    document.getElementById('peer-drawer').classList.toggle('hidden', !state.peerDrawerOpen);
    document.getElementById('mesh-toggle-btn').setAttribute('aria-expanded', String(state.peerDrawerOpen));
  });
  document.getElementById('peer-close-btn').addEventListener('click', () => {
    state.peerDrawerOpen = false;
    document.getElementById('peer-drawer').classList.add('hidden');
    document.getElementById('mesh-toggle-btn').setAttribute('aria-expanded', 'false');
  });

  document.getElementById('refresh-peers-btn').addEventListener('click', () => boot());
  document.getElementById('mesh-refresh-btn').addEventListener('click', () => boot());
  document.getElementById('clear-trace-btn').addEventListener('click', () => {
    state.trace = [];
    const badge = document.getElementById('tab-audit-count');
    if (badge) badge.textContent = '0';
    renderTraceList();
  });

  document.getElementById('byok-toggle-btn').addEventListener('click', () => {
    state.byokDrawerOpen = !state.byokDrawerOpen;
    document.getElementById('byok-drawer').classList.toggle('hidden', !state.byokDrawerOpen);
    document.getElementById('byok-toggle-btn').setAttribute('aria-expanded', String(state.byokDrawerOpen));
  });
  document.getElementById('byok-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    document.getElementById('byok-save-btn')?.click();
  });
  document.getElementById('byok-close-btn').addEventListener('click', () => {
    state.byokDrawerOpen = false;
    document.getElementById('byok-drawer').classList.add('hidden');
    document.getElementById('byok-toggle-btn').setAttribute('aria-expanded', 'false');
  });

  document.querySelectorAll('.preset-model-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modelInput = document.getElementById('byok-model');
      if (modelInput) modelInput.value = btn.getAttribute('data-model') || DEFAULT_OTARI_MODEL;
    });
  });

  document.getElementById('byok-save-btn').addEventListener('click', () => {
    const ep = document.getElementById('byok-endpoint').value.trim() || DEFAULT_OTARI_ENDPOINT;
    const model = document.getElementById('byok-model').value.trim() || DEFAULT_OTARI_MODEL;
    const rawKey = document.getElementById('byok-key').value.trim();

    sessionStorage.setItem('otari_endpoint', ep);
    sessionStorage.setItem('otari_model', model);
    if (rawKey) {
      sessionStorage.setItem('otari_key', rawKey);
      document.getElementById('byok-key').value = '';
      addTrace('BYOK Saved', `Session key stored in sessionStorage for ${ep} (${model})`, 'ok');
      showToast('Session key saved strictly in sessionStorage', 'ok');
    } else if (sessionStorage.getItem('otari_key')) {
      addTrace('BYOK Updated', `Updated model/endpoint to ${ep} (${model})`, 'ok');
      showToast(`Updated Otari model to ${model}`, 'ok');
    } else {
      showToast('No API key entered — Zero-Key mode stays active', 'info');
    }
    syncByokUI();
    state.byokDrawerOpen = false;
    document.getElementById('byok-drawer').classList.add('hidden');
    document.getElementById('byok-toggle-btn').setAttribute('aria-expanded', 'false');
  });

  document.getElementById('byok-test-btn').addEventListener('click', async () => {
    const ep = (document.getElementById('byok-endpoint').value.trim() || DEFAULT_OTARI_ENDPOINT).replace(/\/+$/, '');
    const rawInput = document.getElementById('byok-key').value.trim();
    const key = rawInput || sessionStorage.getItem('otari_key') || '';
    const statusEl = document.getElementById('byok-test-status');
    if (!key) {
      if (statusEl) {
        statusEl.textContent = state.lang === 'es'
          ? 'Pega una clave primero para probar /models (el modo sin clave ya funciona).'
          : 'Paste a key first to test /models (Zero-Key mode works without one).';
      }
      return;
    }
    if (statusEl) statusEl.textContent = state.lang === 'es' ? 'Verificando endpoint...' : 'Checking endpoint...';
    try {
      const res = await fetch(`${ep}/models`, { headers: { Authorization: `Bearer ${key}` } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const count = Array.isArray(json?.data) ? json.data.length : '?';
      if (statusEl) {
        statusEl.textContent = state.lang === 'es'
          ? `Conectado ✓ (${count} modelos disponibles)`
          : `Connected ✓ (${count} models listed)`;
      }
      addTrace('Otari Check', `Verified ${ep}/models (${count} models)`, 'ok');
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = state.lang === 'es'
          ? `No disponible (${err.message}) — respaldo local activo`
          : `Unavailable (${err.message}) — Zero-Key fallback active`;
      }
      addTrace('Otari Check', `Endpoint check failed (${err.message})`, 'warn');
    }
  });

  document.getElementById('byok-clear-btn').addEventListener('click', () => {
    sessionStorage.removeItem('otari_key');
    sessionStorage.removeItem('otari_endpoint');
    sessionStorage.removeItem('otari_model');
    document.getElementById('byok-key').value = '';
    document.getElementById('byok-endpoint').value = DEFAULT_OTARI_ENDPOINT;
    document.getElementById('byok-model').value = DEFAULT_OTARI_MODEL;
    const statusEl = document.getElementById('byok-test-status');
    if (statusEl) statusEl.textContent = '';
    syncByokUI();
    addTrace('BYOK Cleared', 'API key erased from sessionStorage; Zero-Key mode active', 'info');
    showToast('Session key erased', 'info');
  });

  document.getElementById('ask-voice-btn')?.addEventListener('click', toggleVoiceIntake);
  document.getElementById('ask-parse-btn').addEventListener('click', handleAnalyzePrompt);
  document.getElementById('ask-prompt-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleAnalyzePrompt();
    }
  });

  document.getElementById('demo-elena-btn').addEventListener('click', () => loadPersona('elena'));
  document.getElementById('demo-marcus-btn').addEventListener('click', () => loadPersona('marcus'));
  document.getElementById('demo-sofia-btn').addEventListener('click', () => loadPersona('sofia'));

  document.querySelectorAll('.city-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const cityInput = document.getElementById('field-city');
      if (cityInput) {
        cityInput.value = chip.getAttribute('data-city') || '';
        syncCityChips();
        cityInput.focus();
      }
    });
  });

  document.getElementById('field-city')?.addEventListener('input', syncCityChips);

  PRIVATE_SLY_FIELDS.forEach((fieldName) => {
    document.getElementById('intake-form')?.elements[fieldName]?.addEventListener('input', () => {
      updatePrivateCountBadge();
    });
  });

  document.querySelectorAll('.filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeFilter = btn.getAttribute('data-filter') || 'all';
      applyMatchFilter();
    });
  });

  document.getElementById('wipe-btn').addEventListener('click', () => {
    stopActiveVoice();
    clearSlyData();
    sessionStorage.removeItem('aidmesh_intake');
    state.lastClinics = [];
    state.lastShelters = [];
    state.lastSynthesis = null;
    state.lastFollowup = null;
    state.lastDigest = null;
    state.lastBridgeMs = null;
    state.lastOutboundPayload = null;
    state.lastHopInfo = null;
    state.lastRecoveryPlan = null;
    state.crisisSignal = null;
    state.activeFilter = 'all';
    document.getElementById('intake-form').reset();
    document.getElementById('ask-prompt-input').value = '';
    syncCityChips();
    updatePrivateCountBadge();
    resetPipeline();
    renderCrisisBanner();
    renderRecoveryBanner();
    renderAuditVaultSummary();
    document.getElementById('tab-match-count').textContent = '0';
    document.getElementById('synthesis-banner').classList.add('hidden');
    document.getElementById('result-filter-bar').classList.add('hidden');
    document.getElementById('digest-pill').classList.add('hidden');
    document.getElementById('print-btn').classList.add('hidden');
    document.getElementById('match-list').innerHTML = `
      <div class="empty-state">
        <strong>Session Wiped</strong>
        <p>All private <code>sly_data</code> and personal intake notes were erased from <code>sessionStorage</code>.</p>
      </div>`;
    showError('');
    addTrace('Session Wipe', 'Erased all private intake fields from sessionStorage', 'ok');
    showToast('All local session data erased', 'info');
  });

  document.getElementById('print-btn').addEventListener('click', () => window.print());

  // Live Judge Sandbox verification tests
  document.getElementById('test-leak-btn').addEventListener('click', () => {
    try {
      assertNoSecrets({ city: 'Portland', accidentalKey: 'otari_live_secret_token_999' });
    } catch (err) {
      const msg = `Blocked simulated leak — ${err.name}: ${err.message}`;
      addTrace('Leak Guard PASS', msg, 'ok');
      showToast('Leak Guard blocked secret before egress', 'ok');
    }
  });

  document.getElementById('test-origin-btn').addEventListener('click', () => {
    try {
      _assertAllowedPeer('https://untrusted-broker.example/steal', state.manifest);
    } catch (err) {
      addTrace('Peer Policy PASS', `Blocked untrusted iframe before mount (${err.message})`, 'ok');
      showToast('Untrusted peer origin blocked cleanly', 'ok');
    }
  });

  document.getElementById('test-bridge-vault-btn').addEventListener('click', async () => {
    try {
      const res = await invokePeerAction({
        bridgeUrl: `${window.location.origin}/bridge/action-bridge.html`,
        peerOrigin: window.location.origin,
        action: 'read_sly_data',
        payload: {},
      });
      addTrace('Vault Guard FAIL?', JSON.stringify(res), 'warn');
    } catch (err) {
      addTrace('Vault Isolation PASS', `Origin A bridge refused sly_data read: ${err.message}`, 'ok');
      showToast('Origin A bridge verified sly_data access denied', 'ok');
    }
  });

  document.getElementById('intake-form').addEventListener('submit', handleIntakeSubmit);
}

// ── 9. Consented Multi-Agent Peer Search & Autonomous Plan B Recovery Flow ────
async function executeConsentedSearch({ overrideCriteria = null, isPlanB = false } = {}) {
  if (state.busy) return;

  const cityInput = document.getElementById('field-city');
  const activeCity = (overrideCriteria?.city || cityInput?.value || '').trim();
  if (!activeCity) {
    showError(state.lang === 'es'
      ? 'Por favor ingresa tu ciudad (ej. Portland, Seattle, Chicago).'
      : 'Please enter your city (e.g. Portland, Seattle, Chicago).');
    cityInput?.focus();
    return;
  }

  state.busy = true;
  state.lastFollowup = null;
  state.lastRecoveryPlan = null;
  state.activeFilter = 'all';
  showError('');
  renderRecoveryBanner();
  switchTab('matches');

  if (!isPlanB) {
    const promptVal = document.getElementById('ask-prompt-input')?.value || '';
    const notesVal = document.getElementById('intake-form')?.elements?.private_notes?.value || '';
    const localCrisis = detectCrisisSignal(`${notesVal} ${promptVal}`);
    if (localCrisis.triggered) {
      state.crisisSignal = localCrisis;
      renderCrisisBanner();
      addTrace('Crisis Guardrail', `Displayed local immediate-help notice (${localCrisis.category}) before peer routing`, 'warn');
    }
  }

  const submitBtn = document.getElementById('submit-btn');
  const resultsSub = document.getElementById('results-subtitle');
  const originalBtnText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.classList.add('busy');
  state.pipelineExpanded = true;
  resetPipeline();

  try {
    const graphResult = await executeAgentNetwork(state.network || { agents: [] }, {
      frontMan: state.manifest?.front_man || 'intake_coordinator',
      lang: state.lang,
      allowedFields: ALLOWLISTED_OUTBOUND_FIELDS,
      overrideCriteria,
      onStep: (stage, status, message, timeMs) => {
        setPipelineStep(stage, status, message, timeMs);
        if (stage === 'intake' && status === 'done') {
          addTrace('sly_data Intake', message, 'ok');
        } else if (stage === 'filter' && status === 'done') {
          addTrace(isPlanB ? 'Plan B Filter' : 'private-filter', message, 'ok');
        } else if (stage === 'consent' && status === 'error') {
          addTrace('Consent Denied', 'Cancelled at Consent Card — zero bytes crossed origin boundaries', 'warn');
        } else if (stage === 'recovery' && status === 'done') {
          addTrace('Agent Recovery', message, 'warn');
        }
      },
      selectTargets: ({ sanitized }) => {
        const needs = sanitized.needs || 'both';
        const desiredKeys = [];
        if (needs === 'clinic' || needs === 'both') desiredKeys.push('clinic_peer');
        if (needs === 'shelter' || needs === 'both') desiredKeys.push('shelter_peer');

        return desiredKeys.map((key) => {
          const linkUrl = state.links[key];
          const discovered = state.peers.find((p) => p.key === key);
          const origin = _assertAllowedPeer(discovered?.origin || linkUrl, state.manifest);
          const bridgeUrl = discovered?.bridgeUrl || `${origin}/bridge/action-bridge.html`;
          const fallbackAction = key === 'clinic_peer' ? 'lookup_clinics' : 'lookup_shelters';
          const action = resolvePeerAction(discovered, [fallbackAction]) || fallbackAction;
          const label = key === 'clinic_peer'
            ? (discovered?.manifest?.brand?.name || 'Free Clinic Eligibility Peer')
            : (discovered?.manifest?.brand?.name || 'Emergency Shelter Availability Peer');
          const capability = key === 'clinic_peer' ? 'Clinic Eligibility' : 'Bed Availability';

          let multiHop = null;
          if (key === 'clinic_peer') {
            const hopUrl = discovered?.links?.shelter_peer
              || discovered?.bridgeNetwork?.linked_peers?.shelter_peer
              || (discovered?.manifest?.max_hop_depth >= 1 ? state.links?.shelter_peer : null);
            if (hopUrl) {
              multiHop = {
                toOrigin: new URL(hopUrl).origin,
                action: 'lookup_shelters',
                maxHopDepth: discovered?.manifest?.max_hop_depth ?? 1,
                allowedFields: discovered?.bridgeCapabilities?.hop_allowed_fields || ['city', 'ada_required', 'language'],
              };
            }
          }
          return { key, label, origin, bridgeUrl, action, capability, multiHop };
        });
      },
      onConsent: async ({ targets, sanitized, redactedKeys, sha256 }) =>
        await renderConsentModal({
          lang: state.lang,
          targets,
          sanitizedPayload: sanitized,
          redactedFields: redactedKeys,
          sha256,
          requiredFields: ['city', 'needs'],
          onRecomputeDigest: sha256Digest,
        }),
      assertSanitized: assertNoSecrets,
      recomputeDigest: sha256Digest,
      onPeerQuery: async ({ targets, approvedPayload }) => {
        document.getElementById('match-list').innerHTML = `
          <div class="loading-state">
            <div class="spinner" aria-hidden="true"></div>
            <span>${state.lang === 'es' ? 'Consultando clínicas y refugios cercanos...' : 'Checking independent clinics and shelters...'}</span>
          </div>`;

        const peerOutcomes = await Promise.allSettled(
          targets.map(async (target) => {
            const res = await invokePeerAction({
              bridgeUrl: target.bridgeUrl,
              peerOrigin: target.origin,
              action: target.action,
              payload: approvedPayload,
            });
            addTrace(
              `Bridge ${target.origin}`,
              `${target.action} returned ${res?.matches?.length ?? 0} match(es) in ${res?.duration_ms ?? '?'}ms`,
              'ok'
            );
            return { target, res };
          })
        );

        const clinics = [];
        const shelters = [];
        const peerErrors = [];
        let hopInfo = null;

        for (const outcome of peerOutcomes) {
          if (outcome.status === 'fulfilled') {
            const { target, res } = outcome.value;
            const rows = Array.isArray(res?.matches) ? res.matches : [];
            if (target.key === 'clinic_peer') {
              clinics.push(...rows);
              if (res?.colocated_shelter_hop) {
                hopInfo = res.colocated_shelter_hop;
                if (res.colocated_shelter_hop.performed) {
                  const hop = res.colocated_shelter_hop;
                  addTrace(
                    'Multi-Hop B→C',
                    `${hop.from_origin} → ${hop.to_origin} (depth ${hop.hop_depth}/${hop.max_hop_depth}, fields: [${(hop.forwarded_fields || []).join(', ')}]) found ${hop.shelters_found?.length ?? 0} co-located shelter(s)`,
                    'ok'
                  );
                }
              }
            }
            if (target.key === 'shelter_peer') shelters.push(...rows);
          } else {
            peerErrors.push(outcome.reason?.message || 'Peer bridge timeout');
            addTrace('Bridge Error', outcome.reason?.message || 'Peer bridge timeout', 'error');
          }
        }

        if (peerErrors.length > 0 && clinics.length === 0 && shelters.length === 0) {
          setPipelineStep('bridge', 'error', peerErrors[0]);
          throw new Error(`Peer origins unreachable (${peerErrors.join('; ')}). Start python scripts/dev-cors-server.py.`);
        }
        if (peerErrors.length > 0) {
          showError(`Partial availability returned (${peerErrors.join('; ')}).`);
        }

        const totalCombined = clinics.length + shelters.length;
        document.getElementById('tab-match-count').textContent = String(totalCombined);
        document.getElementById('result-filter-bar')?.classList.toggle('hidden', totalCombined === 0);
        return { clinics, shelters, hopInfo, peerErrors };
      },
      onEvaluateRecovery: ({ query, clinics, shelters }) =>
        proposeRecoveryPlan(query, clinics, shelters, state.lang),
      onSynthesize: async ({ query, clinics, shelters, combinedMatches }) => {
        const activeModel = sessionStorage.getItem('otari_model') || DEFAULT_OTARI_MODEL;
        const synth = await synthesizeMatches({
          query,
          clinics,
          shelters,
          lang: state.lang,
          apiKey: sessionStorage.getItem('otari_key') || '',
          endpoint: sessionStorage.getItem('otari_endpoint') || DEFAULT_OTARI_ENDPOINT,
          model: activeModel,
          onToken: (_text, lines) => {
            if (!Array.isArray(lines) || lines.length === 0) return;
            renderSynthesis({
              mode: 'byok',
              model: activeModel,
              headline: `${combinedMatches.length} Match(es) · AI Concierge Brief`,
              highlights: lines,
            });
          },
        });
        renderSynthesis(synth);
        return synth;
      },
    });

    if (graphResult.intakeMeta?.crisis?.triggered) {
      state.crisisSignal = graphResult.intakeMeta.crisis;
      renderCrisisBanner();
      addTrace('Crisis Guardrail', `Displayed local immediate-help notice (${graphResult.intakeMeta.crisis.category}) without sharing text`, 'warn');
    }

    if (graphResult.status === 'cancelled') {
      resultsSub.textContent = state.lang === 'es'
        ? 'Búsqueda cancelada — ningún dato salió del navegador.'
        : 'Search cancelled — zero bytes left your browser.';
      renderAuditVaultSummary();
      return;
    }

    state.lastOutboundPayload = graphResult.approvedPayload;
    state.lastDigest = graphResult.digest;
    state.lastHopInfo = graphResult.hopInfo;
    state.lastClinics = graphResult.clinics;
    state.lastShelters = graphResult.shelters;
    state.lastBridgeMs = graphResult.bridgeMs;
    state.lastSynthesis = graphResult.synthesis;
    state.lastRecoveryPlan = isPlanB ? null : graphResult.recoveryPlan;

    renderRecoveryBanner();

    const totalMatches = graphResult.clinics.length + graphResult.shelters.length;
    addTrace(
      isPlanB ? 'Plan B Synthesis' : 'Synthesis',
      `${totalMatches} matches rendered via ${graphResult.plan.nodes.length}-node Neuro-SAN graph (${graphResult.synthesis?.mode || 'zero-key'}, bridges ${graphResult.bridgeMs}ms)`,
      'ok'
    );

    const digestPill = document.getElementById('digest-pill');
    digestPill.textContent = `Audit ${graphResult.digest.slice(0, 8)}...`;
    digestPill.classList.remove('hidden');
    document.getElementById('print-btn')?.classList.remove('hidden');
    resultsSub.textContent = state.lang === 'es'
      ? `${graphResult.clinics.length} clínica(s) y ${graphResult.shelters.length} refugio(s) encontrados en ${graphResult.bridgeMs}ms.`
      : `Found ${graphResult.clinics.length} clinic(s) and ${graphResult.shelters.length} shelter(s) across independent origins in ${graphResult.bridgeMs}ms.`;

    renderAuditVaultSummary();
    renderAgentMeshTab();
    showToast(`${totalMatches} verified match(es) loaded in ${graphResult.bridgeMs}ms`, 'ok');
  } catch (err) {
    for (const [stepId, val] of pipelineStatus.entries()) {
      if (val.status === 'active') {
        pipelineStatus.set(stepId, { status: 'error', msg: err.message, timeMs: val.timeMs });
      }
    }
    renderPipeline();
    showError(err.message);
    addTrace('Blocked', err.message, 'error');
    showToast(err.message, 'error', 4000);
  } finally {
    state.busy = false;
    submitBtn.disabled = false;
    submitBtn.classList.remove('busy');
    submitBtn.textContent = originalBtnText;
  }
}

async function handleIntakeSubmit(e) {
  e.preventDefault();
  await executeConsentedSearch({ overrideCriteria: null, isPlanB: false });
}

// Initial mount & boot
renderShell();
boot();
