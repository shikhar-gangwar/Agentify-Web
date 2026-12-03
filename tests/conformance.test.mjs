// conformance.test.mjs – AidMesh static artifact, runtime, i18n & privacy conformance tests
// Run with: node --test tests/conformance.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(__dirname, '..');

function readJSON(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf-8'));
}

function originPath(origin, ...segments) {
  return join(ROOT, origin, ...segments);
}

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

const ORIGINS = [
  {
    dir: 'origin-a-concierge',
    identity: 'aidmesh_concierge',
    networkFile: 'aidmesh_concierge.network.json',
  },
  {
    dir: 'origin-b-clinic-peer',
    identity: 'clinic_eligibility',
    networkFile: 'clinic_eligibility.network.json',
  },
  {
    dir: 'origin-c-shelter-peer',
    identity: 'shelter_availability',
    networkFile: 'shelter_availability.network.json',
  },
];

// ══════════════════════════════════════════════════════════════════
// 1. Required static files & spec fields
// ══════════════════════════════════════════════════════════════════
describe('Required static files', () => {
  for (const origin of ORIGINS) {
    describe(origin.dir, () => {
      it('.nojekyll exists', () => {
        assert.ok(
          existsSync(originPath(origin.dir, '.nojekyll')),
          `.nojekyll missing in ${origin.dir}`
        );
      });

      it('_headers configures CORS Access-Control-Allow-Origin: *', () => {
        const p = originPath(origin.dir, '_headers');
        assert.ok(existsSync(p), `_headers missing in ${origin.dir}`);
        const text = readFileSync(p, 'utf-8');
        assert.ok(text.includes('Access-Control-Allow-Origin: *'));
      });

      it('.well-known/nsdeploy.json exists and parses', () => {
        const p = originPath(origin.dir, '.well-known', 'nsdeploy.json');
        assert.ok(existsSync(p), `nsdeploy.json missing in ${origin.dir}`);
        const data = readJSON(p);
        assert.ok(data.schema_version, 'schema_version missing');
        assert.strictEqual(data.identity, origin.identity);
        assert.ok(Array.isArray(data.networks) && data.networks.length > 0);
      });

      it('.well-known/agent-manifest.json exists and matches /agent-manifest.json', () => {
        const rootManifest = readFileSync(originPath(origin.dir, 'agent-manifest.json'), 'utf-8');
        const wkPath = originPath(origin.dir, '.well-known', 'agent-manifest.json');
        assert.ok(existsSync(wkPath), `.well-known/agent-manifest.json missing in ${origin.dir}`);
        assert.strictEqual(readFileSync(wkPath, 'utf-8'), rootManifest);
      });

      it('.well-known/agent-card.json exists and satisfies A2A privacy metadata', () => {
        const cardPath = originPath(origin.dir, '.well-known', 'agent-card.json');
        assert.ok(existsSync(cardPath), `.well-known/agent-card.json missing in ${origin.dir}`);
        const card = readJSON(cardPath);
        assert.ok(card.name && card.url);
        assert.ok(Array.isArray(card.skills) && card.skills.length > 0);
        assert.strictEqual(card.privacy?.sly_data_isolation, 'strict');
        assert.strictEqual(card.privacy?.allow_external_leak, false);
      });

      it('favicon.svg exists', () => {
        assert.ok(existsSync(originPath(origin.dir, 'favicon.svg')), `favicon.svg missing in ${origin.dir}`);
      });

      it('agent-manifest.json exists and satisfies Open Agentic Web spec', () => {
        const p = originPath(origin.dir, 'agent-manifest.json');
        assert.ok(existsSync(p));
        const data = readJSON(p);
        assert.ok(data.name, 'name missing');
        assert.ok(data.front_man, 'front_man missing');
        assert.ok(data.network_definition_path, 'network_definition_path missing');
        assert.ok(Array.isArray(data.networks) && data.networks.length > 0, 'networks[] missing');
        assert.ok(data.llm_router?.endpoint, 'llm_router.endpoint missing');
        assert.ok(data.peer_policy, 'peer_policy missing');
        assert.ok(Array.isArray(data.allowed_peers), 'allowed_peers[] missing');
        assert.ok(data.actions?.bridge, 'actions.bridge missing');
        assert.ok(data.capabilities, 'capabilities missing');
        assert.strictEqual(data.sly_data_policy?.isolation_level, 'strict');
        assert.strictEqual(data.sly_data_policy?.allow_external_leak, false);
      });

      it('network.json exists and has data-only agents array', () => {
        const p = originPath(origin.dir, origin.networkFile);
        assert.ok(existsSync(p), `${origin.networkFile} missing`);
        const data = readJSON(p);
        assert.ok(Array.isArray(data.agents) && data.agents.length > 0);
        for (const agent of data.agents) {
          assert.ok(agent.name, 'agent.name missing');
          assert.ok(agent.function, `agent.function missing on ${agent.name}`);
          assert.ok(agent.instructions, `agent.instructions missing on ${agent.name}`);
          assert.ok(Array.isArray(agent.middleware), `agent.middleware missing on ${agent.name}`);
        }
      });

      it('links.json exists and parses as flat key->URL map', () => {
        const p = originPath(origin.dir, 'links.json');
        assert.ok(existsSync(p));
        const data = readJSON(p);
        assert.strictEqual(typeof data, 'object');
        assert.ok(!Array.isArray(data));
        for (const [k, url] of Object.entries(data)) {
          assert.doesNotThrow(() => new URL(url), `Invalid URL in links.json (${k}: ${url})`);
        }
      });

      it('bridge/action-bridge.html validates event.origin and uses nsdeploy-actions-v1', () => {
        const p = originPath(origin.dir, 'bridge', 'action-bridge.html');
        assert.ok(existsSync(p), `action-bridge.html missing in ${origin.dir}`);
        const html = readFileSync(p, 'utf-8');
        assert.ok(html.includes('event.origin'), 'bridge must validate event.origin');
        assert.ok(html.includes('nsdeploy-actions-v1'), 'bridge must handle nsdeploy-actions-v1');
        assert.ok(html.includes('nsdeploy-response'), 'bridge must post nsdeploy-response');
      });
    });
  }
});

