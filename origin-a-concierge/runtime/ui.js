// ui.js – Accessible UI helpers, Consent Card modal, and safe match rendering
// SPDX-License-Identifier: Apache-2.0

import { t } from '../lib/i18n.mjs';

export function escapeHTML(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function mountRoot(containerId = 'app') {
  const container = document.getElementById(containerId);
  if (!container) throw new Error(`Container #${containerId} not found`);
  container.innerHTML = '<div id="aidmesh-root"></div>';
  return container.querySelector('#aidmesh-root');
}

function formatReadableTags(payload) {
  const labels = {
    city: 'City',
    age: 'Age',
    needs: 'Need',
    language: 'Language',
    uninsured: 'Uninsured / Sliding Scale',
    family_household: 'Family Shelter',
    ada_required: 'ADA Accessible',
  };
  return Object.entries(payload)
    .filter(([, v]) => v !== false && v !== '' && v !== undefined)
    .map(([k, v]) => {
      const label = labels[k] || k;
      const display = v === true ? 'Yes' : String(v);
      return `<span class="pill pill-info">${escapeHTML(label)}: ${escapeHTML(display)}</span>`;
    })
    .join(' ');
}

/**
 * Renders an approachable, accessible User Consent Card modal and resolves with the user's decision.
 */
export function renderConsentModal({
  lang = 'en',
  targets = [],
  sanitizedPayload = {},
  redactedFields = [],
  sha256 = '',
  requiredFields = ['city', 'needs'],
  onRecomputeDigest = null,
}) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    let workingPayload = { ...sanitizedPayload };
    let workingDigest = sha256;

    const backdrop = document.createElement('div');
    backdrop.className = 'consent-backdrop';

    const selectableFields = Object.keys(sanitizedPayload).filter(
      (k) => !requiredFields.includes(k)
    );

    const targetsHtml = targets
      .map(
        (peer) => `
          <div class="consent-peer-row">
            <div>
              <strong>${escapeHTML(peer.label)}</strong>
              <div class="consent-peer-url">${escapeHTML(peer.origin)} &rarr; <code>${escapeHTML(peer.action)}</code></div>
            </div>
            <span class="pill pill-info">${escapeHTML(peer.capability || 'Bridge')}</span>
          </div>`
      )
      .join('');

    const fieldToggleHtml = selectableFields.length > 0
      ? `<div class="consent-toggles">
          <div class="consent-section-label">${escapeHTML(t(lang, 'consentOptionalLabel'))}</div>
          <div class="toggle-chips">
            ${selectableFields
              .map(
                (field) => `
                  <label class="toggle-chip">
                    <input type="checkbox" data-consent-field="${escapeHTML(field)}" checked />
                    <span>${escapeHTML(field)}: <strong>${escapeHTML(String(sanitizedPayload[field]))}</strong></span>
                  </label>`
              )
              .join('')}
          </div>
        </div>`
      : '';

    const redactedHtml = redactedFields.length > 0
      ? redactedFields
          .map((f) => `<span class="pill pill-locked">🔒 ${escapeHTML(f)}</span>`)
          .join(' ')
      : '<span class="muted">—</span>';

    backdrop.innerHTML = `
      <div class="consent-dialog" role="dialog" aria-modal="true" aria-labelledby="consent-modal-title">
        <div class="consent-header">
          <span class="pill pill-privacy">${escapeHTML(t(lang, 'consentEyebrow'))}</span>
          <h2 id="consent-modal-title">${escapeHTML(t(lang, 'consentTitle'))}</h2>
          <p class="consent-subtitle">${escapeHTML(t(lang, 'consentSubtitle'))}</p>
        </div>

        <div class="consent-body">
          <div class="consent-section">
            <div class="consent-section-label">${escapeHTML(t(lang, 'consentPeersLabel'))}</div>
            <div class="consent-peer-list">${targetsHtml}</div>
          </div>

          ${fieldToggleHtml}

          <div class="consent-columns">
            <div class="consent-section consent-card-box">
              <div class="consent-section-label">${escapeHTML(t(lang, 'consentSharedLabel'))}</div>
              <div class="shared-tag-list" id="consent-readable-tags">${formatReadableTags(workingPayload)}</div>
            </div>
            <div class="consent-section consent-card-box consent-card-locked">
              <div class="consent-section-label">${escapeHTML(t(lang, 'consentLockedLabel'))}</div>
              <div class="redacted-list">${redactedHtml}</div>
            </div>
          </div>

          <details class="consent-audit-details">
            <summary>${escapeHTML(t(lang, 'consentRawSummary'))}</summary>
            <div class="audit-grid">
              <div>
                <div class="consent-section-label">JSON Payload</div>
                <pre class="consent-json" id="consent-payload-preview">${escapeHTML(JSON.stringify(workingPayload, null, 2))}</pre>
              </div>
              <div>
                <div class="consent-section-label">SHA-256 Digest</div>
                <code class="digest-box" id="consent-digest-preview">${escapeHTML(workingDigest)}</code>
              </div>
            </div>
          </details>
        </div>

        <div class="consent-footer">
          <button type="button" class="btn btn-secondary" id="consent-deny-btn">${escapeHTML(t(lang, 'consentDenyBtn'))}</button>
          <button type="button" class="btn btn-primary" id="consent-approve-btn">${escapeHTML(t(lang, 'consentApproveBtn'))}</button>
        </div>
      </div>
    `;

    function cleanup(result) {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      }
      resolve(result);
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') {
        cleanup({ approved: false, approvedPayload: null, sha256: null });
      }
    }

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        cleanup({ approved: false, approvedPayload: null, sha256: null });
      }
    });

    backdrop.querySelectorAll('input[data-consent-field]').forEach((checkbox) => {
      checkbox.addEventListener('change', async () => {
        const nextPayload = {};
        for (const req of requiredFields) {
          if (Object.prototype.hasOwnProperty.call(sanitizedPayload, req)) {
            nextPayload[req] = sanitizedPayload[req];
          }
        }
        backdrop.querySelectorAll('input[data-consent-field]').forEach((cb) => {
          const fieldName = cb.getAttribute('data-consent-field');
          if (cb.checked && Object.prototype.hasOwnProperty.call(sanitizedPayload, fieldName)) {
            nextPayload[fieldName] = sanitizedPayload[fieldName];
          }
        });
        workingPayload = nextPayload;
        const readableEl = backdrop.querySelector('#consent-readable-tags');
        const previewEl = backdrop.querySelector('#consent-payload-preview');
        const digestEl = backdrop.querySelector('#consent-digest-preview');
        if (readableEl) readableEl.innerHTML = formatReadableTags(workingPayload);
        if (previewEl) previewEl.textContent = JSON.stringify(workingPayload, null, 2);
        if (typeof onRecomputeDigest === 'function') {
          workingDigest = await onRecomputeDigest(workingPayload);
          if (digestEl) digestEl.textContent = workingDigest;
        }
      });
    });

    backdrop.querySelector('#consent-deny-btn').addEventListener('click', () => {
      cleanup({ approved: false, approvedPayload: null, sha256: null });
    });

    backdrop.querySelector('#consent-approve-btn').addEventListener('click', () => {
      cleanup({
        approved: true,
        approvedPayload: workingPayload,
        sha256: workingDigest,
      });
    });

    document.addEventListener('keydown', onKeyDown);
    document.body.appendChild(backdrop);
    backdrop.querySelector('#consent-approve-btn').focus();
  });
}

