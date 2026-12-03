// configure-origins.test.mjs – Verifies production HTTPS URL rewriting & reset consistency in an isolated temp workspace
// Run with: node --test tests/configure-origins.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(__dirname, '..');

const FILES_TO_STAGE = [
  'origin-a-concierge/agent-manifest.json',
  'origin-a-concierge/.well-known/agent-manifest.json',
  'origin-a-concierge/.well-known/nsdeploy.json',
  'origin-a-concierge/.well-known/agent-card.json',
  'origin-a-concierge/links.json',
  'origin-a-concierge/bridge/action-bridge.html',
  'origin-b-clinic-peer/agent-manifest.json',
  'origin-b-clinic-peer/.well-known/agent-manifest.json',
  'origin-b-clinic-peer/.well-known/nsdeploy.json',
  'origin-b-clinic-peer/.well-known/agent-card.json',
  'origin-b-clinic-peer/bridge/action-bridge.html',
  'origin-c-shelter-peer/agent-manifest.json',
  'origin-c-shelter-peer/.well-known/agent-manifest.json',
  'origin-c-shelter-peer/.well-known/nsdeploy.json',
  'origin-c-shelter-peer/.well-known/agent-card.json',
  'origin-c-shelter-peer/bridge/action-bridge.html',
];

describe('configure-origins.mjs production switch & reset verification', () => {
  it('rewrites all 3 origins to HTTPS and cleanly resets back to localhost', async () => {
    const cfgUrl = pathToFileURL(join(ROOT, 'scripts', 'configure-origins.mjs')).href;
    const { applyOriginConfiguration, checkOriginConsistency, normalizeOrigin } = await import(cfgUrl);

    assert.strictEqual(normalizeOrigin('https://aidmesh.example.com/path'), 'https://aidmesh.example.com');
    assert.throws(() => normalizeOrigin('ftp://invalid.example.com'), /Unsupported origin protocol/);

    const tempRoot = mkdtempSync(join(tmpdir(), 'aidmesh-cfg-'));
    try {
      for (const rel of FILES_TO_STAGE) {
        const dest = join(tempRoot, rel);
        mkdirSync(dirname(dest), { recursive: true });
        cpSync(join(ROOT, rel), dest);
      }

      const prod = {
        originA: 'https://concierge.aidmesh.example',
        originB: 'https://clinic.aidmesh.example',
        originC: 'https://shelter.aidmesh.example',
        rootDir: tempRoot,
      };

      applyOriginConfiguration(prod);
      const checkedProd = checkOriginConsistency(tempRoot);
      assert.deepStrictEqual(checkedProd, {
        originA: prod.originA,
        originB: prod.originB,
        originC: prod.originC,
      });

      const links = JSON.parse(readFileSync(join(tempRoot, 'origin-a-concierge', 'links.json'), 'utf-8'));
      assert.strictEqual(links.clinic_peer, 'https://clinic.aidmesh.example/clinic_eligibility');
      assert.strictEqual(links.shelter_peer, 'https://shelter.aidmesh.example/shelter_availability');

      const linksB = JSON.parse(readFileSync(join(tempRoot, 'origin-b-clinic-peer', 'links.json'), 'utf-8'));
      assert.strictEqual(linksB.shelter_peer, 'https://shelter.aidmesh.example/shelter_availability');

      const bridgeB = readFileSync(join(tempRoot, 'origin-b-clinic-peer', 'bridge', 'action-bridge.html'), 'utf-8');
      assert.ok(bridgeB.includes("'https://concierge.aidmesh.example'"));
      assert.ok(bridgeB.includes("'https://shelter.aidmesh.example'"));

      const bridgeC = readFileSync(join(tempRoot, 'origin-c-shelter-peer', 'bridge', 'action-bridge.html'), 'utf-8');
      assert.ok(bridgeC.includes("'https://clinic.aidmesh.example'"));

      const cardB = JSON.parse(readFileSync(join(tempRoot, 'origin-b-clinic-peer', '.well-known', 'agent-card.json'), 'utf-8'));
      assert.strictEqual(cardB.url, 'https://clinic.aidmesh.example');

      applyOriginConfiguration({
        originA: 'http://localhost:8001',
        originB: 'http://localhost:8002',
        originC: 'http://localhost:8003',
        rootDir: tempRoot,
      });
      const resetStatus = checkOriginConsistency(tempRoot);
      assert.strictEqual(resetStatus.originA, 'http://localhost:8001');
      assert.strictEqual(resetStatus.originB, 'http://localhost:8002');
      assert.strictEqual(resetStatus.originC, 'http://localhost:8003');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