// ══════════════════════════════════════════════════════════════════
// 2. JSON validity, zero dangling refs & origin URL consistency
// ══════════════════════════════════════════════════════════════════
describe('JSON validity, zero dangling refs & origin consistency', () => {
  for (const origin of ORIGINS) {
    it(`${origin.dir}: all JSON files parse cleanly`, () => {
      const files = walkFiles(originPath(origin.dir)).filter((f) => f.endsWith('.json'));
      assert.ok(files.length >= 4);
      for (const file of files) {
        assert.doesNotThrow(() => readJSON(file), `Invalid JSON in ${file}`);
      }
    });

    it(`${origin.dir}: front_man exists in network agents`, () => {
      const manifest = readJSON(originPath(origin.dir, 'agent-manifest.json'));
      const network = readJSON(originPath(origin.dir, origin.networkFile));
      const agentNames = network.agents.map((a) => a.name);
      assert.ok(agentNames.includes(manifest.front_man));
      for (const net of manifest.networks) {
        assert.ok(agentNames.includes(net.front_man));
      }
    });

    it(`${origin.dir}: nsdeploy.json networks[] exist on disk`, () => {
      const nsdeploy = readJSON(originPath(origin.dir, '.well-known', 'nsdeploy.json'));
      for (const net of nsdeploy.networks) {
        assert.ok(existsSync(originPath(origin.dir, net)));
      }
    });
  }

  it('configure-origins checkOriginConsistency passes across all 3 origins', async () => {
    const cfgUrl = pathToFileURL(join(ROOT, 'scripts', 'configure-origins.mjs')).href;
    const { checkOriginConsistency } = await import(cfgUrl);
    const result = checkOriginConsistency();
    assert.ok(result.originA && result.originB && result.originC);
  });

  it('Origin B and C manifests, links, and network declare max_hop_depth=1 multi-hop policy', () => {
    const manifestB = readJSON(originPath('origin-b-clinic-peer', 'agent-manifest.json'));
    const manifestC = readJSON(originPath('origin-c-shelter-peer', 'agent-manifest.json'));
    const linksB = readJSON(originPath('origin-b-clinic-peer', 'links.json'));
    const nsB = readJSON(originPath('origin-b-clinic-peer', '.well-known', 'nsdeploy.json'));
    const netB = readJSON(originPath('origin-b-clinic-peer', 'clinic_eligibility.network.json'));

    assert.strictEqual(manifestB.max_hop_depth, 1);
    assert.ok(manifestB.allowed_peers.includes(manifestC.brand.url));
    assert.ok(manifestC.allowed_peers.includes(manifestB.brand.url));
    assert.strictEqual(new URL(linksB.shelter_peer).origin, manifestC.brand.url);
    assert.ok(nsB.imports.includes(manifestC.brand.url));
    assert.ok((netB.agents[0].tools || []).includes('shelter_peer'));
  });
});

