// ui.js – Accessible UI helpers, Consent Card modal, interactive toasts, and safe match rendering
// SPDX-License-Identifier: Apache-2.0

import { t } from '../lib/i18n.mjs';
import { icon } from '../lib/icons.mjs';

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
  container.innerHTML = '<div id="aidmesh-root"></div><div id="aidmesh-toast-stack" class="toast-stack" aria-live="polite"></div>';
  return container.querySelector('#aidmesh-root');
}

export function showToast(message, tone = 'info', durationMs = 3200) {
  const stack = document.getElementById('aidmesh-toast-stack');
  if (!stack || !message) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${tone}`;
  const icons = {
    ok: icon('check', { size: 14 }),
    warn: icon('warn', { size: 14 }),
    error: icon('close', { size: 14 }),
    info: icon('shield', { size: 14 }),
  };
  toast.innerHTML = `<span class="toast-icon" aria-hidden="true">${icons[tone] || icons.info}</span><span>${escapeHTML(message)}</span>`;
  stack.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('toast-visible'));
  setTimeout(() => {
    toast.classList.remove('toast-visible');
    toast.classList.add('toast-leaving');
    setTimeout(() => toast.remove(), 260);
  }, durationMs);
}

function formatReadableTags(payload, lang = 'en') {
  const labels = lang === 'es'
    ? {
        city: 'Ciudad',
        age: 'Edad',
        needs: 'Ayuda',
        language: 'Idioma',
        uninsured: 'Sin seguro',
        family_household: 'Familia',
        ada_required: 'Acceso ADA',
        include_full: 'Incluir refugios en lista de espera',
      }
    : {
        city: 'City',
        age: 'Age',
        needs: 'Need',
        language: 'Language',
        uninsured: 'Uninsured / Sliding Scale',
        family_household: 'Family Shelter',
        ada_required: 'ADA Accessible',
        include_full: 'Include waitlist / referral shelters',
      };
  const yesLabel = lang === 'es' ? 'Sí' : 'Yes';
  return Object.entries(payload)
    .filter(([, v]) => v !== false && v !== '' && v !== undefined)
    .map(([k, v]) => {
      const label = labels[k] || k;
      const display = v === true ? yesLabel : String(v);
      return `<span class="pill pill-info">${escapeHTML(label)}: ${escapeHTML(display)}</span>`;
    })
    .join(' ');
}

/**
 * Renders an accessible User Consent Card modal with live optional-field toggles,
 * keyboard focus trap, and live SHA-256 recomputation.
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
      (k) => !requiredFields.includes(k) && sanitizedPayload[k] !== false
    );

    function getActiveHopFields(payloadObj, allowedList = []) {
      return allowedList.filter((f) => payloadObj[f] !== undefined && payloadObj[f] !== false && payloadObj[f] !== '');
    }

    const targetsHtml = targets
      .map(
        (peer, idx) => {
          const hopHtml = peer.multiHop
            ? `<div class="consent-hop-note" data-hop-index="${idx}">
                ↳ ${lang === 'es' ? 'Salto multi-origen' : 'Multi-hop'} (<code>max_hop_depth: ${escapeHTML(String(peer.multiHop.maxHopDepth ?? 1))}</code>):
                ${escapeHTML(peer.origin)} &rarr; ${escapeHTML(peer.multiHop.toOrigin)}
                (<code>${escapeHTML(peer.multiHop.action)}</code> &middot; non-PII:
                <span class="consent-hop-fields">${escapeHTML(getActiveHopFields(workingPayload, peer.multiHop.allowedFields).join(', ') || 'city')}</span>)
              </div>`
            : '';
          return `
          <div class="consent-peer-row">
            <div>
              <strong>${escapeHTML(peer.label)}</strong>
              <div class="consent-peer-url">${escapeHTML(peer.origin)} &rarr; <code>${escapeHTML(peer.action)}</code></div>
              ${hopHtml}
            </div>
            <span class="pill pill-info">${escapeHTML(peer.capability || 'Bridge')}</span>
          </div>`;
        }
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
          .map((f) => `<span class="pill pill-locked">${icon('lock', { size: 12 })} ${escapeHTML(f)}</span>`)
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
              <div class="shared-tag-list" id="consent-readable-tags">${formatReadableTags(workingPayload, lang)}</div>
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

    function getFocusable() {
      return Array.from(
        backdrop.querySelectorAll(
          'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => !el.disabled && el.offsetParent !== null);
    }

    let settled = false;
    function cleanup(result) {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown);
      backdrop.classList.add('consent-closing');
      setTimeout(() => {
        backdrop.remove();
        if (previousFocus && typeof previousFocus.focus === 'function') {
          previousFocus.focus();
        }
        resolve(result);
      }, 140);
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') {
        cleanup({ approved: false, approvedPayload: null, sha256: null });
        return;
      }
      if (e.key === 'Tab') {
        const focusable = getFocusable();
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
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
        if (readableEl) readableEl.innerHTML = formatReadableTags(workingPayload, lang);
        if (previewEl) previewEl.textContent = JSON.stringify(workingPayload, null, 2);
        targets.forEach((peer, idx) => {
          if (!peer.multiHop) return;
          const hopEl = backdrop.querySelector(`.consent-hop-note[data-hop-index="${idx}"] .consent-hop-fields`);
          if (hopEl) {
            hopEl.textContent = getActiveHopFields(workingPayload, peer.multiHop.allowedFields).join(', ') || 'city';
          }
        });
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
 * spoken languages, ADA accessibility, open-bed meters, callable links, and copy buttons.
 */
export function renderMatches(matches = [], { containerId = 'match-list', lang = 'en' } = {}) {
  const target = document.getElementById(containerId);
  if (!target) return 0;

  if (!Array.isArray(matches) || matches.length === 0) {
    target.innerHTML = `
      <div class="empty-state">
        <strong>${lang === 'es' ? 'No se encontraron servicios coincidentes' : 'No matching services found'}</strong>
        <p>${lang === 'es'
          ? 'Prueba otra ciudad (Portland, Salem, Seattle, New York, Austin, Chicago, San Francisco, Los Angeles) o ajusta los filtros.'
          : 'Try another city (Portland, Salem, Seattle, New York, Austin, Chicago, San Francisco, Los Angeles) or broaden your filters.'}</p>
      </div>`;
    return 0;
  }

  function safeSourceUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed : null;
    } catch {
      return null;
    }
  }

  target.innerHTML = matches
    .map((m) => {
      const kind = m.kind === 'shelter' || m.beds_available !== undefined ? 'shelter' : 'clinic';
      const kindLabel = kind === 'shelter'
        ? (lang === 'es' ? 'Refugio de Emergencia' : 'Emergency Shelter')
        : (lang === 'es' ? 'Clínica Gratuita' : 'Free Clinic');
      const eligibilityClass = m.eligible === false ? 'pill-warn' : 'pill-ok';
      const fallbackNote = m.eligible === false
        ? (lang === 'es' ? 'Revisar requisitos' : 'Check eligibility policy')
        : (lang === 'es' ? 'Elegible' : 'Eligible');
      const eligibilityLabel = m.eligibility_note || fallbackNote;

      let bedBarHtml = '';
      if (kind === 'shelter' && m.beds_total) {
        const pct = Math.max(0, Math.min(100, Math.round((Number(m.beds_available || 0) / Number(m.beds_total)) * 100)));
        bedBarHtml = `
          <div class="bed-meter" aria-label="${escapeHTML(m.beds_available)} of ${escapeHTML(m.beds_total)} beds open">
            <div class="bed-meter-track"><div class="bed-meter-fill" style="width:${pct}%"></div></div>
            <span class="bed-meter-text">${icon('bed', { size: 14 })} <strong>${escapeHTML(m.beds_available)}</strong> / ${escapeHTML(m.beds_total)} ${escapeHTML(t(lang, 'bedsOpenText'))}</span>
          </div>`;
      }

      const servicesChip = kind === 'clinic'
        ? `<span class="meta-chip">${icon('clinic', { size: 13 })} ${escapeHTML((m.services || []).join(' · ') || 'Primary Care')}</span>`
        : '';

      const langChip = Array.isArray(m.languages) && m.languages.length > 0
        ? `<span class="meta-chip">${icon('language', { size: 13 })} ${escapeHTML(m.languages.join(', '))}</span>`
        : '';

      const adaChip = m.ada_accessible
        ? `<span class="meta-chip">${icon('accessibility', { size: 13 })} ${escapeHTML(t(lang, 'adaBadge'))}</span>`
        : '';

      const phoneHref = m.contact ? `tel:${String(m.contact).replace(/[^\d+]/g, '')}` : '';
      const fullAddr = m.address || m.city || '';
      const sourceUrl = safeSourceUrl(m.verified_source);

      return `
        <article class="match-card match-card-${kind}">
          <div class="match-card-header">
            <div>
              <div class="match-badges-row">
                <span class="pill ${kind === 'shelter' ? 'pill-shelter' : 'pill-clinic'}">${escapeHTML(kindLabel)}</span>
                ${m.walk_in ? `<span class="pill pill-muted">${escapeHTML(t(lang, 'walkInBadge'))}</span>` : ''}
                ${m.peer_origin ? `<span class="peer-origin-tag">via ${escapeHTML(m.peer_origin)}</span>` : ''}
              </div>
              <h3>${escapeHTML(m.name || 'Aid Resource')}</h3>
            </div>
            <span class="pill ${eligibilityClass}">${escapeHTML(eligibilityLabel)}</span>
          </div>
          ${bedBarHtml}
          <div class="match-meta">
            ${servicesChip}
            <span class="meta-chip">${icon('clock', { size: 13 })} ${escapeHTML(m.hours || 'Call for hours')}</span>
            ${langChip}
            ${adaChip}
          </div>
          <div class="match-footer-rows">
            <div class="match-address-row">
              <span class="match-address">${icon('mapPin', { size: 14 })} ${escapeHTML(fullAddr)}</span>
              ${fullAddr ? `<button type="button" class="btn btn-ghost btn-xs copy-addr-btn" data-copy="${escapeHTML(fullAddr)}">${icon('copy', { size: 12 })} ${escapeHTML(t(lang, 'copyAddrBtn'))}</button>` : ''}
            </div>
            ${m.transit ? `<p class="match-transit">${icon('transit', { size: 14 })} ${escapeHTML(m.transit)}</p>` : ''}
            ${m.contact ? `<p class="match-contact">${icon('phone', { size: 14 })} <a href="${escapeHTML(phoneHref)}">${escapeHTML(m.contact)}</a>${sourceUrl ? ` &middot; <a href="${escapeHTML(sourceUrl.href)}" target="_blank" rel="noopener">${escapeHTML(sourceUrl.hostname.replace(/^www\./, ''))}</a>` : ''}</p>` : ''}
            ${m.colocated_shelter ? `<p class="match-hop-note">${icon('bed', { size: 14 })} ${lang === 'es' ? 'Refugio cercano disponible' : 'Nearby partner shelter'}: <strong>${escapeHTML(m.colocated_shelter.name)}</strong> &middot; ${escapeHTML(String(m.colocated_shelter.beds_available))}/${escapeHTML(String(m.colocated_shelter.beds_total))} ${escapeHTML(t(lang, 'bedsOpenText'))}</p>` : ''}
          </div>
        </article>`;
    })
    .join('');

  target.querySelectorAll('.copy-addr-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const value = btn.getAttribute('data-copy');
      if (!value) return;
      try {
        await navigator.clipboard.writeText(value);
        const origHtml = btn.innerHTML;
        btn.innerHTML = `${icon('check', { size: 12 })} ${escapeHTML(t(lang, 'copiedText'))}`;
        btn.classList.add('copy-done');
        showToast(`${t(lang, 'copiedText')}: ${value}`, 'ok', 2200);
        setTimeout(() => {
          btn.innerHTML = origHtml;
          btn.classList.remove('copy-done');
        }, 1600);
      } catch {
        showToast(value, 'info', 2500);
      }
    });
  });

  return matches.length;
}
