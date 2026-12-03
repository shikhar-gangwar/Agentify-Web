#!/usr/bin/env node
/**
 * configure-origins.mjs – Safely configures Origin A, B, and C URLs across
 * manifests, .well-known/nsdeploy.json, links.json, and bridge ALLOWED_ORIGINS.
 *
 * Usage:
 *   node scripts/configure-origins.mjs --check
 *   node scripts/configure-origins.mjs --reset-local
 *   node scripts/configure-origins.mjs \
 *     --origin-a https://aidmesh-concierge.github.io \
 *     --origin-b https://aidmesh-clinic.pages.dev \
 *     --origin-c https://aidmesh-shelter.pages.dev
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(__dirname, '..');

const DEFAULTS = {
  originA: 'http://localhost:8001',
  originB: 'http://localhost:8002',
  originC: 'http://localhost:8003',
};

export function normalizeOrigin(urlStr) {
  const u = new URL(urlStr);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error(`Unsupported origin protocol: ${urlStr}`);
  }
  return u.origin;
}

function readJson(relPath, rootDir = ROOT) {
  return JSON.parse(readFileSync(join(rootDir, relPath), 'utf-8'));
}

function writeJson(relPath, obj, rootDir = ROOT) {
  writeFileSync(join(rootDir, relPath), `${JSON.stringify(obj, null, 2)}\n`, 'utf-8');
}

function buildAllowedOriginList({ originA, originB, originC }) {
  const list = [originA, originB, originC];
  if (originA === DEFAULTS.originA) {
    list.push('http://127.0.0.1:8001', 'http://127.0.0.1:8002', 'http://127.0.0.1:8003');
  }
  return Array.from(new Set(list));
}

function updateBridgeAllowedOrigins(relPath, originsList, rootDir = ROOT) {
  const full = join(rootDir, relPath);
  const src = readFileSync(full, 'utf-8');
  const formatted = originsList.map((o) => `  '${o}'`).join(',\n');
  const replacement = `const ALLOWED_ORIGINS = new Set([\n${formatted}\n]);`;
  const updated = src.replace(/const ALLOWED_ORIGINS = new Set\(\[[\s\S]*?\]\);/, replacement);
  if (updated === src && !src.includes(replacement)) {
    throw new Error(`Could not locate ALLOWED_ORIGINS block in ${relPath}`);
  }
  writeFileSync(full, updated, 'utf-8');
}

export function applyOriginConfiguration({ originA, originB, originC, rootDir = ROOT }) {
  const a = normalizeOrigin(originA);
  const b = normalizeOrigin(originB);
  const c = normalizeOrigin(originC);

  // Origin A
  const manifestA = readJson('origin-a-concierge/agent-manifest.json', rootDir);
  manifestA.brand.url = a;
  manifestA.allowed_peers = [b, c];
  writeJson('origin-a-concierge/agent-manifest.json', manifestA, rootDir);
  writeJson('origin-a-concierge/.well-known/agent-manifest.json', manifestA, rootDir);

  const nsA = readJson('origin-a-concierge/.well-known/nsdeploy.json', rootDir);
  nsA.site_url = `${a}/`;
  nsA.imports = [b, c];
  writeJson('origin-a-concierge/.well-known/nsdeploy.json', nsA, rootDir);

  if (existsSync(join(rootDir, 'origin-a-concierge/.well-known/agent-card.json'))) {
    const cardA = readJson('origin-a-concierge/.well-known/agent-card.json', rootDir);
    cardA.url = a;
    writeJson('origin-a-concierge/.well-known/agent-card.json', cardA, rootDir);
  }

  writeJson('origin-a-concierge/links.json', {
    clinic_peer: `${b}/clinic_eligibility`,
    shelter_peer: `${c}/shelter_availability`,
  }, rootDir);

  // Origin B
  const manifestB = readJson('origin-b-clinic-peer/agent-manifest.json', rootDir);
  manifestB.brand.url = b;
  manifestB.allowed_peers = [a, c];
  writeJson('origin-b-clinic-peer/agent-manifest.json', manifestB, rootDir);
  writeJson('origin-b-clinic-peer/.well-known/agent-manifest.json', manifestB, rootDir);

  const nsB = readJson('origin-b-clinic-peer/.well-known/nsdeploy.json', rootDir);
  nsB.site_url = `${b}/`;
  nsB.imports = [c];
  writeJson('origin-b-clinic-peer/.well-known/nsdeploy.json', nsB, rootDir);

  if (existsSync(join(rootDir, 'origin-b-clinic-peer/.well-known/agent-card.json'))) {
    const cardB = readJson('origin-b-clinic-peer/.well-known/agent-card.json', rootDir);
    cardB.url = b;
    writeJson('origin-b-clinic-peer/.well-known/agent-card.json', cardB, rootDir);
  }

  writeJson('origin-b-clinic-peer/links.json', {
    shelter_peer: `${c}/shelter_availability`,
  }, rootDir);

  // Origin C
  const manifestC = readJson('origin-c-shelter-peer/agent-manifest.json', rootDir);
  manifestC.brand.url = c;
  manifestC.allowed_peers = [a, b];
  writeJson('origin-c-shelter-peer/agent-manifest.json', manifestC, rootDir);
  writeJson('origin-c-shelter-peer/.well-known/agent-manifest.json', manifestC, rootDir);

  const nsC = readJson('origin-c-shelter-peer/.well-known/nsdeploy.json', rootDir);
  nsC.site_url = `${c}/`;
  writeJson('origin-c-shelter-peer/.well-known/nsdeploy.json', nsC, rootDir);

  if (existsSync(join(rootDir, 'origin-c-shelter-peer/.well-known/agent-card.json'))) {
    const cardC = readJson('origin-c-shelter-peer/.well-known/agent-card.json', rootDir);
    cardC.url = c;
    writeJson('origin-c-shelter-peer/.well-known/agent-card.json', cardC, rootDir);
  }

  // Bridges
  const allowList = buildAllowedOriginList({ originA: a, originB: b, originC: c });
  updateBridgeAllowedOrigins('origin-a-concierge/bridge/action-bridge.html', allowList, rootDir);
  updateBridgeAllowedOrigins('origin-b-clinic-peer/bridge/action-bridge.html', allowList, rootDir);
  updateBridgeAllowedOrigins('origin-c-shelter-peer/bridge/action-bridge.html', allowList, rootDir);

  return { originA: a, originB: b, originC: c };
}

export function checkOriginConsistency(rootDir = ROOT) {
  const manifestA = readJson('origin-a-concierge/agent-manifest.json', rootDir);
  const manifestB = readJson('origin-b-clinic-peer/agent-manifest.json', rootDir);
  const manifestC = readJson('origin-c-shelter-peer/agent-manifest.json', rootDir);
  const linksA = readJson('origin-a-concierge/links.json', rootDir);
  const linksB = readJson('origin-b-clinic-peer/links.json', rootDir);
  const nsB = readJson('origin-b-clinic-peer/.well-known/nsdeploy.json', rootDir);

  const urlA = normalizeOrigin(manifestA.brand.url);
  const urlB = normalizeOrigin(manifestB.brand.url);
  const urlC = normalizeOrigin(manifestC.brand.url);

  if (!manifestA.allowed_peers.includes(urlB) || !manifestA.allowed_peers.includes(urlC)) {
    throw new Error('Origin A allowed_peers does not match Origin B & C brand URLs');
  }
  if (!manifestB.allowed_peers.includes(urlA) || !manifestB.allowed_peers.includes(urlC)) {
    throw new Error('Origin B allowed_peers must include Origin A and Origin C for multi-hop');
  }
  if (!manifestC.allowed_peers.includes(urlA) || !manifestC.allowed_peers.includes(urlB)) {
    throw new Error('Origin C allowed_peers must include Origin A and Origin B for multi-hop');
  }
  if (normalizeOrigin(linksA.clinic_peer) !== urlB || normalizeOrigin(linksA.shelter_peer) !== urlC) {
    throw new Error('Origin A links.json destinations do not match Origin B & C URLs');
  }
  if (normalizeOrigin(linksB.shelter_peer) !== urlC || !(nsB.imports || []).includes(urlC)) {
    throw new Error('Origin B links.json / nsdeploy.json must point to Origin C for multi-hop');
  }
  const checks = [
    ['origin-a-concierge', urlA],
    ['origin-b-clinic-peer', urlB],
    ['origin-c-shelter-peer', urlC],
  ];
  for (const [dir, expectedSelfUrl] of checks) {
    const wkPath = join(rootDir, dir, '.well-known', 'agent-manifest.json');
    if (!existsSync(wkPath)) {
      throw new Error(`Missing .well-known/agent-manifest.json in ${dir}`);
    }
    const rootRaw = readFileSync(join(rootDir, dir, 'agent-manifest.json'), 'utf-8');
    const wkRaw = readFileSync(wkPath, 'utf-8');
    if (rootRaw !== wkRaw) {
      throw new Error(`${dir}/.well-known/agent-manifest.json is out of sync with agent-manifest.json`);
    }
    const cardPath = join(rootDir, dir, '.well-known', 'agent-card.json');
    if (!existsSync(cardPath)) {
      throw new Error(`Missing .well-known/agent-card.json in ${dir}`);
    }
    const card = JSON.parse(readFileSync(cardPath, 'utf-8'));
    if (normalizeOrigin(card.url) !== expectedSelfUrl) {
      throw new Error(`${dir}/.well-known/agent-card.json url (${card.url}) does not match ${expectedSelfUrl}`);
    }
    const bridgeHtml = readFileSync(join(rootDir, dir, 'bridge', 'action-bridge.html'), 'utf-8');
    for (const expectedOrigin of [urlA, urlB, urlC]) {
      if (!bridgeHtml.includes(`'${expectedOrigin}'`)) {
        throw new Error(`${dir}/bridge/action-bridge.html ALLOWED_ORIGINS missing ${expectedOrigin}`);
      }
    }
  }
  return { originA: urlA, originB: urlB, originC: urlC };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const getFlag = (name) => {
    const idx = args.indexOf(name);
    return idx !== -1 ? args[idx + 1] : null;
  };

  if (args.includes('--check')) {
    const status = checkOriginConsistency();
    console.log('✓ Origin configuration consistent:', status);
    process.exit(0);
  }

  if (args.includes('--reset-local')) {
    const out = applyOriginConfiguration(DEFAULTS);
    console.log('✓ Reset all AidMesh origins to localhost:', out);
    process.exit(0);
  }

  const originA = getFlag('--origin-a');
  const originB = getFlag('--origin-b');
  const originC = getFlag('--origin-c');
  if (!originA || !originB || !originC) {
    console.error('Provide --reset-local, --check, or all three of --origin-a, --origin-b, --origin-c');
    process.exit(1);
  }
  const out = applyOriginConfiguration({ originA, originB, originC });
  console.log('✓ Updated AidMesh production origins:', out);
}
