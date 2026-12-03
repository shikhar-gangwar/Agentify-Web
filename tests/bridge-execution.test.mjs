// bridge-execution.test.mjs – Executes action-bridge.html scripts in an isolated VM
// Verifies nsdeploy-actions-v1 protocol, lookup_clinics/shelters, read_sly_data denial, and rogue origin rejection.
// Run with: node --test tests/bridge-execution.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(__dirname, '..');

function loadBridgeHarness(originDir, originUrl, { onIframePostMessage = null } = {}) {
  const html = readFileSync(join(ROOT, originDir, 'bridge', 'action-bridge.html'), 'utf-8');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, `Missing <script> tag in ${originDir}/bridge/action-bridge.html`);

  const messageListeners = new Set();
  const warnings = [];

  const sandbox = {
    URL,
    Set,
    Map,
    Promise,
    Number,
    String,
    Array,
    Object,
    JSON,
    Math,
    setTimeout,
    clearTimeout,
    performance: { now: () => Date.now() },
    console: {
      warn: (...args) => warnings.push(args.join(' ')),
      log: () => {},
      error: () => {},
    },
    fetch: async (relUrl) => {
      const cleaned = String(relUrl).replace(/^\.\.\//, '');
      const filePath = join(ROOT, originDir, cleaned);
      const raw = readFileSync(filePath, 'utf-8');
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(raw),
      };
    },
    document: {
      body: {
        appendChild: (el) => {
          if (typeof onIframePostMessage !== 'function') {
            if (typeof el._triggerError === 'function') {
              queueMicrotask(() => el._triggerError());
            }
          } else if (typeof el._triggerLoad === 'function') {
            queueMicrotask(() => el._triggerLoad());
          }
        },
      },
      createElement: () => {
        const listeners = {};
        const iframe = {
          src: '',
          style: {},
          isConnected: true,
          setAttribute: () => {},
          remove: () => { iframe.isConnected = false; },
          addEventListener: (ev, fn) => { listeners[ev] = fn; },
          _triggerLoad: () => { if (listeners.load) listeners.load(); },
          _triggerError: () => { if (listeners.error) listeners.error(); },
          contentWindow: {
            postMessage: async (msg, targetOrigin) => {
              if (typeof onIframePostMessage === 'function') {
                const replies = await onIframePostMessage({
                  src: iframe.src,
                  msg,
                  targetOrigin,
                  senderOrigin: originUrl,
                });
                for (const reply of replies || []) {
                  for (const fn of [...messageListeners]) {
                    await fn({
                      origin: new URL(iframe.src).origin,
                      source: iframe.contentWindow,
                      data: reply.msg,
                    });
                  }
                }
              }
            },
          },
        };
        return iframe;
      },
    },
    window: {
      location: { origin: originUrl },
      addEventListener: (eventName, fn) => {
        if (eventName === 'message') {
          messageListeners.add(fn);
        }
      },
      removeEventListener: (eventName, fn) => {
        if (eventName === 'message') {
          messageListeners.delete(fn);
        }
      },
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(scriptMatch[1], sandbox);
  assert.ok(messageListeners.size >= 1, `Bridge ${originDir} did not register message listener`);

  async function dispatch(data, senderOrigin = 'http://localhost:8001') {
    const replies = [];
    const ev = {
      origin: senderOrigin,
      data,
      source: {
        postMessage: (msg, targetOrigin) => {
          replies.push({ msg, targetOrigin });
        },
      },
    };
    for (const fn of [...messageListeners]) {
      await fn(ev);
    }
    return replies;
  }

  return { dispatch, warnings };
}

describe('Cross-origin action-bridge.html execution suite', () => {
  it('Origin A bridge exposes discovery actions and strictly blocks read_sly_data', async () => {
    const bridge = loadBridgeHarness('origin-a-concierge', 'http://localhost:8001');

    const [pingReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-ping',
      action: 'ping',
      payload: {},
    });
    assert.strictEqual(pingReply.msg.type, 'nsdeploy-response');
    assert.strictEqual(pingReply.msg.result.status, 'ok');
    assert.strictEqual(pingReply.msg.result.sly_data_isolation, 'strict');

    const [capsReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-caps',
      action: 'get_capabilities',
      payload: {},
    });
    assert.ok(capsReply.msg.result.website_modules.includes('website_parse_intent'));
    assert.ok(capsReply.msg.result.website_modules.includes('website_answer_followup'));

    const [netReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-net',
      action: 'discover_network',
      payload: {},
    });
    assert.strictEqual(netReply.msg.result.agents.length, 3);
    assert.ok(netReply.msg.result.linked_peers.clinic_peer);

    const [slyReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-sly',
      action: 'read_sly_data',
      payload: {},
    });
    assert.strictEqual(slyReply.msg.result.blocked, true);
    assert.strictEqual(slyReply.msg.result.isolation_level, 'strict');
    assert.match(slyReply.msg.result.error, /Access denied/i);

    const rogueReplies = await bridge.dispatch(
      { type: 'nsdeploy-actions-v1', requestId: 'req-evil', action: 'ping', payload: {} },
      'https://rogue-tracker.example'
    );
    assert.strictEqual(rogueReplies.length, 0);
  });

  it('Origin B bridge filters verified clinics, resolves city/state aliases, checks age policies, supports MCP, and blocks rogue origins', async () => {
    const bridge = loadBridgeHarness('origin-b-clinic-peer', 'http://localhost:8002');

    const [pdxReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-b-1',
      action: 'lookup_clinics',
      payload: { city: 'pdx', language: 'Spanish', uninsured: true },
    });
    assert.strictEqual(pdxReply.targetOrigin, 'http://localhost:8001');
    assert.strictEqual(pdxReply.msg.result.matches.length, 2);
    assert.strictEqual(pdxReply.msg.result.matches[0].name, 'Old Town Clinic (Central City Concern)');
    assert.strictEqual(pdxReply.msg.result.matches[0].eligible, true);
    assert.strictEqual(pdxReply.msg.result.matches[0].language_match, true);

    const [nycReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-b-2',
      action: 'lookup_clinics',
      payload: { city: 'nyc', uninsured: true },
    });
    assert.strictEqual(nycReply.msg.result.matches[0].city, 'New York');

    const [sfReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-b-sf',
      action: 'lookup_clinics',
      payload: { city: 'sf', uninsured: true },
    });
    assert.strictEqual(sfReply.msg.result.matches[0].city, 'San Francisco');

    const [laReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-b-la',
      action: 'lookup_clinics',
      payload: { city: 'Los Angeles, CA', uninsured: true },
    });
    assert.strictEqual(laReply.msg.result.matches[0].city, 'Los Angeles');

    const [stateSuffixReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-b-state',
      action: 'lookup_clinics',
      payload: { city: 'Portland OR', uninsured: true },
    });
    assert.strictEqual(stateSuffixReply.msg.result.matches.length, 2);

    const [chiAgeReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-b-3',
      action: 'lookup_clinics',
      payload: { city: 'Chicago', age: 14 },
    });
    const adultRestricted = chiAgeReply.msg.result.matches.find((c) => c.name.includes('Howard Brown'));
    assert.strictEqual(adultRestricted.eligible, false);
    assert.match(adultRestricted.eligibility_note, /18\+/);

    const [capsReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-b-caps',
      action: 'get_capabilities',
      payload: {},
    });
    assert.ok(capsReply.msg.result.actions.includes('lookup_clinics'));

    // MCP JSON-RPC 2.0 tools/list + tools/call
    const [mcpList] = await bridge.dispatch({ jsonrpc: '2.0', id: 'mcp-1', method: 'tools/list', params: {} });
    assert.ok(mcpList.msg.result.tools.some((t) => t.name === 'lookup_clinics'));

    const [mcpCall] = await bridge.dispatch({
      jsonrpc: '2.0',
      id: 'mcp-2',
      method: 'tools/call',
      params: { name: 'lookup_clinics', arguments: { city: 'Austin' } },
    });
    assert.strictEqual(mcpCall.msg.result.isError, false);
    assert.strictEqual(mcpCall.msg.result.structuredContent.matches[0].city, 'Austin');

    const rogueReplies = await bridge.dispatch(
      { type: 'nsdeploy-actions-v1', requestId: 'req-b-evil', action: 'lookup_clinics', payload: { city: 'Portland' } },
      'https://untrusted.example'
    );
    assert.strictEqual(rogueReplies.length, 0);
  });

  it('Origin C bridge filters verified shelters by beds, family policy, ADA, supports MCP, and blocks rogue origins', async () => {
    const bridge = loadBridgeHarness('origin-c-shelter-peer', 'http://localhost:8003');

    const [familyReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-c-1',
      action: 'lookup_shelters',
      payload: { city: 'Portland', family_household: true, language: 'Spanish' },
    });
    const matches = familyReply.msg.result.matches;
    assert.strictEqual(matches.length, 3);
    assert.match(matches[0].name, /Shepherd's Door/);
    assert.strictEqual(matches[0].eligible, true);
    const adultOnlyShelter = matches.find((m) => m.name.includes('Burnside Shelter'));
    assert.strictEqual(adultOnlyShelter.eligible, false);
    assert.match(adultOnlyShelter.eligibility_note, /Individual adults only/i);

    const [salemOpenReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-c-2',
      action: 'lookup_shelters',
      payload: { city: 'Salem OR' },
    });
    assert.strictEqual(salemOpenReply.msg.result.matches.length, 1);
    assert.match(salemOpenReply.msg.result.matches[0].name, /Simonka Place/);

    const [salemFullReply] = await bridge.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-c-3',
      action: 'lookup_shelters',
      payload: { city: 'Salem', include_full: true, ada_required: true },
    });
    assert.strictEqual(salemFullReply.msg.result.matches.length, 2);
    const waitlistedShelter = salemFullReply.msg.result.matches.find((s) => s.name.includes('Union Gospel Mission'));
    assert.strictEqual(waitlistedShelter.beds_available, 0);

    const [mcpShelterCall] = await bridge.dispatch({
      jsonrpc: '2.0',
      id: 'mcp-c-1',
      method: 'tools/call',
      params: { name: 'lookup_shelters', arguments: { city: 'la' } },
    });
    assert.strictEqual(mcpShelterCall.msg.result.isError, false);
    assert.strictEqual(mcpShelterCall.msg.result.structuredContent.matches[0].city, 'Los Angeles');

    const rogueReplies = await bridge.dispatch(
      { type: 'nsdeploy-actions-v1', requestId: 'req-c-evil', action: 'lookup_shelters', payload: { city: 'Portland' } },
      'https://untrusted.example'
    );
    assert.strictEqual(rogueReplies.length, 0);
  });

  it('Origin A blocks read_sly_data even over MCP JSON-RPC 2.0 tools/call', async () => {
    const bridgeA = loadBridgeHarness('origin-a-concierge', 'http://localhost:8001');
    const [mcpDeny] = await bridgeA.dispatch({
      jsonrpc: '2.0',
      id: 'mcp-a-sly',
      method: 'tools/call',
      params: { name: 'read_sly_data', arguments: {} },
    });
    assert.strictEqual(mcpDeny.msg.result.isError, true);
    assert.strictEqual(mcpDeny.msg.result.structuredContent.blocked, true);
    assert.match(mcpDeny.msg.result.content[0].text, /Access denied/i);
  });

  it('Origin B executes max_hop_depth=1 non-PII B→C lookup on Origin C and blocks depth recursion', async () => {
    const bridgeC = loadBridgeHarness('origin-c-shelter-peer', 'http://localhost:8003');
    let forwardedToC = null;

    const bridgeB = loadBridgeHarness('origin-b-clinic-peer', 'http://localhost:8002', {
      onIframePostMessage: async ({ src, msg, targetOrigin, senderOrigin }) => {
        assert.strictEqual(src, 'http://localhost:8003/bridge/action-bridge.html');
        assert.strictEqual(targetOrigin, 'http://localhost:8003');
        assert.strictEqual(senderOrigin, 'http://localhost:8002');
        forwardedToC = msg.payload;
        return await bridgeC.dispatch(msg, senderOrigin);
      },
    });

    const [reply] = await bridgeB.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-bc-hop',
      action: 'lookup_clinics',
      payload: {
        city: 'Portland',
        age: 34,
        uninsured: true,
        language: 'Spanish',
        ada_required: true,
        family_household: true,
      },
    });

    const hop = reply.msg.result.colocated_shelter_hop;
    assert.ok(hop && hop.performed === true);
    assert.strictEqual(hop.from_origin, 'http://localhost:8002');
    assert.strictEqual(hop.to_origin, 'http://localhost:8003');
    assert.strictEqual(hop.max_hop_depth, 1);
    assert.strictEqual(hop.hop_depth, 1);
    assert.deepStrictEqual(hop.forwarded_fields.sort(), ['ada_required', 'city', 'language']);
    assert.strictEqual(forwardedToC.age, undefined);
    assert.strictEqual(forwardedToC.uninsured, undefined);
    assert.strictEqual(forwardedToC.family_household, undefined);
    assert.ok(hop.shelters_found.some((s) => s.name.includes("Shepherd's Door")));
    assert.ok(reply.msg.result.matches[0].colocated_shelter);

    // Recursion guard: hop_depth >= 1 does not trigger another hop
    const [noRecurseReply] = await bridgeB.dispatch({
      type: 'nsdeploy-actions-v1',
      requestId: 'req-bc-depth1',
      action: 'lookup_clinics',
      payload: { city: 'Portland', hop_depth: 1 },
    });
    assert.strictEqual(noRecurseReply.msg.result.colocated_shelter_hop, null);

    // Origin C rejects hop_depth > 1 directly
    const [cRejectReply] = await bridgeC.dispatch(
      { type: 'nsdeploy-actions-v1', requestId: 'req-c-depth2', action: 'lookup_shelters', payload: { city: 'Portland', hop_depth: 2 } },
      'http://localhost:8002'
    );
    assert.match(cRejectReply.msg.result.error, /Max hop depth/i);
  });
});
