// site.js – AidMesh Concierge coordinator entrypoint
// Human-centered bilingual UX orchestrating sly_data isolation, private-filter PII stripping,
// Consent Card verification, cross-origin iframe postMessage bridges, and Zero-Key / Otari BYOK synthesis.
// SPDX-License-Identifier: Apache-2.0

import {
  _assertAllowedPeer,
  clearSlyData,
  discoverPeers,
  getSlyData,
  initRuntime,
  invokeAction,
  loadAgentArtifacts,
  registerAction,
  setSlyData,
} from './runtime/engine.js';
import { invokePeerAction } from './runtime/action-transport.js';
import { escapeHTML, mountRoot, renderConsentModal, renderMatches } from './runtime/ui.js';
import { assertNoSecrets, filterWithAudit, sha256Digest } from './lib/private-filter.mjs';
import { synthesizeMatches } from './lib/synthesizer.mjs';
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
const QUICK_CITIES = ['Portland', 'Salem', 'Seattle', 'New York', 'Austin', 'Chicago'];

// ── 1. Initialize Runtime & Register Deterministic Actions ──────
initRuntime({ origin: window.location.origin });
const root = mountRoot('app');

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
      if (profile[k] === '' || profile[k] === undefined || Number.isNaN(profile[k])) {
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

// ── 2. Application State ────────────────────────────────────────
const state = {
  lang: 'en',
  manifest: null,
  network: null,
  links: {},
  peers: [],
  discoveryMs: null,
  trace: [],
  lastClinics: [],
  lastShelters: [],
  lastSynthesis: null,
  lastDigest: null,
  busy: false,
};

// ── 3. UI Rendering & Localization ──────────────────────────────
function captureDraftValues() {
  const form = document.getElementById('intake-form');
  if (!form) return null;
  return {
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
  updatePrivateCountBadge();
}

function renderShell() {
  const draft = captureDraftValues();
  const lang = state.lang;
  document.documentElement.lang = lang;

  root.innerHTML = `
    <header class="topbar">
      <div class="brand-group">
        <div class="brand-title-row">
          <span class="brand-mark" aria-hidden="true">🛡️</span>
          <div>
            <h1>${escapeHTML(t(lang, 'brandTitle'))}</h1>
            <p class="tagline">${escapeHTML(t(lang, 'tagline'))}</p>
          </div>
        </div>
      </div>

      <div class="header-badges">
        <span class="pill pill-privacy" id="privacy-badge">${escapeHTML(t(lang, 'privacyBadge'))}</span>
        <span class="pill pill-mode" id="mode-badge">${escapeHTML(t(lang, 'modeZeroKey'))}</span>
        <div class="lang-switch" role="group" aria-label="Language switcher">
          <button type="button" class="lang-btn ${lang === 'en' ? 'active' : ''}" data-lang="en">EN</button>
          <button type="button" class="lang-btn ${lang === 'es' ? 'active' : ''}" data-lang="es">ES</button>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="byok-toggle-btn" aria-expanded="false" aria-controls="byok-drawer">
          ${escapeHTML(t(lang, 'byokBtn'))}
        </button>
      </div>
    </header>

    <section class="discovery-strip" aria-label="${escapeHTML(t(lang, 'discoveryLabel'))}">
      <div class="discovery-header">
        <span class="section-eyebrow">
          ${escapeHTML(t(lang, 'discoveryLabel'))}
          <span id="discovery-latency" class="latency-badge"></span>
        </span>
        <button type="button" class="btn btn-link btn-sm" id="refresh-peers-btn">${escapeHTML(t(lang, 'refreshBtn'))}</button>
      </div>
      <div class="peer-grid" id="peer-status-grid">
        <div class="peer-chip muted">Checking origins...</div>
      </div>
    </section>

    <section class="byok-drawer hidden" id="byok-drawer" aria-label="Optional Bring Your Own Key configuration">
      <div class="drawer-head">
        <div>
          <h2>${escapeHTML(t(lang, 'byokHeading'))}</h2>
          <p>${escapeHTML(t(lang, 'byokHint'))}</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="byok-close-btn">${escapeHTML(t(lang, 'closeBtn'))}</button>
      </div>
      <div class="drawer-form">
        <label>
          LLM Router Endpoint
          <input id="byok-endpoint" type="url" placeholder="https://api.otari.ai/api/v1" />
        </label>
        <label>
          Model
          <input id="byok-model" type="text" placeholder="gpt-4o-mini" />
        </label>
        <label>
          API Key (sessionStorage only)
          <input id="byok-key" type="password" autocomplete="off" placeholder="otari_... or sk-..." />
        </label>
        <div class="drawer-actions">
          <button type="button" class="btn btn-primary btn-sm" id="byok-save-btn">${escapeHTML(t(lang, 'saveKeyBtn'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" id="byok-clear-btn">${escapeHTML(t(lang, 'clearKeyBtn'))}</button>
        </div>
      </div>
    </section>

    <main class="workspace-grid">
      <section class="panel intake-panel" aria-labelledby="intake-heading">
        <div class="demo-bar">
          <span class="demo-bar-label">${escapeHTML(t(lang, 'demoTitle'))}</span>
          <div class="demo-bar-actions">
            <button type="button" class="btn btn-chip" id="demo-elena-btn">${escapeHTML(t(lang, 'demoElena'))}</button>
            <button type="button" class="btn btn-chip" id="demo-marcus-btn">${escapeHTML(t(lang, 'demoMarcus'))}</button>
            <button type="button" class="btn btn-ghost btn-sm" id="wipe-btn">${escapeHTML(t(lang, 'wipeBtn'))}</button>
          </div>
        </div>

        <form id="intake-form">
          <div class="form-step">
            <div class="step-label" id="intake-heading">${escapeHTML(t(lang, 'step1Title'))}</div>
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
            <div class="step-label">${escapeHTML(t(lang, 'step2Title'))}</div>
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

            <div class="checkbox-row">
              <label class="check-label">
                <input type="checkbox" name="uninsured" checked />
                ${escapeHTML(t(lang, 'uninsuredLabel'))}
              </label>
              <label class="check-label">
                <input type="checkbox" name="family_household" />
                ${escapeHTML(t(lang, 'familyLabel'))}
              </label>
              <label class="check-label">
                <input type="checkbox" name="ada_required" />
                ${escapeHTML(t(lang, 'adaLabel'))}
              </label>
            </div>
          </div>

          <details class="private-details" id="private-details-box">
            <summary>
              <span>${escapeHTML(t(lang, 'step3Summary'))}</span>
              <span class="pill pill-locked hidden" id="local-count-pill"></span>
            </summary>
            <p class="private-hint">${escapeHTML(t(lang, 'step3Hint'))}</p>
            <div class="form-row-2">
              <label for="field-name">
                ${escapeHTML(t(lang, 'nameLabel'))}
                <input id="field-name" name="name" placeholder="Elena Morales" />
              </label>
              <label for="field-phone">
                ${escapeHTML(t(lang, 'phoneLabel'))}
                <input id="field-phone" name="phone" placeholder="503-555-0192" />
              </label>
            </div>
            <div class="form-row-2">
              <label for="field-email">
                ${escapeHTML(t(lang, 'emailLabel'))}
                <input id="field-email" name="email" placeholder="elena@example.org" />
              </label>
              <label for="field-ssn">
                ${escapeHTML(t(lang, 'ssnLabel'))}
                <input id="field-ssn" name="ssn_or_id" placeholder="123-45-6789" />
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

      <div class="right-column">
        <section class="panel results-panel" aria-labelledby="results-heading" aria-live="polite">
          <div class="panel-head">
            <div>
              <h2 id="results-heading">${escapeHTML(t(lang, 'resultsHeading'))}</h2>
              <p class="panel-subtitle" id="results-subtitle">${escapeHTML(t(lang, 'resultsSubtitleDefault'))}</p>
            </div>
            <div class="results-tools">
              <span class="pill pill-muted hidden" id="digest-pill"></span>
              <button type="button" class="btn btn-ghost btn-sm hidden" id="print-btn">${escapeHTML(t(lang, 'printBtn'))}</button>
            </div>
          </div>

          <div id="synthesis-banner" class="synthesis-card hidden"></div>
          <div id="match-list" class="match-list">
            <div class="empty-state">
              <strong>${escapeHTML(t(lang, 'emptyTitle'))}</strong>
              <p>${escapeHTML(t(lang, 'emptyBody'))}</p>
            </div>
          </div>
        </section>

        <section class="panel trace-panel" aria-labelledby="trace-heading">
          <div class="panel-head">
            <div>
              <h2 id="trace-heading">${escapeHTML(t(lang, 'traceHeading'))}</h2>
              <p class="panel-subtitle">${escapeHTML(t(lang, 'traceSubtitle'))}</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="clear-trace-btn">${escapeHTML(t(lang, 'clearLog'))}</button>
          </div>

          <div class="guardrail-bar">
            <span class="guardrail-label">${escapeHTML(t(lang, 'guardrailTitle'))}</span>
            <button type="button" class="btn btn-ghost btn-sm" id="test-leak-btn">${escapeHTML(t(lang, 'testLeakBtn'))}</button>
            <button type="button" class="btn btn-ghost btn-sm" id="test-origin-btn">${escapeHTML(t(lang, 'testOriginBtn'))}</button>
          </div>

          <ol id="trace-list" class="trace-list"></ol>
        </section>
      </div>
    </main>

    <footer class="footer-bar">
      <span>AidMesh · Cognizant Open Agentic Web Challenge · Apache-2.0 Runtime &amp; Privacy Filter</span>
      <span>100% browser-executed · <code>sly_data</code> strict isolation</span>
    </footer>
  `;

  bindEvents();
  restoreDraftValues(draft);
  syncByokUI();
  renderPeerDiscovery();
  renderTraceList();

  if (state.lastClinics.length > 0 || state.lastShelters.length > 0) {
    renderMatches([...state.lastClinics, ...state.lastShelters], { containerId: 'match-list', lang: state.lang });
    renderSynthesis(state.lastSynthesis);
    if (state.lastDigest) {
      const digestPill = document.getElementById('digest-pill');
      digestPill.textContent = `Audit ${state.lastDigest.slice(0, 8)}...`;
      digestPill.classList.remove('hidden');
      document.getElementById('print-btn')?.classList.remove('hidden');
    }
  }
}

// ── 4. View Sync Helpers ────────────────────────────────────────
function updatePrivateCountBadge() {
  const form = document.getElementById('intake-form');
  const pill = document.getElementById('local-count-pill');
  if (!form || !pill) return;
  const filledCount = PRIVATE_SLY_FIELDS.filter((name) => {
    const el = form.elements[name];
    return el && String(el.value || '').trim().length > 0;
  }).length;
  if (filledCount > 0) {
    pill.textContent = `🔒 ${filledCount} saved locally`;
    pill.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
  }
}

function addTrace(step, message, tone = 'info') {
  const timestamp = new Date().toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  state.trace.push({ timestamp, step, message, tone });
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
  const model = sessionStorage.getItem('otari_model') || 'gpt-4o-mini';

  const modeBadge = document.getElementById('mode-badge');
  if (modeBadge) {
    if (key.trim()) {
      modeBadge.textContent = t(state.lang, 'modeByok');
      modeBadge.className = 'pill pill-byok';
    } else {
      modeBadge.textContent = t(state.lang, 'modeZeroKey');
      modeBadge.className = 'pill pill-mode';
    }
  }

  const epInput = document.getElementById('byok-endpoint');
  const modelInput = document.getElementById('byok-model');
  const keyInput = document.getElementById('byok-key');
  if (epInput && !epInput.value) epInput.value = endpoint;
  if (modelInput && !modelInput.value) modelInput.value = model;
  if (keyInput && key && !keyInput.value) keyInput.value = '•••••••• (stored in sessionStorage)';
}

function renderPeerDiscovery() {
  const grid = document.getElementById('peer-status-grid');
  const lat = document.getElementById('discovery-latency');
  if (!grid) return;

  if (lat && state.discoveryMs !== null) {
    lat.textContent = `· ${state.discoveryMs}ms`;
  }

  const selfChip = `
    <div class="peer-chip peer-online">
      <div class="peer-chip-top">
        <span class="dot dot-on"></span>
        <strong>Origin A · Concierge</strong>
      </div>
      <span class="peer-chip-url">${escapeHTML(window.location.origin)}</span>
    </div>`;

  const peerChips = state.peers
    .map((p) => {
      const online = p.online;
      const title = p.manifest?.brand?.name || (p.key === 'clinic_peer' ? 'Clinic Peer' : 'Shelter Peer');
      return `
        <div class="peer-chip ${online ? 'peer-online' : 'peer-offline'}">
          <div class="peer-chip-top">
            <span class="dot ${online ? 'dot-on' : 'dot-off'}"></span>
            <strong>${escapeHTML(title)}</strong>
          </div>
          <span class="peer-chip-url">${escapeHTML(p.origin || p.linkUrl)}</span>
        </div>`;
    })
    .join('');

  grid.innerHTML = selfChip + peerChips;
}

function renderSynthesis(synth) {
  const box = document.getElementById('synthesis-banner');
  if (!box) return;
  if (!synth) {
    box.classList.add('hidden');
    return;
  }
  const modeTag = synth.mode === 'byok'
    ? `<span class="pill pill-byok">Otari BYOK (${escapeHTML(synth.model)})</span>`
    : `<span class="pill pill-mode">Zero-Key Guidance</span>`;
  const warnHtml = synth.warning ? `<p class="synth-warn">${escapeHTML(synth.warning)}</p>` : '';
  const itemsHtml = (synth.highlights || []).map((line) => `<li>${escapeHTML(line)}</li>`).join('');

  box.innerHTML = `
    <div class="synth-head">
      <strong>${escapeHTML(synth.headline)}</strong>
      ${modeTag}
    </div>
    ${warnHtml}
    <ul class="synth-list">${itemsHtml}</ul>
  `;
  box.classList.remove('hidden');
}

// ── 5. Personas ─────────────────────────────────────────────────
function loadPersona(persona) {
  const form = document.getElementById('intake-form');
  if (!form) return;

  if (persona === 'elena') {
    form.querySelector('input[name="needs"][value="both"]').checked = true;
    form.elements.city.value = 'Portland';
    form.elements.age.value = '34';
    form.elements.language.value = 'Spanish';
    form.elements.uninsured.checked = true;
    form.elements.family_household.checked = true;
    form.elements.ada_required.checked = false;
    form.elements.name.value = 'Elena Morales';
    form.elements.phone.value = '503-555-0192';
    form.elements.email.value = 'elena.morales@example.org';
    form.elements.ssn_or_id.value = '123-45-6789';
    form.elements.private_notes.value = 'Seeking walk-in clinic + safe family beds tonight';
    addTrace('Demo Profile', 'Loaded Elena (Portland family scenario with 5 local PII fields)', 'info');
  } else {
    form.querySelector('input[name="needs"][value="clinic"]').checked = true;
    form.elements.city.value = 'Seattle';
    form.elements.age.value = '61';
    form.elements.language.value = 'English';
    form.elements.uninsured.checked = true;
    form.elements.family_household.checked = false;
    form.elements.ada_required.checked = true;
    form.elements.name.value = 'Marcus Chen';
    form.elements.phone.value = '206-555-0148';
    form.elements.email.value = 'marcus.c@example.org';
    form.elements.ssn_or_id.value = '';
    form.elements.private_notes.value = 'Uses mobility aid; needs ADA-accessible clinic intake';
    addTrace('Demo Profile', 'Loaded Marcus (Seattle ADA clinic scenario with local PII)', 'info');
  }
  updatePrivateCountBadge();
  showError('');
}

// ── 6. Boot Manifests & Parallel Peer Discovery ─────────────────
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

    state.peers = await discoverPeers(state.manifest, state.links);
    state.discoveryMs = Math.round(performance.now() - t0);
    renderPeerDiscovery();

    const onlineCount = state.peers.filter((p) => p.online).length;
    addTrace(
      'Discovery',
      `Verified ${onlineCount}/${state.peers.length} CORS peer origins in ${state.discoveryMs}ms (strict sly_data isolation)`,
      onlineCount > 0 ? 'ok' : 'warn'
    );
  } catch (err) {
    addTrace('Boot Error', err.message, 'error');
    showError(`Runtime initialization error: ${err.message}`);
  }
}

