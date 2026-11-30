// cruse.js – Simple structured UI rendering helper for AidMesh runtime
// SPDX-License-Identifier: Apache-2.0

export function createCard({ title, body, footer }) {
  const card = document.createElement('div');
  card.className = 'cruse-card';
  if (title) {
    const h = document.createElement('h3');
    h.textContent = title;
    card.appendChild(h);
  }
  if (body) {
    const b = document.createElement('div');
    b.className = 'cruse-body';
    b.innerHTML = body;
    card.appendChild(b);
  }
  if (footer) {
    const f = document.createElement('div');
    f.className = 'cruse-footer';
    f.innerHTML = footer;
    card.appendChild(f);
  }
  return card;
}

export function renderInto(container, element) {
  container.appendChild(element);
}
