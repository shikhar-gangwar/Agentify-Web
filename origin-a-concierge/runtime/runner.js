// runner.js – Declarative Neuro-SAN graph executor & tool table helper for AidMesh runtime
// Executes aidmesh_concierge.network.json declaratively starting from front_man with strict middleware guards.
// SPDX-License-Identifier: Apache-2.0

import { getRegisteredActions, invokeAction } from './engine.js';

export function buildToolTable(network = { agents: [] }) {
  const localActions = new Map(getRegisteredActions().map((a) => [a.name, a]));
  return (network.agents || []).map((agent) => ({
    name: agent.name,
    type: agent.type || 'agent',
    actions: (agent.actions || []).map((actionName) => ({
      name: actionName,
      registered: localActions.has(actionName),
    })),
  }));
}

export function loadDefaultActions() {
  return getRegisteredActions();
}

export async function executeActionStep(actionName, payload) {
  return await invokeAction(actionName, payload);
}

/**
 * Resolves a declarative execution plan from a Neuro-SAN network definition starting at front_man.
 */
export function buildExecutionPlan(network = { agents: [] }, frontManName = null) {
  const agents = Array.isArray(network?.agents) ? network.agents : [];
  const byName = new Map(agents.map((a) => [a.name, a]));
  const rootAgent = (frontManName && byName.get(frontManName))
    || agents.find((a) => a.type === 'frontend')
    || agents[0]
    || null;

  if (!rootAgent) {
    return {
      networkName: network?.name || 'unknown',
      frontMan: null,
      nodes: [],
      peerTools: [],
      middlewareChain: [],
    };
  }

  const visited = new Set();
  const nodes = [];
  const peerTools = [];

  function visit(agentName, depth = 0) {
    if (visited.has(agentName) || depth > 8) return;
    visited.add(agentName);
    const node = byName.get(agentName);
    if (!node) return;
    nodes.push({
      name: node.name,
      type: node.type || 'agent',
      middleware: Array.isArray(node.middleware) ? [...node.middleware] : [],
      actions: Array.isArray(node.actions) ? [...node.actions] : [],
      tools: Array.isArray(node.tools) ? [...node.tools] : [],
      depth,
    });
    for (const toolName of node.tools || []) {
      if (byName.has(toolName)) {
        visit(toolName, depth + 1);
      } else if (!peerTools.includes(toolName)) {
        peerTools.push(toolName);
      }
    }
  }

  visit(rootAgent.name);
  for (const agent of agents) {
    if (!visited.has(agent.name)) {
      visit(agent.name, 1);
    }
  }

  const middlewareChain = Array.from(
    new Set(nodes.flatMap((n) => n.middleware))
  );

  return {
    networkName: network?.name || 'aidmesh_concierge',
    frontMan: rootAgent.name,
    nodes,
    peerTools,
    middlewareChain,
  };
}

/**
 * Executes a declarative Neuro-SAN agent network.
 * When invoked with only `network` (no execution context), returns buildToolTable(network)
 * for backward compatibility; when passed an orchestration context, runs the full graph pipeline.
 */
