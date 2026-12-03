#!/usr/bin/env node
/**
 * browser-e2e.mjs – Zero-dependency headless Chrome/Edge CDP end-to-end test for AidMesh.
 * Starts scripts/dev-cors-server.py on ports 8001-8003, exercises the full 3-origin
 * cross-origin postMessage flow, Consent Card, Agent Mesh, Privacy Audit, EN/ES toggle,
 * and mobile viewport layout, then exits cleanly.
 *
 * Usage: node scripts/browser-e2e.mjs
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(__dirname, '..');

function findBrowserBinary() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  for (const path of candidates) {
    if (existsSync(path)) return path;
  }
  return null;
}

async function waitForHttp(url, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolveReady, rejectReady) => {
      this.ws.addEventListener('open', resolveReady, { once: true });
      this.ws.addEventListener('error', rejectReady, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolveCmd, rejectCmd } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rejectCmd(new Error(msg.error.message));
        else resolveCmd(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  async connect() {
    await this.ready;
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolveCmd, rejectCmd) => {
      this.pending.set(id, { resolveCmd, rejectCmd });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Browser eval exception: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function waitForCondition(cdp, fnBody, timeoutMs = 6000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await cdp.eval(`(() => { ${fnBody} })()`);
    if (ok) return ok;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function run() {
  const browserBin = findBrowserBinary();
  if (!browserBin) {
    throw new Error('No headless Chrome/Edge binary found on this machine');
  }

  const serverProc = spawn('python', [join(ROOT, 'scripts', 'dev-cors-server.py')], {
    cwd: ROOT,
    stdio: 'ignore',
  });

  const userDataDir = mkdtempSync(join(tmpdir(), 'aidmesh-cdp-'));
  let browserProc = null;
  let cdp = null;

  try {
    await Promise.all([
      waitForHttp('http://localhost:8001/agent-manifest.json'),
      waitForHttp('http://localhost:8002/agent-manifest.json'),
      waitForHttp('http://localhost:8003/agent-manifest.json'),
    ]);

    const chromeArgs = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=0',
      'about:blank',
    ];
    if (process.env.CI === 'true' || process.platform === 'linux') {
      chromeArgs.unshift('--no-sandbox', '--disable-dev-shm-usage');
    }

    browserProc = spawn(
      browserBin,
      chromeArgs,
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );

    const wsBrowserUrl = await new Promise((resolveWs, rejectWs) => {
      const timer = setTimeout(() => rejectWs(new Error('Timed out waiting for DevTools WebSocket URL')), 10000);
      let stderrBuf = '';
      browserProc.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString();
        const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (match) {
          clearTimeout(timer);
          resolveWs(match[1]);
        }
      });
      browserProc.once('exit', (code) => {
        clearTimeout(timer);
        rejectWs(new Error(`Browser exited prematurely with code ${code}`));
      });
    });

    const parsedWs = new URL(wsBrowserUrl);
    const targetsRes = await fetch(`http://127.0.0.1:${parsedWs.port}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'Missing page target debugger URL');

    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: 'http://localhost:8001/' });

    await waitForCondition(
      cdp,
      `const label = document.getElementById('header-mesh-label')?.textContent || ''; return label.includes('3/3');`,
      8000,
      'Mesh Live (3/3) discovery'
    );

    // 0. Progressive Voice Intake check (hidden cleanly when Web Speech API unsupported)
    const voiceState = await cdp.eval(`(() => {
      const supported = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
      const hidden = document.getElementById('ask-voice-btn')?.classList.contains('hidden');
      return { supported, hidden };
    })()`);
    assert.strictEqual(
      voiceState.hidden,
      !voiceState.supported,
      `Expected #ask-voice-btn hidden=${!voiceState.supported} when speech supported=${voiceState.supported}`
    );

    // 0b. Crisis Escalation Guardrail (True Positive + Dismiss + 0 False Positives)
    await cdp.eval(`(() => {
      const el = document.getElementById('ask-prompt-input');
      el.value = "I have severe chest pain and can't breathe in Portland";
      document.getElementById('ask-parse-btn').click();
    })()`);
    await waitForCondition(
      cdp,
      `const b = document.getElementById('crisis-banner'); return Boolean(b && !b.classList.contains('hidden') && b.textContent.includes('911') && b.textContent.includes('988') && b.textContent.includes('211'));`,
      4000,
      'Crisis Escalation banner render'
    );
    await cdp.eval(`document.getElementById('crisis-dismiss-btn')?.click();`);
    await waitForCondition(
      cdp,
      `return Boolean(document.getElementById('crisis-banner')?.classList.contains('hidden'));`,
      3000,
      'Crisis banner dismiss'
    );
    await cdp.eval(`(() => {
      const el = document.getElementById('ask-prompt-input');
      el.value = 'Need an emergency shelter with open beds tonight in Portland';
      document.getElementById('ask-parse-btn').click();
    })()`);
    await waitForCondition(
      cdp,
      `return document.getElementById('field-city')?.value === 'Portland';`,
      3000,
      'Routine emergency shelter parse'
    );
    const falsePositive = await cdp.eval(`!document.getElementById('crisis-banner')?.classList.contains('hidden')`);
    assert.strictEqual(falsePositive, false, 'Routine emergency shelter phrasing must NOT trigger Crisis banner');

    // 1. Natural-language intake with accidental PII
    await cdp.eval(`(() => {
      const el = document.getElementById('ask-prompt-input');
      el.value = 'My name is Elena Morales in Portland age 34, call 503-555-0192 or elena@example.org, family needing clinic and shelter in Spanish';
      document.getElementById('ask-parse-btn').click();
    })()`);
    await waitForCondition(
      cdp,
      `return document.getElementById('field-city')?.value === 'Portland' && document.getElementById('field-name')?.value === 'Elena Morales';`,
      4000,
      'website_parse_intent prefill'
    );

    // 2. Submit & verify Consent Card + SHA-256 live recomputation
    await cdp.eval(`document.getElementById('submit-btn').click();`);
    await waitForCondition(
      cdp,
      `return Boolean(document.querySelector('.consent-dialog'));`,
      4000,
      'Consent Card modal open'
    );

    const initialDigest = await cdp.eval(`document.getElementById('consent-digest-preview')?.textContent?.trim()`);
    await cdp.eval(`(() => {
      const ageToggle = document.querySelector('input[data-consent-field="age"]');
      if (ageToggle) { ageToggle.checked = false; ageToggle.dispatchEvent(new Event('change')); }
    })()`);
    await waitForCondition(
      cdp,
      `const d = document.getElementById('consent-digest-preview')?.textContent?.trim(); return Boolean(d && d !== ${JSON.stringify(initialDigest)});`,
      4000,
      'Consent SHA-256 recompute'
    );

    // 3. Approve & wait for cross-origin postMessage matches from :8002 and :8003
    await cdp.eval(`document.getElementById('consent-approve-btn').click();`);
    await waitForCondition(
      cdp,
      `const txt = document.getElementById('match-list')?.textContent || ''; return txt.includes('Old Town Clinic') && txt.includes('Portland Rescue Mission');`,
      8000,
      'Cross-origin clinic + shelter matches'
    );

    // 4. Follow-up Q&A
    await cdp.eval(`document.querySelector('.quick-followup-chip')?.click();`);
    await waitForCondition(
      cdp,
      `const ans = document.querySelector('.followup-answer')?.textContent || ''; return ans.includes('Old Town Clinic') || ans.includes('Outside In') || ans.includes('Portland Rescue Mission');`,
      4000,
      'Follow-up concierge answer'
    );

    // 4b. Autonomous Goal-Oriented Plan B Recovery Flow
    // San Francisco + Clinic Only + age 16 -> SF Free Clinic is 18+ (0 eligible clinics) -> Plan B expands to both Clinics & Shelters -> GLIDE Center
    await cdp.eval(`(() => {
      const form = document.getElementById('intake-form');
      form.elements.city.value = 'San Francisco';
      form.elements.age.value = '16';
      form.elements.needs.value = 'clinic';
      form.elements.language.value = '';
      form.elements.uninsured.checked = false;
      form.elements.family_household.checked = false;
      form.elements.ada_required.checked = false;
      document.getElementById('submit-btn').click();
    })()`);
    await waitForCondition(
      cdp,
      `return Boolean(document.querySelector('.consent-dialog'));`,
      4000,
      'San Francisco Plan A Consent Card open'
    );
    const planADigest = await cdp.eval(`document.getElementById('consent-digest-preview')?.textContent?.trim()`);
    await cdp.eval(`document.getElementById('consent-approve-btn').click();`);
    await waitForCondition(
      cdp,
      `const b = document.getElementById('recovery-banner'); return Boolean(b && !b.classList.contains('hidden') && document.getElementById('recovery-consent-btn'));`,
      8000,
      'Plan B Agent Recovery Proposal banner render'
    );
    await cdp.eval(`document.getElementById('recovery-consent-btn').click();`);
    await waitForCondition(
      cdp,
      `const dlg = document.querySelector('.consent-dialog'); const d = document.getElementById('consent-digest-preview')?.textContent?.trim(); return Boolean(dlg && dlg.textContent.includes('"needs": "both"') && d && d !== ${JSON.stringify(planADigest)});`,
      4000,
      'Plan B Consent Card re-opened with updated SHA-256'
    );
    await cdp.eval(`document.getElementById('consent-approve-btn').click();`);
    await waitForCondition(
      cdp,
      `const txt = document.getElementById('match-list')?.textContent || ''; return txt.includes('GLIDE Center');`,
      8000,
      'Plan B expanded clinic & shelter recovery results'
    );

    // 5. Agent Mesh (:8001) tab & registered tools
    await cdp.eval(`document.querySelector('.seg-tab[data-tab="mesh"]')?.click();`);
    const registeredCount = await cdp.eval(`document.querySelectorAll('.tool-table .pill-ok').length`);
    assert.ok(registeredCount >= 7, `Expected >= 7 registered tool rows, got ${registeredCount}`);

    // 6. Privacy Audit guardrails (Leak Guard, Rogue Origin, Origin A Bridge sly_data block + Eval Scorecard + Trace entries)
    await cdp.eval(`document.querySelector('.seg-tab[data-tab="audit"]')?.click();`);
    await cdp.eval(`
      document.getElementById('test-leak-btn').click();
      document.getElementById('test-origin-btn').click();
      document.getElementById('test-bridge-vault-btn').click();
    `);
    await waitForCondition(
      cdp,
      `const t = document.getElementById('trace-list')?.textContent || ''; const s = document.querySelector('.eval-scorecard')?.textContent || ''; return t.includes('Leak Guard PASS') && t.includes('Peer Policy PASS') && t.includes('Vault Isolation PASS') && t.includes('Crisis Guardrail') && t.includes('Agent Recovery') && s.includes('0.0%') && s.includes('95%') && s.includes('100%');`,
      5000,
      'Privacy Audit guardrails, Eval Scorecard & trace verification'
    );

    // 7. Bilingual ES switch preserves match results + mobile viewport overflow check (390x844)
    await cdp.eval(`document.querySelector('.lang-btn[data-lang="es"]')?.click();`);
    await waitForCondition(
      cdp,
      `const txt = document.getElementById('match-list')?.textContent || ''; return document.documentElement.lang === 'es' && txt.includes('GLIDE Center');`,
      3000,
      'Spanish locale switch preserving results'
    );

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    const auditOverflow = await cdp.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(auditOverflow <= 2, `Mobile Audit tab horizontal overflow detected: ${auditOverflow}px`);

    await cdp.eval(`document.querySelector('.seg-tab[data-tab="matches"]')?.click();`);
    const matchesOverflow = await cdp.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(matchesOverflow <= 2, `Mobile Matches tab horizontal overflow detected: ${matchesOverflow}px`);

    const runtimeErrors = cdp.events
      .filter((e) => e.method === 'Runtime.exceptionThrown')
      .map((e) => JSON.stringify(e.params));
    assert.strictEqual(runtimeErrors.length, 0, `Browser runtime exceptions: ${runtimeErrors.join('; ')}`);

    console.log('✓ Headless browser E2E passed (desktop 1440x900 + mobile 390x844, Crisis Guardrail, Plan B Recovery, Eval Scorecard, 0 runtime errors)');
  } finally {
    if (cdp) cdp.close();
    if (browserProc && !browserProc.killed) browserProc.kill();
    if (!serverProc.killed) serverProc.kill();
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup lock on Windows
    }
  }
}

run().catch((err) => {
  console.error('✗ Headless browser E2E failed:', err);
  process.exit(1);
});
