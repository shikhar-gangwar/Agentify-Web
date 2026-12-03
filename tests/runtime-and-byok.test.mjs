// runtime-and-byok.test.mjs – Tests capability routing, runner.js, Otari SSE streaming & BYOK zero-PII guarantees
// Run with: node --test tests/runtime-and-byok.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(__dirname, '..');

describe('Capability routing, runner.js & BYOK streaming/fallback', () => {
  it('resolvePeerAction resolves bridgeCapabilities first and manifest actions second', async () => {
    const engineUrl = pathToFileURL(join(ROOT, 'origin-a-concierge', 'runtime', 'engine.js')).href;
    const { resolvePeerAction } = await import(engineUrl);

    assert.strictEqual(
      resolvePeerAction({
        bridgeCapabilities: { actions: ['ping', 'get_capabilities', 'discover_network', 'lookup_clinics'] },
      }),
      'lookup_clinics'
    );

    assert.strictEqual(
      resolvePeerAction({
        manifest: { actions: { modules: [{ name: 'lookup_shelters' }] } },
      }),
      'lookup_shelters'
    );

    assert.strictEqual(
      resolvePeerAction(
        { bridgeCapabilities: { actions: ['ping', 'read_sly_data'] } },
        ['lookup_clinics']
      ),
      'lookup_clinics'
    );
  });

  it('runner.js buildToolTable & executeActionStep wire network actions cleanly', async () => {
    const engineUrl = pathToFileURL(join(ROOT, 'origin-a-concierge', 'runtime', 'engine.js')).href;
    const runnerUrl = pathToFileURL(join(ROOT, 'origin-a-concierge', 'runtime', 'runner.js')).href;
    const { registerAction } = await import(engineUrl);
    const { buildToolTable, executeActionStep } = await import(runnerUrl);

    const network = JSON.parse(
      readFileSync(join(ROOT, 'origin-a-concierge', 'aidmesh_concierge.network.json'), 'utf-8')
    );

    registerAction('website_parse_intent', async ({ prompt }) => ({ parsed: prompt }));
    const table = buildToolTable(network);
    const intakeRow = table.find((a) => a.name === 'intake_coordinator');
    assert.ok(intakeRow);
    const parseTool = intakeRow.actions.find((a) => a.name === 'website_parse_intent');
    assert.strictEqual(parseTool.registered, true);

    const out = await executeActionStep('website_parse_intent', { prompt: 'Portland' });
    assert.deepStrictEqual(out, { parsed: 'Portland' });
  });

  it('synthesizer supports SSE streaming BYOK and falls back cleanly on HTTP errors', async () => {
    const synthUrl = pathToFileURL(join(ROOT, 'origin-a-concierge', 'lib', 'synthesizer.mjs')).href;
    const { synthesizeMatches } = await import(synthUrl);

    const origFetch = globalThis.fetch;
    try {
      const encoder = new TextEncoder();
      const chunks = [
        'data: {"choices":[{"delta":{"content":"- Call Old Town Clinic at 8am\\n"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"- Contact Shepherd\'s Door family shelter"}}]}\n\n',
        'data: [DONE]\n\n',
      ];
      let capturedBody = null;
      globalThis.fetch = async (_url, init) => {
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'text/event-stream' }),
          body: new ReadableStream({
            start(controller) {
              for (const c of chunks) controller.enqueue(encoder.encode(c));
              controller.close();
            },
          }),
        };
      };

      const progressUpdates = [];
      const streamedOut = await synthesizeMatches({
        query: { city: 'Portland', age: 34, needs: 'both' },
        clinics: [{ name: 'Old Town Clinic (Central City Concern)', city: 'Portland', eligible: true, hours: '8am-5pm' }],
        shelters: [{ name: "Portland Rescue Mission — Shepherd's Door (Women & Children)", city: 'Portland', eligible: true, beds_available: 6, hours: '24/7' }],
        lang: 'en',
        apiKey: 'otari_test_stream_token',
        model: 'openai:gpt-4o-mini',
        onToken: (_text, lines) => progressUpdates.push(lines.length),
      });

      assert.strictEqual(capturedBody.stream, true);
      assert.strictEqual(streamedOut.mode, 'byok');
      assert.strictEqual(streamedOut.streamed, true);
      assert.strictEqual(streamedOut.highlights.length, 2);
      assert.ok(progressUpdates.length >= 2);

      // Verify HTTP 401 graceful fallback
      globalThis.fetch = async () => ({ ok: false, status: 401 });
      const fallbackOut = await synthesizeMatches({
        query: { city: 'Portland', needs: 'both' },
        clinics: [{ name: 'Old Town Clinic (Central City Concern)', city: 'Portland', eligible: true, hours: '8am-5pm' }],
        shelters: [],
        apiKey: 'otari_invalid_key',
      });
      assert.strictEqual(fallbackOut.mode, 'byok-fallback');
      assert.match(fallbackOut.warning, /HTTP 401/);
      assert.ok(fallbackOut.highlights.length >= 1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('agent-planner strips PII before BYOK fetch and falls back cleanly on endpoint error', async () => {
    const plannerUrl = pathToFileURL(join(ROOT, 'origin-a-concierge', 'lib', 'agent-planner.mjs')).href;
    const { parseNaturalIntent, answerFollowupQuestion } = await import(plannerUrl);

    const origFetch = globalThis.fetch;
    try {
      let sentBody = '';
      globalThis.fetch = async (_url, init) => {
        sentBody = init.body;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    city: 'Portland',
                    age: 34,
                    needs: 'both',
                    language: 'Spanish',
                    uninsured: true,
                    family_household: true,
                    ada_required: false,
                  }),
                },
              },
            ],
          }),
        };
      };

      const parsed = await parseNaturalIntent(
        'My name is Elena Morales in Portland age 34, call 503-555-0192 or elena@example.org, SSN 123-45-6789, Spanish family',
        { apiKey: 'otari_valid_mock_key', model: 'openai:gpt-4o-mini' }
      );
      assert.strictEqual(parsed.mode, 'byok');
      assert.strictEqual(parsed.quarantined.phone, '503-555-0192');
      assert.strictEqual(parsed.quarantined.email, 'elena@example.org');
      assert.strictEqual(parsed.quarantined.ssn_or_id, '123-45-6789');
      assert.ok(!sentBody.includes('Elena Morales'));
      assert.ok(!sentBody.includes('503-555-0192'));
      assert.ok(!sentBody.includes('elena@example.org'));
      assert.ok(!sentBody.includes('123-45-6789'));

      globalThis.fetch = async () => ({ ok: false, status: 503 });
      const qa = await answerFollowupQuestion('Walk-ins?', {
        clinics: [{ name: 'Outside In Community Health Clinic', hours: '8:30am-5pm', walk_in: true, contact: '(503) 535-3860' }],
        shelters: [],
        apiKey: 'otari_mock_key',
      });
      assert.strictEqual(qa.mode, 'zero-key');
      assert.match(qa.warning, /HTTP 503/);
      assert.ok(qa.answer.includes('Outside In Community Health Clinic'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('executeAgentNetwork traverses declarative Neuro-SAN graph and enforces consent gate', async () => {
    const engineUrl = pathToFileURL(join(ROOT, 'origin-a-concierge', 'runtime', 'engine.js')).href;
    const runnerUrl = pathToFileURL(join(ROOT, 'origin-a-concierge', 'runtime', 'runner.js')).href;
    const { registerAction } = await import(engineUrl);
    const { buildExecutionPlan, executeAgentNetwork } = await import(runnerUrl);

    const network = JSON.parse(
      readFileSync(join(ROOT, 'origin-a-concierge', 'aidmesh_concierge.network.json'), 'utf-8')
    );

    const plan = buildExecutionPlan(network, 'intake_coordinator');
    assert.strictEqual(plan.frontMan, 'intake_coordinator');
    assert.deepStrictEqual(plan.nodes.map((n) => n.name), ['intake_coordinator', 'privacy_gatekeeper', 'match_synthesizer']);
    assert.deepStrictEqual(plan.peerTools, ['clinic_peer', 'shelter_peer']);

    let renderedCount = 0;
    registerAction('website_read_intake', () => ({ stored: true, fieldCount: 4, privateFieldCount: 2 }));
    registerAction('website_filter_fields', async () => ({
      sanitized: { city: 'Portland', needs: 'both' },
      redactedKeys: ['name', 'phone'],
      sha256: 'abc1234567890def',
    }));
    registerAction('website_render_matches', ({ matches = [] }) => {
      renderedCount = matches.length;
      return { rendered: matches.length };
    });

    const cancelled = await executeAgentNetwork(network, {
      onConsent: async () => ({ approved: false }),
      onPeerQuery: () => {
        throw new Error('Peers should never be queried when consent is denied');
      },
    });
    assert.strictEqual(cancelled.status, 'cancelled');

    const completed = await executeAgentNetwork(network, {
      selectTargets: () => [{ key: 'clinic_peer', origin: 'http://localhost:8002', action: 'lookup_clinics' }],
      onConsent: async ({ sha256 }) => ({
        approved: true,
        approvedPayload: { city: 'Portland', needs: 'both' },
        sha256,
      }),
      onPeerQuery: async () => ({
        clinics: [{ name: 'Old Town Clinic (Central City Concern)', city: 'Portland' }],
        shelters: [],
      }),
      onSynthesize: async ({ enforceNoPii }) => {
        assert.strictEqual(enforceNoPii, true);
        return { mode: 'zero-key', headline: '1 Match' };
      },
    });
    assert.strictEqual(completed.status, 'completed');
    assert.strictEqual(renderedCount, 1);
    assert.strictEqual(completed.executionTrace.some((t) => t.stage === 'synthesize' && t.status === 'done'), true);
  });

  it('registerWebMcpTools registers safe non-PII schemas with navigator.modelContext', async () => {
    const engineUrl = pathToFileURL(join(ROOT, 'origin-a-concierge', 'runtime', 'engine.js')).href;
    const { registerWebMcpTools, getRegisteredWebMcpTools } = await import(engineUrl);

    const registered = [];
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { modelContext: { registerTool: (tool) => registered.push(tool) } },
    });
    try {
      const out = registerWebMcpTools({
        getMeshStatus: () => ({ origin: 'http://localhost:8001', sly_data_isolation: 'strict' }),
      });
      assert.strictEqual(out.nativeRegistered, true);
      assert.strictEqual(out.registeredCount, 3);
      assert.strictEqual(registered.length, 3);
      assert.ok(getRegisteredWebMcpTools().some((t) => t.name === 'aidmesh_find_support'));
      const statusTool = registered.find((t) => t.name === 'aidmesh_mesh_status');
      const status = await statusTool.execute();
      assert.strictEqual(status.sly_data_isolation, 'strict');
    } finally {
      if (desc) Object.defineProperty(globalThis, 'navigator', desc);
    }
  });
});