// ── 7. Bind Events ──────────────────────────────────────────────
function bindEvents() {
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-lang');
      if (next && next !== state.lang) {
        state.lang = next;
        renderShell();
      }
    });
  });

  document.getElementById('refresh-peers-btn').addEventListener('click', () => boot());
  document.getElementById('clear-trace-btn').addEventListener('click', () => {
    state.trace = [];
    renderTraceList();
  });

  document.getElementById('byok-toggle-btn').addEventListener('click', () => {
    const drawer = document.getElementById('byok-drawer');
    const btn = document.getElementById('byok-toggle-btn');
    const willOpen = drawer.classList.contains('hidden');
    drawer.classList.toggle('hidden');
    btn.setAttribute('aria-expanded', String(willOpen));
  });

  document.getElementById('byok-close-btn').addEventListener('click', () => {
    document.getElementById('byok-drawer').classList.add('hidden');
    document.getElementById('byok-toggle-btn').setAttribute('aria-expanded', 'false');
  });

  document.getElementById('byok-save-btn').addEventListener('click', () => {
    const ep = document.getElementById('byok-endpoint').value.trim() || DEFAULT_OTARI_ENDPOINT;
    const model = document.getElementById('byok-model').value.trim() || 'gpt-4o-mini';
    const rawKey = document.getElementById('byok-key').value.trim();

    sessionStorage.setItem('otari_endpoint', ep);
    sessionStorage.setItem('otari_model', model);
    if (rawKey && !rawKey.startsWith('••••••••')) {
      sessionStorage.setItem('otari_key', rawKey);
      addTrace('BYOK Saved', `Session key set for ${ep} (never sent to peer bridges)`, 'ok');
    }
    syncByokUI();
    document.getElementById('byok-drawer').classList.add('hidden');
    document.getElementById('byok-toggle-btn').setAttribute('aria-expanded', 'false');
  });

  document.getElementById('byok-clear-btn').addEventListener('click', () => {
    sessionStorage.removeItem('otari_key');
    sessionStorage.removeItem('otari_endpoint');
    sessionStorage.removeItem('otari_model');
    document.getElementById('byok-key').value = '';
    syncByokUI();
    addTrace('BYOK Cleared', 'API key removed from sessionStorage; Zero-Key mode active', 'info');
  });

  document.getElementById('demo-elena-btn').addEventListener('click', () => loadPersona('elena'));
  document.getElementById('demo-marcus-btn').addEventListener('click', () => loadPersona('marcus'));

  document.querySelectorAll('.city-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const cityInput = document.getElementById('field-city');
      if (cityInput) {
        cityInput.value = chip.getAttribute('data-city') || '';
        cityInput.focus();
      }
    });
  });

  PRIVATE_SLY_FIELDS.forEach((fieldName) => {
    const el = document.getElementById('intake-form')?.elements[fieldName];
    el?.addEventListener('input', updatePrivateCountBadge);
  });

  document.getElementById('wipe-btn').addEventListener('click', () => {
    clearSlyData();
    sessionStorage.removeItem('aidmesh_intake');
    state.lastClinics = [];
    state.lastShelters = [];
    state.lastSynthesis = null;
    state.lastDigest = null;
    document.getElementById('intake-form').reset();
    updatePrivateCountBadge();
    document.getElementById('synthesis-banner').classList.add('hidden');
    document.getElementById('digest-pill').classList.add('hidden');
    document.getElementById('print-btn').classList.add('hidden');
    document.getElementById('match-list').innerHTML = `
      <div class="empty-state">
        <strong>Session Wiped</strong>
        <p>All private <code>sly_data</code> and personal intake notes were erased from <code>sessionStorage</code>.</p>
      </div>`;
    showError('');
    addTrace('Session Wipe', 'Erased all private intake fields from sessionStorage', 'ok');
  });

  document.getElementById('print-btn').addEventListener('click', () => window.print());

  // Live Judge Sandbox verification tests
  document.getElementById('test-leak-btn').addEventListener('click', () => {
    try {
      assertNoSecrets({ city: 'Portland', accidentalKey: 'otari_live_secret_token_999' });
    } catch (err) {
      addTrace('Leak Guard PASS', `Blocked simulated leak (${err.name}: ${err.message})`, 'ok');
    }
  });

  document.getElementById('test-origin-btn').addEventListener('click', () => {
    try {
      _assertAllowedPeer('https://untrusted-broker.example/steal', state.manifest);
    } catch (err) {
      addTrace('Peer Policy PASS', `Blocked untrusted iframe before mount (${err.message})`, 'ok');
    }
  });

  document.getElementById('intake-form').addEventListener('submit', handleIntakeSubmit);
}

