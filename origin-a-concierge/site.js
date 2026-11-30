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

// ── 4. Shell Rendering ───────────────────────────────────────────────────────
function renderShell() {
  const draft = captureDraftValues();
  const lang = state.lang;
  document.documentElement.lang = lang;

  root.innerHTML = `
    <header class="topbar">
      <div class="brand-title-row">
        <div class="brand-emblem" aria-hidden="true">🛡️</div>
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
        <span class="pill pill-privacy" id="privacy-badge">🔒 ${escapeHTML(t(lang, 'privacyBadge'))}</span>
        <span class="pill pill-mode" id="mode-badge">⚡ ${escapeHTML(t(lang, 'modeZeroKey'))}</span>
        <div class="lang-switch" role="group" aria-label="Language switcher">
          <button type="button" class="lang-btn ${lang === 'en' ? 'active' : ''}" data-lang="en">EN</button>
          <button type="button" class="lang-btn ${lang === 'es' ? 'active' : ''}" data-lang="es">ES</button>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="byok-toggle-btn" aria-expanded="${state.byokDrawerOpen}" aria-controls="byok-drawer">
          ${escapeHTML(t(lang, 'byokBtn'))}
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

    <main class="workspace-grid">
      <section class="panel intake-panel" aria-labelledby="intake-heading">
        <div class="ask-card">
          <div class="ask-eyebrow">
            <span>✨ ${escapeHTML(t(lang, 'askEyebrow'))}</span>
            <span class="pill pill-clinic">website_parse_intent</span>
          </div>
          <div class="ask-input-wrap">
            <textarea id="ask-prompt-input" class="ask-textarea" rows="2" placeholder="${escapeHTML(t(lang, 'askPlaceholder'))}"></textarea>
            <div class="ask-actions">
              <span class="ask-hint">${escapeHTML(t(lang, 'askHint'))}</span>
              <button type="button" class="btn btn-primary btn-sm" id="ask-parse-btn">${escapeHTML(t(lang, 'askBtn'))}</button>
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
                  <span class="need-icon" aria-hidden="true">🏥 🏠</span>
                  <span class="need-title">${escapeHTML(t(lang, 'needBoth'))}</span>
                </span>
              </label>
              <label class="need-option">
                <input type="radio" name="needs" value="clinic" />
                <span class="need-card">
                  <span class="need-icon" aria-hidden="true">🩺</span>
                  <span class="need-title">${escapeHTML(t(lang, 'needClinic'))}</span>
                </span>
              </label>
              <label class="need-option">
                <input type="radio" name="needs" value="shelter" />
                <span class="need-card">
                  <span class="need-icon" aria-hidden="true">🛏️</span>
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
              <span>🔒 ${escapeHTML(t(lang, 'step3Summary'))}</span>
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
              <button type="button" class="btn btn-ghost btn-sm hidden" id="print-btn">${escapeHTML(t(lang, 'printBtn'))}</button>
            </div>
          </div>

          <div id="agent-pipeline" class="agent-pipeline hidden"></div>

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
      <span>100% browser-executed &middot; <a href="/agent-manifest.json" target="_blank">agent-manifest.json</a> &middot; <a href="/.well-known/agent-manifest.json" target="_blank">.well-known</a> &middot; <a href="/aidmesh_concierge.network.json" target="_blank">network.json</a></span>
    </footer>
  `;

  bindEvents();
  restoreDraftValues(draft);
  syncByokUI();
  renderPeerDiscovery();
  renderPipeline();
  renderAgentMeshTab();
  renderAuditVaultSummary();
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