/**
 * Safely renders matched clinic and shelter cards into #match-list with transit,
 * spoken languages, ADA accessibility, open-bed ratios, and callable phone links.
 */
export function renderMatches(matches = [], { containerId = 'match-list', lang = 'en' } = {}) {
  const target = document.getElementById(containerId);
  if (!target) return 0;

  if (!Array.isArray(matches) || matches.length === 0) {
    target.innerHTML = `
      <div class="empty-state">
        <strong>${lang === 'es' ? 'No se encontraron servicios coincidentes' : 'No matching services found'}</strong>
        <p>${lang === 'es'
          ? 'Prueba otra ciudad (Portland, Salem, Seattle, New York, Austin, Chicago) o ajusta los filtros.'
          : 'Try another city (Portland, Salem, Seattle, New York, Austin, Chicago) or broaden your filters.'}</p>
      </div>`;
    return 0;
  }

  target.innerHTML = matches
    .map((m) => {
      const kind = m.kind === 'shelter' || m.beds_available !== undefined ? 'shelter' : 'clinic';
      const kindLabel = kind === 'shelter'
        ? (lang === 'es' ? 'Refugio de Emergencia' : 'Emergency Shelter')
        : (lang === 'es' ? 'Clínica Gratuita' : 'Free Clinic');
      const eligibilityClass = m.eligible === false ? 'pill-warn' : 'pill-ok';
      const eligibilityLabel = m.eligibility_note || (m.eligible === false ? 'Check eligibility policy' : 'Eligible');

      let bedBarHtml = '';
      if (kind === 'shelter' && m.beds_total) {
        const pct = Math.max(0, Math.min(100, Math.round((Number(m.beds_available || 0) / Number(m.beds_total)) * 100)));
        bedBarHtml = `
          <div class="bed-meter" aria-label="${escapeHTML(m.beds_available)} of ${escapeHTML(m.beds_total)} beds open">
            <div class="bed-meter-track"><div class="bed-meter-fill" style="width:${pct}%"></div></div>
            <span class="bed-meter-text">🛏️ <strong>${escapeHTML(m.beds_available)}</strong> / ${escapeHTML(m.beds_total)} beds open</span>
          </div>`;
      }

      const servicesChip = kind === 'clinic'
        ? `<span class="meta-chip">🩺 ${escapeHTML((m.services || []).join(' · ') || 'Primary Care')}</span>`
        : '';

      const langChip = Array.isArray(m.languages) && m.languages.length > 0
        ? `<span class="meta-chip">🗣️ ${escapeHTML(m.languages.join(', '))}</span>`
        : '';

      const adaChip = m.ada_accessible
        ? '<span class="meta-chip">♿ ADA Accessible</span>'
        : '';

      const phoneHref = m.contact ? `tel:${String(m.contact).replace(/[^\d+]/g, '')}` : '';

      return `
        <article class="match-card match-card-${kind}">
          <div class="match-card-header">
            <div>
              <div class="match-badges-row">
                <span class="pill ${kind === 'shelter' ? 'pill-shelter' : 'pill-clinic'}">${kindLabel}</span>
                ${m.walk_in ? '<span class="pill pill-muted">Walk-ins Welcome</span>' : ''}
              </div>
              <h3>${escapeHTML(m.name || 'Aid Resource')}</h3>
            </div>
            <span class="pill ${eligibilityClass}">${escapeHTML(eligibilityLabel)}</span>
          </div>
          ${bedBarHtml}
          <div class="match-meta">
            ${servicesChip}
            <span class="meta-chip">🕒 ${escapeHTML(m.hours || 'Call for hours')}</span>
            ${langChip}
            ${adaChip}
          </div>
          <p class="match-address">📍 ${escapeHTML(m.address || m.city || '')}</p>
          ${m.transit ? `<p class="match-transit">🚆 ${escapeHTML(m.transit)}</p>` : ''}
          ${m.contact ? `<p class="match-contact">📞 <a href="${escapeHTML(phoneHref)}">${escapeHTML(m.contact)}</a> <span class="peer-origin-tag">via ${escapeHTML(m.peer_origin || kind)}</span></p>` : ''}
        </article>`;
    })
    .join('');

  return matches.length;
}
