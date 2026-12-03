#!/usr/bin/env node
/**
 * verify-live-origins.mjs – Verifies live HTTP 200, CORS *, .well-known sync,
 * bridge availability, and zero secret leaks across all three AidMesh origins
 * (either localhost:8001-8003 or deployed public HTTPS domains).
 *
 * Usage:
 *   node scripts/verify-live-origins.mjs
 *   node scripts/verify-live-origins.mjs \
 *     --origin-a https://your-concierge.example.com \
 *     --origin-b https://your-clinic-peer.example.com \
 *     --origin-c https://your-shelter-peer.example.com
 */

import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const DEFAULTS = {
  originA: 'http://localhost:8001',
  originB: 'http://localhost:8002',
  originC: 'http://localhost:8003',
};

function normalizeOrigin(urlStr) {
  const u = new URL(urlStr);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error(`Unsupported origin protocol: ${urlStr}`);
  }
  return u.origin;
}

async function fetchText(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  if (/\bsk-[A-Za-z0-9]{16,}|\botari_[A-Za-z0-9]{16,}/.test(text)) {
    throw new Error(`Potential secret key found in public response: ${url}`);
  }
  return { res, text };
}

function assertCorsHeader(res, url) {
  const acao = res.headers.get('access-control-allow-origin');
  if (acao !== '*') {
    throw new Error(`Expected Access-Control-Allow-Origin: * on ${url}, got ${acao || 'null'}`);
  }
}