// ══════════════════════════════════════════════════════════════════
// 3. Privacy filter module & Origin A vendored parity
// ══════════════════════════════════════════════════════════════════
describe('private-filter module', () => {
  const pkgUrl = pathToFileURL(join(ROOT, 'packages', 'private-filter', 'index.mjs')).href;
  const originLibUrl = pathToFileURL(originPath('origin-a-concierge', 'lib', 'private-filter.mjs')).href;

  it('origin-a-concierge/lib/private-filter.mjs matches canonical package byte-for-byte', async () => {
    const a = readFileSync(join(ROOT, 'packages', 'private-filter', 'index.mjs'), 'utf-8');
    const b = readFileSync(originPath('origin-a-concierge', 'lib', 'private-filter.mjs'), 'utf-8');
    assert.strictEqual(b, a, 'Origin A vendored private-filter.mjs drifted from packages/private-filter/index.mjs');
    const vendoredMod = await import(originLibUrl);
    assert.strictEqual(typeof vendoredMod.filterWithAudit, 'function');
  });

  it('filterPayload keeps only allowed non-empty fields', async () => {
    const mod = await import(pkgUrl);
    const raw = { name: 'Jane', age: 30, ssn: '123-45-6789', city: 'Portland', notes: '' };
    const result = mod.filterPayload(raw, ['age', 'city', 'notes']);
    assert.deepStrictEqual(result, { age: 30, city: 'Portland' });
  });

  it('assertNoSecrets blocks secrets & allows sanitized queries', async () => {
    const mod = await import(pkgUrl);
    assert.throws(() => mod.assertNoSecrets({ key: 'sk-abc123456' }), mod.PrivacyViolationError);
    assert.throws(() => mod.assertNoSecrets({ email: 'jane@example.com' }), /secret/i);
    assert.doesNotThrow(() =>
      mod.assertNoSecrets({ city: 'New York', age: 34, needs: 'both', language: 'Spanish' })
    );
  });

  it('sha256Digest is 64-char hex and canonical regardless of key order', async () => {
    const mod = await import(pkgUrl);
    const d1 = await mod.sha256Digest({ a: 1, b: 2, nested: { y: 9, x: 8 } });
    const d2 = await mod.sha256Digest({ nested: { x: 8, y: 9 }, b: 2, a: 1 });
    assert.match(d1, /^[0-9a-f]{64}$/);
    assert.strictEqual(d1, d2);
  });
});

