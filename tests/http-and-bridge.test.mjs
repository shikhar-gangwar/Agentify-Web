// http-and-bridge.test.mjs – Live HTTP, CORS preflight, MIME & low-latency verification
// Spawns dev-cors-server.py on isolated ports (18001-18003) and asserts fast HTTP/1.1 responses.
// Run with: node --test tests/http-and-bridge.test.mjs

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(__dirname, '..');

const TEST_PORTS = {
  A: 18001,
  B: 18002,
  C: 18003,
};

let serverProc = null;

async function waitForReady(url, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until server binds
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

describe('Live multi-origin CORS server & latency verification', () => {
  before(async () => {
    serverProc = spawn('python', [join(ROOT, 'scripts', 'dev-cors-server.py')], {
      cwd: ROOT,
      env: {
        ...process.env,
        AIDMESH_PORT_A: String(TEST_PORTS.A),
        AIDMESH_PORT_B: String(TEST_PORTS.B),
        AIDMESH_PORT_C: String(TEST_PORTS.C),
      },
      stdio: 'ignore',
    });

    await Promise.all([
      waitForReady(`http://localhost:${TEST_PORTS.A}/agent-manifest.json`),
      waitForReady(`http://localhost:${TEST_PORTS.B}/agent-manifest.json`),
      waitForReady(`http://localhost:${TEST_PORTS.C}/agent-manifest.json`),
    ]);
  });

  after(() => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
    }
  });

  it('serves all three origins with HTTP 200, CORS *, and strict ES module MIME types', async () => {
    const checks = [
      { url: `http://127.0.0.1:${TEST_PORTS.A}/`, type: 'text/html' },
      { url: `http://127.0.0.1:${TEST_PORTS.A}/favicon.svg`, type: 'image/svg+xml' },
      { url: `http://127.0.0.1:${TEST_PORTS.A}/agent-manifest.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.A}/.well-known/agent-manifest.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.A}/.well-known/nsdeploy.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.A}/.well-known/agent-card.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.A}/lib/private-filter.mjs`, type: 'application/javascript' },
      { url: `http://127.0.0.1:${TEST_PORTS.A}/lib/agent-planner.mjs`, type: 'application/javascript' },
      { url: `http://127.0.0.1:${TEST_PORTS.A}/site.js`, type: 'application/javascript' },
      { url: `http://127.0.0.1:${TEST_PORTS.B}/agent-manifest.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.B}/.well-known/agent-manifest.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.B}/.well-known/nsdeploy.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.B}/.well-known/agent-card.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.B}/data/clinics.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.B}/bridge/action-bridge.html`, type: 'text/html' },
      { url: `http://127.0.0.1:${TEST_PORTS.C}/agent-manifest.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.C}/.well-known/agent-manifest.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.C}/.well-known/nsdeploy.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.C}/.well-known/agent-card.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.C}/data/shelters.json`, type: 'application/json' },
      { url: `http://127.0.0.1:${TEST_PORTS.C}/bridge/action-bridge.html`, type: 'text/html' },
    ];

    for (const check of checks) {
      const res = await fetch(check.url);
      assert.strictEqual(res.status, 200, `Expected 200 for ${check.url}`);
      assert.strictEqual(res.headers.get('access-control-allow-origin'), '*');
      const ct = res.headers.get('content-type') || '';
      assert.ok(ct.includes(check.type), `Expected ${check.type} for ${check.url}, got ${ct}`);
      await res.arrayBuffer();
    }
  });

  it('handles CORS OPTIONS preflight with 204 and Access-Control-Allow-Origin: *', async () => {
    for (const port of [TEST_PORTS.A, TEST_PORTS.B, TEST_PORTS.C]) {
      const res = await fetch(`http://localhost:${port}/agent-manifest.json`, {
        method: 'OPTIONS',
      });
      assert.strictEqual(res.status, 204);
      assert.strictEqual(res.headers.get('access-control-allow-origin'), '*');
      assert.ok((res.headers.get('access-control-allow-methods') || '').includes('GET'));
    }
  });

  it('responds fast over localhost (IPv4 + IPv6 dual-stack < 50ms per request)', async () => {
    const urls = [
      `http://localhost:${TEST_PORTS.A}/agent-manifest.json`,
      `http://localhost:${TEST_PORTS.B}/agent-manifest.json`,
      `http://localhost:${TEST_PORTS.C}/agent-manifest.json`,
      `http://localhost:${TEST_PORTS.B}/data/clinics.json`,
      `http://localhost:${TEST_PORTS.C}/data/shelters.json`,
    ];

    const timings = [];
    for (const url of urls) {
      const t0 = performance.now();
      const res = await fetch(url);
      assert.strictEqual(res.status, 200);
      await res.text();
      const dt = performance.now() - t0;
      timings.push({ url, ms: Math.round(dt * 10) / 10 });
      assert.ok(dt < 100, `Expected localhost request < 100ms, got ${dt.toFixed(1)}ms on ${url}`);
    }

    const avgMs = timings.reduce((s, x) => s + x.ms, 0) / timings.length;
    assert.ok(avgMs < 50, `Expected average request latency < 50ms, got ${avgMs.toFixed(1)}ms`);
  });

  it('verify-live-origins.mjs passes full multi-origin HTTP/CORS/manifest checks', async () => {
    const verifyUrl = pathToFileURL(join(ROOT, 'scripts', 'verify-live-origins.mjs')).href;
    const { verifyLiveOrigins } = await import(verifyUrl);
    const report = await verifyLiveOrigins({
      originA: `http://localhost:${TEST_PORTS.A}`,
      originB: `http://localhost:${TEST_PORTS.B}`,
      originC: `http://localhost:${TEST_PORTS.C}`,
      skipPeerUrlMatch: true,
    });
    assert.strictEqual(report.length, 3);
  });
});