export async function verifyLiveOrigins({
  originA = DEFAULTS.originA,
  originB = DEFAULTS.originB,
  originC = DEFAULTS.originC,
  skipPeerUrlMatch = false,
} = {}) {
  const specs = [
    {
      role: 'Origin A (Concierge)',
      origin: normalizeOrigin(originA),
      identity: 'aidmesh_concierge',
      network: 'aidmesh_concierge.network.json',
      requireCors: false,
      extraPaths: ['site.js', 'runtime/engine.js', 'runtime/runner.js', 'lib/private-filter.mjs'],
    },
    {
      role: 'Origin B (Clinic Peer)',
      origin: normalizeOrigin(originB),
      identity: 'clinic_eligibility',
      network: 'clinic_eligibility.network.json',
      requireCors: true,
      extraPaths: ['data/clinics.json'],
    },
    {
      role: 'Origin C (Shelter Peer)',
      origin: normalizeOrigin(originC),
      identity: 'shelter_availability',
      network: 'shelter_availability.network.json',
      requireCors: true,
      extraPaths: ['data/shelters.json'],
    },
  ];

  const report = [];
  let manifestA = null;
  let manifestB = null;
  let manifestC = null;
  let linksA = null;
  let linksB = null;

  for (const spec of specs) {
    const t0 = performance.now();

    const [
      home,
      favicon,
      rootManifestRes,
      wkManifestRes,
      nsRes,
      cardRes,
      netRes,
      linksRes,
      bridgeRes,
    ] = await Promise.all([
      fetchText(`${spec.origin}/`),
      fetchText(`${spec.origin}/favicon.svg`),
      fetchText(`${spec.origin}/agent-manifest.json`),
      fetchText(`${spec.origin}/.well-known/agent-manifest.json`),
      fetchText(`${spec.origin}/.well-known/nsdeploy.json`),
      fetchText(`${spec.origin}/.well-known/agent-card.json`),
      fetchText(`${spec.origin}/${spec.network}`),
      fetchText(`${spec.origin}/links.json`),
      fetchText(`${spec.origin}/bridge/action-bridge.html`),
    ]);

    if (!home.text.includes('rel="agent-manifest"')) {
      throw new Error(`${spec.origin}/ missing <link rel="agent-manifest">`);
    }
    const favType = favicon.res.headers.get('content-type') || '';
    if (!favType.includes('image/svg+xml')) {
      throw new Error(`${spec.origin}/favicon.svg unexpected Content-Type: ${favType}`);
    }
    if (rootManifestRes.text !== wkManifestRes.text) {
      throw new Error(`${spec.origin}: /.well-known/agent-manifest.json differs from /agent-manifest.json`);
    }

    const manifest = JSON.parse(rootManifestRes.text);
    const nsdeploy = JSON.parse(nsRes.text);
    const card = JSON.parse(cardRes.text);
    const network = JSON.parse(netRes.text);
    const links = JSON.parse(linksRes.text);

    if (manifest.sly_data_policy?.isolation_level !== 'strict' || manifest.sly_data_policy?.allow_external_leak !== false) {
      throw new Error(`${spec.origin}: sly_data_policy must enforce strict isolation and allow_external_leak: false`);
    }
    if (nsdeploy.identity !== spec.identity) {
      throw new Error(`${spec.origin}: nsdeploy.identity mismatch (${nsdeploy.identity} !== ${spec.identity})`);
    }
    if (!card.name || !Array.isArray(card.skills) || card.skills.length === 0) {
      throw new Error(`${spec.origin}: /.well-known/agent-card.json missing name or skills[]`);
    }
    if (!skipPeerUrlMatch && normalizeOrigin(card.url) !== spec.origin) {
      throw new Error(`${spec.origin}: /.well-known/agent-card.json url mismatch (${card.url} !== ${spec.origin})`);
    }
    if (!Array.isArray(network.agents) || network.agents.length === 0) {
      throw new Error(`${spec.origin}: ${spec.network} missing agents[]`);
    }
    if (!bridgeRes.text.includes('nsdeploy-actions-v1') || !bridgeRes.text.includes('event.origin')) {
      throw new Error(`${spec.origin}: bridge/action-bridge.html missing nsdeploy-actions-v1 or event.origin check`);
    }

    if (spec.requireCors) {
      assertCorsHeader(rootManifestRes.res, `${spec.origin}/agent-manifest.json`);
      assertCorsHeader(wkManifestRes.res, `${spec.origin}/.well-known/agent-manifest.json`);
      assertCorsHeader(nsRes.res, `${spec.origin}/.well-known/nsdeploy.json`);
      assertCorsHeader(cardRes.res, `${spec.origin}/.well-known/agent-card.json`);
      assertCorsHeader(netRes.res, `${spec.origin}/${spec.network}`);

      const optRes = await fetch(`${spec.origin}/agent-manifest.json`, { method: 'OPTIONS' });
      if (optRes.status !== 200 && optRes.status !== 204) {
        throw new Error(`${spec.origin}: OPTIONS preflight failed with HTTP ${optRes.status}`);
      }
      assertCorsHeader(optRes, `${spec.origin}/agent-manifest.json (OPTIONS)`);
    }

    for (const rel of spec.extraPaths) {
      const extra = await fetchText(`${spec.origin}/${rel}`);
      if (spec.requireCors) {
        assertCorsHeader(extra.res, `${spec.origin}/${rel}`);
      }
    }

    if (spec.identity === 'aidmesh_concierge') {
      manifestA = manifest;
      linksA = links;
    } else if (spec.identity === 'clinic_eligibility') {
      manifestB = manifest;
      linksB = links;
    } else if (spec.identity === 'shelter_availability') {
      manifestC = manifest;
    }

    report.push({
      role: spec.role,
      origin: spec.origin,
      ms: Math.round(performance.now() - t0),
      cors: spec.requireCors ? 'Access-Control-Allow-Origin: *' : 'Coordinator',
    });
  }

  if (!skipPeerUrlMatch) {
    if (!manifestA.allowed_peers.includes(specs[1].origin) || !manifestA.allowed_peers.includes(specs[2].origin)) {
      throw new Error('Origin A allowed_peers does not include live Origin B and Origin C URLs');
    }
    if (!manifestB.allowed_peers.includes(specs[0].origin) || !manifestB.allowed_peers.includes(specs[2].origin)) {
      throw new Error('Origin B allowed_peers does not include Origin A and Origin C URLs');
    }
    if (!manifestC.allowed_peers.includes(specs[0].origin) || !manifestC.allowed_peers.includes(specs[1].origin)) {
      throw new Error('Origin C allowed_peers does not include Origin A and Origin B URLs');
    }
    if (normalizeOrigin(linksA.clinic_peer) !== specs[1].origin || normalizeOrigin(linksA.shelter_peer) !== specs[2].origin) {
      throw new Error('Origin A links.json does not point to live Origin B and Origin C URLs');
    }
    if (normalizeOrigin(linksB.shelter_peer) !== specs[2].origin) {
      throw new Error('Origin B links.json does not point to live Origin C URL');
    }
  }

  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const getFlag = (name) => {
    const idx = args.indexOf(name);
    return idx !== -1 ? args[idx + 1] : undefined;
  };

  verifyLiveOrigins({
    originA: getFlag('--origin-a') || DEFAULTS.originA,
    originB: getFlag('--origin-b') || DEFAULTS.originB,
    originC: getFlag('--origin-c') || DEFAULTS.originC,
  })
    .then((report) => {
      console.log('✓ All three live AidMesh origins verified cleanly:');
      for (const row of report) {
        console.log(`  - ${row.role}: ${row.origin} (${row.ms}ms, ${row.cors})`);
      }
    })
    .catch((err) => {
      console.error('✗ Live origin verification failed:', err.message);
      process.exit(1);
    });
}
