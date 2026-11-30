// runner.js – Agent network runner and tool table helper for AidMesh runtime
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

export function executeAgentNetwork(network) {
  return buildToolTable(network);
}