export async function executeAgentNetwork(network, context = null) {
  if (!context || typeof context !== 'object' || typeof context.onConsent !== 'function') {
    return buildToolTable(network);
  }

  const {
    frontMan = 'intake_coordinator',
    allowedFields = [],
    overrideCriteria = null,
    selectTargets,
    onConsent,
    assertSanitized,
    recomputeDigest,
    onPeerQuery,
    onEvaluateRecovery,
    onSynthesize,
    onStep,
  } = context;

  const plan = buildExecutionPlan(network, frontMan);
  const toolTable = buildToolTable(network);
  const executionTrace = [];
  const emit = (stage, status, message, timeMs = null) => {
    executionTrace.push({ stage, status, message, timeMs });
    if (typeof onStep === 'function') {
      onStep(stage, status, message, timeMs);
    }
  };

  // Node 1: intake_coordinator (front_man) reads DOM intake into strict local sly_data
  const rootNode = plan.nodes.find((n) => n.name === plan.frontMan) || { actions: ['website_read_intake'] };
  const intakeAction = rootNode.actions.find((a) => a === 'website_read_intake') || 'website_read_intake';
  const tIntake = performance.now();
  emit('intake', 'active', 'Saving intake into isolated local sly_data...');
  const intakeMeta = await executeActionStep(intakeAction);
  emit(
    'intake',
    'done',
    `${intakeMeta.fieldCount} fields (${intakeMeta.privateFieldCount} private kept local)`,
    Math.round(performance.now() - tIntake)
  );

  // Node 2: privacy_gatekeeper middleware strips PII, verifies zero secrets, and computes canonical SHA-256
  const gateNode = plan.nodes.find((n) => n.type === 'middleware' || n.name === 'privacy_gatekeeper');
  const filterAction = gateNode?.actions?.find((a) => a === 'website_filter_fields') || 'website_filter_fields';
  const tFilter = performance.now();
  emit('filter', 'active', 'Allowlist filtering + assertNoSecrets + SHA-256...');
  const filterResult = await executeActionStep(filterAction, {
    allowedFields,
    ...(overrideCriteria ? { overrideCriteria } : {}),
  });
  const { sanitized, redactedKeys, sha256 } = filterResult;
  emit(
    'filter',
    'done',
    `Redacted [${redactedKeys.join(', ') || 'none'}] · ${sha256.slice(0, 8)}...`,
    Math.round(performance.now() - tFilter)
  );

  // Node 3: Resolve active peer links from graph tools[] matching query needs + consent_gate middleware
  const activePeerTools = plan.peerTools;
  const targets = typeof selectTargets === 'function'
    ? selectTargets({ sanitized, peerTools: activePeerTools })
    : [];

  emit('consent', 'active', 'Awaiting user approval...');
  const consent = await onConsent({
    targets,
    sanitized,
    redactedKeys,
    sha256,
    plan,
  });

  if (!consent?.approved) {
    emit('consent', 'error', 'Cancelled — zero bytes left browser');
    return {
      status: 'cancelled',
      plan,
      toolTable,
      executionTrace,
      intakeMeta,
      filterResult,
    };
  }

  if (typeof assertSanitized === 'function') {
    assertSanitized(consent.approvedPayload);
  }
  const activeDigest = consent.sha256
    || (typeof recomputeDigest === 'function' ? await recomputeDigest(consent.approvedPayload) : sha256);
  emit('consent', 'done', 'Approved cleanly');

  // Node 4: Concurrent cross-origin peer bridge queries (clinic_peer / shelter_peer)
  const tBridge = performance.now();
  emit('bridge', 'active', `Querying ${targets.length} peer bridge(s)...`);
  const peerResults = typeof onPeerQuery === 'function'
    ? await onPeerQuery({ targets, approvedPayload: consent.approvedPayload })
    : { clinics: [], shelters: [], hopInfo: null, peerErrors: [] };
  const bridgeMs = Math.round(performance.now() - tBridge);

  const clinics = peerResults.clinics || [];
  const shelters = peerResults.shelters || [];
  emit('bridge', 'done', `${clinics.length} clinic(s), ${shelters.length} shelter(s)`, bridgeMs);

  // Node 4b: Autonomous goal-oriented recovery proposal if strict filters yielded 0 open/eligible results
  let recoveryPlan = null;
  if (typeof onEvaluateRecovery === 'function') {
    const tRec = performance.now();
    recoveryPlan = await onEvaluateRecovery({
      query: consent.approvedPayload,
      clinics,
      shelters,
    });
    if (recoveryPlan?.needed) {
      emit(
        'recovery',
        'done',
        `Plan B (${recoveryPlan.strategy}): ${recoveryPlan.deltaLabel}`,
        Math.round(performance.now() - tRec)
      );
    }
  }

  // Node 5: match_synthesizer renders non-PII DOM cards and generates guidance
  const synthNode = plan.nodes.find((n) => n.type === 'synthesizer' || n.name === 'match_synthesizer');
  const renderAction = synthNode?.actions?.find((a) => a === 'website_render_matches') || 'website_render_matches';
  const combinedMatches = [...clinics, ...shelters];
  await executeActionStep(renderAction, {
    matches: combinedMatches,
    ...(context.lang ? { lang: context.lang } : {}),
  });

  const tSynth = performance.now();
  emit('synthesize', 'active', 'Synthesizing non-PII guidance...');
  const synthesis = typeof onSynthesize === 'function'
    ? await onSynthesize({
        query: consent.approvedPayload,
        clinics,
        shelters,
        combinedMatches,
        enforceNoPii: (synthNode?.middleware || []).includes('no_pii_llm_context'),
      })
    : null;
  emit(
    'synthesize',
    'done',
    `${synthesis?.mode === 'byok' ? 'Otari AI' : 'Zero-Key'} brief ready`,
    Math.round(performance.now() - tSynth)
  );

  return {
    status: 'completed',
    plan,
    toolTable,
    executionTrace,
    intakeMeta,
    filterResult,
    approvedPayload: consent.approvedPayload,
    digest: activeDigest,
    clinics,
    shelters,
    hopInfo: peerResults.hopInfo || null,
    peerErrors: peerResults.peerErrors || [],
    bridgeMs,
    recoveryPlan,
    synthesis,
  };
}