// ══════════════════════════════════════════════════════════════════
// 4. Runtime peer policy, i18n parity & bilingual synthesizer
// ══════════════════════════════════════════════════════════════════
describe('Runtime security, i18n parity & zero-key synthesizer', () => {
  it('_assertAllowedPeer permits allowlisted peers and blocks unknown origins', async () => {
    const engineUrl = pathToFileURL(originPath('origin-a-concierge', 'runtime', 'engine.js')).href;
    const { _assertAllowedPeer } = await import(engineUrl);
    const manifest = readJSON(originPath('origin-a-concierge', 'agent-manifest.json'));

    assert.strictEqual(
      _assertAllowedPeer('http://localhost:8002/clinic_eligibility', manifest),
      'http://localhost:8002'
    );
    assert.strictEqual(
      _assertAllowedPeer('http://localhost:8003/shelter_availability', manifest),
      'http://localhost:8003'
    );
    assert.throws(() => _assertAllowedPeer('https://untrusted.example.com/steal', manifest), /allowed_peers/);
  });

  it('i18n dictionary keeps matching EN and ES keys', async () => {
    const i18nUrl = pathToFileURL(originPath('origin-a-concierge', 'lib', 'i18n.mjs')).href;
    const { STRINGS, t } = await import(i18nUrl);
    const enKeys = Object.keys(STRINGS.en).sort();
    const esKeys = Object.keys(STRINGS.es).sort();
    assert.deepStrictEqual(esKeys, enKeys, 'ES translations missing or extra keys vs EN');
    assert.ok(t('es', 'consentApproveBtn').length > 0);
  });

  it('synthesizer operates deterministically in EN and ES with zero API key', async () => {
    const synthUrl = pathToFileURL(originPath('origin-a-concierge', 'lib', 'synthesizer.mjs')).href;
    const { synthesizeMatches } = await import(synthUrl);
    const clinics = readJSON(originPath('origin-b-clinic-peer', 'data', 'clinics.json')).slice(0, 1);
    const shelters = readJSON(originPath('origin-c-shelter-peer', 'data', 'shelters.json')).slice(0, 1);

    const outEn = await synthesizeMatches({
      query: { city: 'Portland', age: 34, needs: 'both', uninsured: true },
      clinics,
      shelters,
      lang: 'en',
      apiKey: '',
    });
    assert.strictEqual(outEn.mode, 'zero-key');
    assert.ok(outEn.headline.includes('Portland'));

    const outEs = await synthesizeMatches({
      query: { city: 'Portland', age: 34, needs: 'both', uninsured: true },
      clinics,
      shelters,
      lang: 'es',
      apiKey: '',
    });
    assert.strictEqual(outEs.mode, 'zero-key');
    assert.ok(outEs.headline.includes('Portland'));
  });

  it('agent-planner quarantines inline PII, parses EN/ES intents, and answers follow-ups without secrets', async () => {
    const plannerUrl = pathToFileURL(originPath('origin-a-concierge', 'lib', 'agent-planner.mjs')).href;
    const { quarantineInlinePii, parseNaturalIntent, answerFollowupQuestion } = await import(plannerUrl);

    const piiCheck = quarantineInlinePii(
      'My name is Elena Morales, call 503-555-0192 or elena@example.org in Portland age 34 uninsured family'
    );
    assert.strictEqual(piiCheck.quarantined.phone, '503-555-0192');
    assert.strictEqual(piiCheck.quarantined.email, 'elena@example.org');
    assert.ok(!piiCheck.redactedPrompt.includes('503-555-0192'));
    assert.ok(!piiCheck.redactedPrompt.includes('elena@example.org'));

    const parsed = await parseNaturalIntent(
      'Busco clínica gratis y refugio en Portland para familia en español, tengo 34 años, phone 503-555-0192',
      { lang: 'es' }
    );
    assert.strictEqual(parsed.slots.city, 'Portland');
    assert.strictEqual(parsed.slots.needs, 'both');
    assert.strictEqual(parsed.slots.language, 'Spanish');
    assert.strictEqual(parsed.slots.family_household, true);
    assert.strictEqual(parsed.slots.age, 34);
    assert.strictEqual(parsed.quarantined.phone, '503-555-0192');

    const clinics = readJSON(originPath('origin-b-clinic-peer', 'data', 'clinics.json')).slice(0, 1);
    const shelters = readJSON(originPath('origin-c-shelter-peer', 'data', 'shelters.json')).slice(0, 1);
    const qa = await answerFollowupQuestion('Which option accepts walk-ins?', {
      query: parsed.slots,
      clinics,
      shelters,
      lang: 'en',
    });
    assert.strictEqual(qa.mode, 'zero-key');
    assert.ok(qa.answer.includes(clinics[0].name));

    // Regression checks for multiple inline PII, non-name descriptors, Unicode boundaries (bebé, 中文), and false age units
    const multiPii = quarantineInlinePii(
      'I am a single mom with two kids, call 503-555-0192 or 503-555-0199, email a@b.org or c@d.org, ID 123-45-6789'
    );
    assert.strictEqual(multiPii.quarantined.name, undefined);
    assert.ok(!multiPii.redactedPrompt.includes('503-555-0199'));
    assert.ok(!multiPii.redactedPrompt.includes('c@d.org'));
    assert.ok(!multiPii.redactedPrompt.includes('123-45-6789'));

    const edgeParse = await parseNaturalIntent(
      'I am a single mom with un bebé in Portland needing 中文 support, I am 2 blocks away',
      { lang: 'en' }
    );
    assert.strictEqual(edgeParse.quarantined.name, undefined);
    assert.strictEqual(edgeParse.slots.city, 'Portland');
    assert.strictEqual(edgeParse.slots.age, undefined);
    assert.strictEqual(edgeParse.slots.family_household, true);
    assert.strictEqual(edgeParse.slots.language, 'Mandarin');

    const langSelfParse = await parseNaturalIntent('I am Spanish in Portland seeking a clinic', { lang: 'en' });
    assert.strictEqual(langSelfParse.quarantined.name, undefined);
    assert.strictEqual(langSelfParse.slots.language, 'Spanish');
    assert.strictEqual(langSelfParse.slots.city, 'Portland');

    // Regression checks for lowercase self-introduced name, street address, DOB, and SF/LA parsing
    const sensitiveCase = quarantineInlinePii(
      'i am maria gonzalez, born 04/12/1992, at 727 W Burnside St Apt 3B, call +52 55 1234 5678 in sf needing clinic'
    );
    assert.strictEqual(sensitiveCase.quarantined.name, 'maria gonzalez');
    assert.ok(sensitiveCase.quarantined.private_notes.includes('04/12/1992'));
    assert.ok(sensitiveCase.quarantined.private_notes.includes('727 W Burnside St'));
    assert.ok(!sensitiveCase.redactedPrompt.includes('maria gonzalez'));
    assert.ok(!sensitiveCase.redactedPrompt.includes('04/12/1992'));
    assert.ok(!sensitiveCase.redactedPrompt.includes('727 W Burnside St'));
    assert.ok(!sensitiveCase.redactedPrompt.includes('1234 5678'));

    const sfParse = await parseNaturalIntent('Urgent medical clinic in sf needing Spanish support', { lang: 'en' });
    assert.strictEqual(sfParse.slots.city, 'San Francisco');
    assert.strictEqual(sfParse.slots.language, 'Spanish');

    const laParse = await parseNaturalIntent('Emergency shelter in Los Angeles for family', { lang: 'en' });
    assert.strictEqual(laParse.slots.city, 'Los Angeles');
    assert.strictEqual(laParse.slots.family_household, true);

    const chicagoClinics = readJSON(originPath('origin-b-clinic-peer', 'data', 'clinics.json')).filter((c) => c.city === 'Chicago');
    const filteredQa = await answerFollowupQuestion('Which clinic speaks Spanish and what transit goes there?', {
      query: { city: 'Chicago' },
      clinics: chicagoClinics,
      shelters,
      lang: 'en',
    });
    assert.ok(filteredQa.answer.includes('Esperanza Health Centers'));
    assert.ok(!filteredQa.answer.includes('Howard Brown Health'));
  });

  it('all three action-bridge.html files expose ping, get_capabilities, discover_network, and MCP tools/list', () => {
    for (const origin of ORIGINS) {
      const bridgeHtml = readFileSync(originPath(origin.dir, 'bridge', 'action-bridge.html'), 'utf-8');
      assert.ok(bridgeHtml.includes('ping:'), `${origin.dir} bridge missing ping`);
      assert.ok(bridgeHtml.includes('get_capabilities:'), `${origin.dir} bridge missing get_capabilities`);
      assert.ok(bridgeHtml.includes('discover_network:'), `${origin.dir} bridge missing discover_network`);
      assert.ok(bridgeHtml.includes("'tools/list'"), `${origin.dir} bridge missing MCP tools/list`);
      assert.ok(bridgeHtml.includes("'tools/call'"), `${origin.dir} bridge missing MCP tools/call`);
    }
  });

  it('Origin A manifest modules match aidmesh_concierge.network.json declared website_* actions', () => {
    const manifest = readJSON(originPath('origin-a-concierge', 'agent-manifest.json'));
    const network = readJSON(originPath('origin-a-concierge', 'aidmesh_concierge.network.json'));
    const manifestMods = new Set((manifest.actions?.modules || []).map((m) => m.name));
    const networkActions = new Set(network.agents.flatMap((a) => a.actions || []));
    for (const act of networkActions) {
      assert.ok(manifestMods.has(act), `Network action ${act} missing from manifest.actions.modules`);
    }
    assert.ok(manifestMods.has('website_parse_intent'));
    assert.ok(manifestMods.has('website_answer_followup'));
  });
});