// ── 8. Consented Cross-Origin Search Flow ───────────────────────
async function handleIntakeSubmit(e) {
  e.preventDefault();
  if (state.busy) return;
  state.busy = true;
  showError('');

  const submitBtn = document.getElementById('submit-btn');
  const resultsSub = document.getElementById('results-subtitle');
  const originalBtnText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = state.lang === 'es' ? 'Filtrando datos privados...' : 'Filtering private fields...';

  try {
    // 1. Read intake into isolated sly_data (sessionStorage)
    const intakeMeta = await invokeAction('website_read_intake');
    addTrace(
      'sly_data Intake',
      `Stored ${intakeMeta.fieldCount} field(s) locally (${intakeMeta.privateFieldCount} marked private)`,
      'ok'
    );

    // 2. Filter outbound fields + verify assertNoSecrets + compute canonical SHA-256
    const { sanitized, redactedKeys, sha256 } = await invokeAction('website_filter_fields', {
      allowedFields: ALLOWLISTED_OUTBOUND_FIELDS,
    });
    addTrace(
      'private-filter',
      `Stripped [${redactedKeys.join(', ') || 'none'}]; verified zero secrets; SHA-256 ${sha256.slice(0, 10)}...`,
      'ok'
    );

    // 3. Validate allowlisted peers before showing Consent Card
    const needs = sanitized.needs || 'both';
    const desiredKeys = [];
    if (needs === 'clinic' || needs === 'both') desiredKeys.push('clinic_peer');
    if (needs === 'shelter' || needs === 'both') desiredKeys.push('shelter_peer');

    const targets = desiredKeys.map((key) => {
      const linkUrl = state.links[key];
      const discovered = state.peers.find((p) => p.key === key);
      const origin = _assertAllowedPeer(discovered?.origin || linkUrl, state.manifest);
      const bridgeUrl = discovered?.bridgeUrl || `${origin}/bridge/action-bridge.html`;
      const action = key === 'clinic_peer' ? 'lookup_clinics' : 'lookup_shelters';
      const label = key === 'clinic_peer'
        ? (discovered?.manifest?.brand?.name || 'Free Clinic Eligibility Peer')
        : (discovered?.manifest?.brand?.name || 'Emergency Shelter Availability Peer');
      const capability = key === 'clinic_peer' ? 'Clinic Eligibility' : 'Bed Availability';
      return { key, label, origin, bridgeUrl, action, capability };
    });

    // 4. Show approachable Consent Card Modal
    submitBtn.textContent = state.lang === 'es' ? 'Esperando confirmación...' : 'Waiting for your confirmation...';
    const consent = await renderConsentModal({
      lang: state.lang,
      targets,
      sanitizedPayload: sanitized,
      redactedFields: redactedKeys,
      sha256,
      requiredFields: ['city', 'needs'],
      onRecomputeDigest: sha256Digest,
    });

    if (!consent.approved) {
      addTrace('Consent Denied', 'Cancelled at Consent Card — zero bytes crossed origin boundaries', 'warn');
      resultsSub.textContent = state.lang === 'es'
        ? 'Búsqueda cancelada — ningún dato salió del navegador.'
        : 'Search cancelled — zero bytes left your browser.';
      return;
    }

    assertNoSecrets(consent.approvedPayload);
    const activeDigest = consent.sha256 || (await sha256Digest(consent.approvedPayload));

    // 5. Query consented peer bridges concurrently & time roundtrip
    submitBtn.textContent = state.lang === 'es' ? 'Consultando proveedores...' : 'Checking clinics & shelters...';
    document.getElementById('match-list').innerHTML = `
      <div class="loading-state">
        <div class="spinner" aria-hidden="true"></div>
        <span>${state.lang === 'es' ? 'Consultando puentes peer seguros...' : 'Querying consented peer bridges...'}</span>
      </div>`;

    const tBridge = performance.now();
    const peerOutcomes = await Promise.allSettled(
      targets.map(async (target) => {
        const res = await invokePeerAction({
          bridgeUrl: target.bridgeUrl,
          peerOrigin: target.origin,
          action: target.action,
          payload: consent.approvedPayload,
        });
        addTrace(
          `Bridge ${target.origin}`,
          `${target.action} returned ${res?.matches?.length ?? 0} match(es) in ${res?.duration_ms ?? '?'}ms`,
          'ok'
        );
        return { target, res };
      })
    );
    const totalBridgeMs = Math.round(performance.now() - tBridge);

    const clinics = [];
    const shelters = [];
    const peerErrors = [];

    for (const outcome of peerOutcomes) {
      if (outcome.status === 'fulfilled') {
        const { target, res } = outcome.value;
        const rows = Array.isArray(res?.matches) ? res.matches : [];
        if (target.key === 'clinic_peer') clinics.push(...rows);
        if (target.key === 'shelter_peer') shelters.push(...rows);
      } else {
        peerErrors.push(outcome.reason?.message || 'Peer bridge timeout');
        addTrace('Bridge Error', outcome.reason?.message || 'Peer bridge timeout', 'error');
      }
    }

    if (peerErrors.length > 0 && clinics.length === 0 && shelters.length === 0) {
      throw new Error(`Peer origins unreachable (${peerErrors.join('; ')}). Start python scripts/dev-cors-server.py.`);
    }
    if (peerErrors.length > 0) {
      showError(`Partial availability returned (${peerErrors.join('; ')}).`);
    }

    const combinedMatches = [...clinics, ...shelters];
    state.lastClinics = clinics;
    state.lastShelters = shelters;
    state.lastDigest = activeDigest;

    await invokeAction('website_render_matches', { matches: combinedMatches, lang: state.lang });

    // 6. Synthesize guidance in Zero-Key or BYOK mode (zero PII sent to LLM)
    const synth = await synthesizeMatches({
      query: consent.approvedPayload,
      clinics,
      shelters,
      lang: state.lang,
      apiKey: sessionStorage.getItem('otari_key') || '',
      endpoint: sessionStorage.getItem('otari_endpoint') || DEFAULT_OTARI_ENDPOINT,
      model: sessionStorage.getItem('otari_model') || 'gpt-4o-mini',
    });
    state.lastSynthesis = synth;
    renderSynthesis(synth);

    addTrace(
      'Synthesis',
      `${combinedMatches.length} matches rendered (${synth.mode}, total bridge roundtrip ${totalBridgeMs}ms)`,
      'ok'
    );

    const digestPill = document.getElementById('digest-pill');
    digestPill.textContent = `Audit ${activeDigest.slice(0, 8)}...`;
    digestPill.classList.remove('hidden');
    document.getElementById('print-btn')?.classList.remove('hidden');
    resultsSub.textContent =
      state.lang === 'es'
        ? `${clinics.length} clínica(s) y ${shelters.length} refugio(s) encontrados en ${totalBridgeMs}ms.`
        : `Found ${clinics.length} clinic(s) and ${shelters.length} shelter(s) across independent origins in ${totalBridgeMs}ms.`;
  } catch (err) {
    showError(err.message);
    addTrace('Blocked', err.message, 'error');
  } finally {
    state.busy = false;
    submitBtn.disabled = false;
    submitBtn.textContent = originalBtnText;
  }
}

// Initial mount & boot
renderShell();
boot();