// ══════════════════════════════════════════════════════════════════
// 5. Multi-city data, HTML preload/manifest tags, & secret hygiene
// ══════════════════════════════════════════════════════════════════
describe('Multi-city data, HTML links & static secret hygiene', () => {
  it('clinics.json and shelters.json cover 8 verified cities with OpenReferral HSDS metadata and zero fake 555 contacts', () => {
    const clinics = readJSON(originPath('origin-b-clinic-peer', 'data', 'clinics.json'));
    const shelters = readJSON(originPath('origin-c-shelter-peer', 'data', 'shelters.json'));
    assert.ok(Array.isArray(clinics) && clinics.length >= 13);
    assert.ok(Array.isArray(shelters) && shelters.length >= 15);

    const expectedCities = [
      'Portland',
      'Salem',
      'Seattle',
      'New York',
      'Austin',
      'Chicago',
      'San Francisco',
      'Los Angeles',
    ];
    const clinicCities = new Set(clinics.map((c) => c.city));
    const shelterCities = new Set(shelters.map((s) => s.city));

    for (const city of expectedCities) {
      assert.ok(clinicCities.has(city), `clinics.json missing city: ${city}`);
      assert.ok(shelterCities.has(city), `shelters.json missing city: ${city}`);
    }
    for (const c of clinics) {
      assert.strictEqual(c.data_standard, 'OpenReferral HSDS v3');
      assert.strictEqual(typeof c.ada_accessible, 'boolean');
      assert.ok(Array.isArray(c.languages) && c.languages.length > 0);
      assert.ok(c.transit);
      assert.ok(!String(c.contact || '').includes('555-'), `Fake 555 number in clinic ${c.id}`);
      assert.doesNotThrow(() => new URL(c.verified_source));
    }
    for (const s of shelters) {
      assert.strictEqual(s.data_standard, 'OpenReferral HSDS v3');
      assert.strictEqual(typeof s.ada_accessible, 'boolean');
      assert.ok(Array.isArray(s.languages) && s.languages.length > 0);
      assert.ok(s.transit);
      assert.ok(!String(s.contact || '').includes('555-'), `Fake 555 number in shelter ${s.id}`);
      assert.doesNotThrow(() => new URL(s.verified_source));
    }
  });

  it('origin-a-concierge/index.html modulepreload targets all exist on disk', () => {
    const html = readFileSync(originPath('origin-a-concierge', 'index.html'), 'utf-8');
    const matches = [...html.matchAll(/rel="modulepreload"\s+href="([^"]+)"/g)];
    assert.ok(matches.length >= 5, 'Expected modulepreload tags for low-latency script loading');
    for (const [, href] of matches) {
      assert.ok(existsSync(originPath('origin-a-concierge', href)), `modulepreload target missing: ${href}`);
    }
  });

  for (const origin of ORIGINS) {
    it(`${origin.dir}/index.html has <link rel="agent-manifest">`, () => {
      const html = readFileSync(originPath(origin.dir, 'index.html'), 'utf-8');
      assert.ok(html.includes('rel="agent-manifest"'));
    });

    it(`${origin.dir} contains zero hardcoded live API keys`, () => {
      const files = walkFiles(originPath(origin.dir));
      for (const f of files) {
        const text = readFileSync(f, 'utf-8');
        assert.ok(!/\bsk-[A-Za-z0-9]{16,}/.test(text), `Possible sk- key found in ${f}`);
        assert.ok(!/\botari_[A-Za-z0-9]{16,}/.test(text), `Possible otari_ key found in ${f}`);
      }
    });
  }
});
