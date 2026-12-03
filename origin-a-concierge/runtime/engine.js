// engine.js – Core Agentic Web runtime engine for AidMesh
// SPDX-License-Identifier: Apache-2.0

const actionRegistry = new Map();
const slyMemoryStore = new Map();
const runtimeState = {
  origin: null,
  manifest: null,
  network: null,
  links: {},
  initialized: false,
};

const SLY_STORAGE_PREFIX = 'aidmesh_sly:';

export function _normalizeOrigin(urlOrOrigin) {
  if (!urlOrOrigin || typeof urlOrOrigin !== 'string') {
    throw new Error('Invalid peer URL or origin');
  }
  const parsed = new URL(urlOrOrigin);
  return parsed.origin;
}

/**
 * Enforces agent-manifest allowed_peers / peer_policy before any iframe or peer call.
 */
export function _assertAllowedPeer(peerUrlOrOrigin, manifest = runtimeState.manifest) {
  const peerOrigin = _normalizeOrigin(peerUrlOrOrigin);
  if (!manifest) {
    throw new Error('Agent manifest is not loaded; peer access denied');
  }
  if (manifest.peer_policy === 'open') {
    return peerOrigin;
  }
  const allowed = Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers : [];
  const normalizedAllowed = allowed.map((entry) => {
    try {
      return _normalizeOrigin(entry);
    } catch {
      return entry;
    }
  });
  if (!normalizedAllowed.includes(peerOrigin)) {
    throw new Error(`Peer origin "${peerOrigin}" is not in allowed_peers`);
  }
  return peerOrigin;
}

/**
 * sly_data isolated store — stays strictly inside browser sessionStorage/memory
 * and never enters LLM context or outbound peer requests.
 */
export function setSlyData(key, value) {
  slyMemoryStore.set(key, value);
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.setItem(`${SLY_STORAGE_PREFIX}${key}`, JSON.stringify(value));
  }
}

export function getSlyData(key, fallback = null) {
  if (slyMemoryStore.has(key)) {
    return slyMemoryStore.get(key);
  }
  if (typeof sessionStorage !== 'undefined') {
    const raw = sessionStorage.getItem(`${SLY_STORAGE_PREFIX}${key}`);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        slyMemoryStore.set(key, parsed);
        return parsed;
      } catch {
        return fallback;
      }
    }
  }
  return fallback;
}

export function clearSlyData(key) {
  if (key) {
    slyMemoryStore.delete(key);
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(`${SLY_STORAGE_PREFIX}${key}`);
    }
    return;
  }
  slyMemoryStore.clear();
  if (typeof sessionStorage !== 'undefined') {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const storageKey = sessionStorage.key(i);
      if (storageKey && storageKey.startsWith(SLY_STORAGE_PREFIX)) {
        sessionStorage.removeItem(storageKey);
      }
    }
  }
}

export function initRuntime(config = {}) {
  runtimeState.origin = config.origin || (typeof window !== 'undefined' ? window.location.origin : 'localhost');
  runtimeState.initialized = true;
  if (typeof window !== 'undefined') {
    window.registeredActions = window.registeredActions || {};
  }
  return { ...runtimeState };
}

export async function loadAgentArtifacts({
  manifestPath = '/agent-manifest.json',
  linksPath = '/links.json',
} = {}) {
  const [manifestRes, linksRes] = await Promise.all([
    fetch(manifestPath),
    fetch(linksPath).catch(() => null),
  ]);
  if (!manifestRes.ok) {
    throw new Error(`Failed to fetch manifest (${manifestRes.status})`);
  }
  const manifest = await manifestRes.json();
  runtimeState.manifest = manifest;

  if (linksRes && linksRes.ok) {
    runtimeState.links = await linksRes.json();
  }

  if (manifest.network_definition_path) {
    const netPath = manifest.network_definition_path.startsWith('/')
      ? manifest.network_definition_path
      : `/${manifest.network_definition_path}`;
    const netRes = await fetch(netPath).catch(() => null);
    if (netRes && netRes.ok) {
      runtimeState.network = await netRes.json();
    }
  }

  return {
    manifest: runtimeState.manifest,
    network: runtimeState.network,
    links: runtimeState.links,
  };
}

/**
 * Discovers peer manifests and nsdeploy descriptors over CORS for configured links.json peers.
 */
export async function discoverPeers(manifest = runtimeState.manifest, links = runtimeState.links) {
  const entries = Object.entries(links || {});
  return Promise.all(
    entries.map(async ([linkKey, linkUrl]) => {
      let peerOrigin;
      try {
        peerOrigin = _assertAllowedPeer(linkUrl, manifest);
      } catch (err) {
        return {
          key: linkKey,
          linkUrl,
          origin: null,
          online: false,
          allowed: false,
          error: err.message,
        };
      }

      try {
        const [nsRes, mfRes, lkRes] = await Promise.all([
          fetch(`${peerOrigin}/.well-known/nsdeploy.json`),
          fetch(`${peerOrigin}/agent-manifest.json`),
          fetch(`${peerOrigin}/links.json`).catch(() => null),
        ]);
        if (!nsRes.ok || !mfRes.ok) {
          throw new Error(`Discovery HTTP ${nsRes.status}/${mfRes.status}`);
        }
        const [nsdeploy, peerManifest, peerLinks] = await Promise.all([
          nsRes.json(),
          mfRes.json(),
          lkRes && lkRes.ok ? lkRes.json().catch(() => ({})) : Promise.resolve({}),
        ]);
        const bridgeRel = peerManifest?.actions?.bridge || 'bridge/action-bridge.html';
        const bridgeUrl = new URL(bridgeRel, `${peerOrigin}/`).href;
        return {
          key: linkKey,
          linkUrl,
          origin: peerOrigin,
          online: true,
          allowed: true,
          nsdeploy,
          manifest: peerManifest,
          links: peerLinks,
          bridgeUrl,
        };
      } catch (err) {
        return {
          key: linkKey,
          linkUrl,
          origin: peerOrigin,
          online: false,
          allowed: true,
          bridgeUrl: `${peerOrigin}/bridge/action-bridge.html`,
          error: err.message,
        };
      }
    })
  );
}

/**
 * Registers a deterministic website_* action (supports plain fn or { description, parameters, handler }).
 */
export function registerAction(name, fnOrSpec) {
  const spec = typeof fnOrSpec === 'function'
    ? { name, description: '', parameters: {}, handler: fnOrSpec }
    : { name, description: fnOrSpec.description || '', parameters: fnOrSpec.parameters || {}, handler: fnOrSpec.handler };
  actionRegistry.set(name, spec);
  if (typeof window !== 'undefined') {
    window.registeredActions = window.registeredActions || {};
    window.registeredActions[name] = spec.handler;
  }
  return spec;
}

export async function invokeAction(name, payload) {
  const spec = actionRegistry.get(name);
  if (!spec || typeof spec.handler !== 'function') {
    throw new Error(`Action not found: ${name}`);
  }
  return await spec.handler(payload);
}

export function getRegisteredActions() {
  return Array.from(actionRegistry.values()).map(({ name, description, parameters }) => ({
    name,
    description,
    parameters,
  }));
}

export function resolvePeerAction(peer, preferredActions = []) {
  const bridgeActs = Array.isArray(peer?.bridgeCapabilities?.actions)
    ? peer.bridgeCapabilities.actions
    : [];
  const manifestActs = Array.isArray(peer?.manifest?.actions?.modules)
    ? peer.manifest.actions.modules.map((m) => m?.name).filter(Boolean)
    : [];
  const candidates = [...new Set([...bridgeActs, ...manifestActs])].filter(
    (name) => !['ping', 'get_capabilities', 'discover_network', 'read_sly_data', 'tools/list', 'tools/call'].includes(name)
  );

  for (const preferred of preferredActions) {
    if (candidates.includes(preferred)) return preferred;
  }
  return candidates[0] || preferredActions[0] || null;
}

const webMcpRegistry = [];

/**
 * Registers safe, non-PII WebMCP (navigator.modelContext) tools when supported by the browser,
 * keeping a local diagnostic list so UI & tests can inspect tool schemas cleanly.
 */
export function registerWebMcpTools({
  invokeSearch = null,
  invokeFollowup = null,
  getMeshStatus = null,
} = {}) {
  const tools = [
    {
      name: 'aidmesh_find_support',
      description: 'Search independent free clinic and emergency shelter peers using explicit non-PII criteria and interactive Consent Card verification.',
      inputSchema: {
        type: 'object',
        properties: {
          city: { type: 'string', description: 'City name (e.g., Portland, Seattle, Austin, Chicago, New York, Salem, San Francisco, Los Angeles)' },
          needs: { type: 'string', enum: ['both', 'clinic', 'shelter'] },
          age: { type: 'number', minimum: 0, maximum: 120 },
          language: { type: 'string' },
          uninsured: { type: 'boolean' },
          family_household: { type: 'boolean' },
          ada_required: { type: 'boolean' },
        },
        required: ['city'],
        additionalProperties: false,
      },
      execute: async (input = {}) => (
        typeof invokeSearch === 'function'
          ? await invokeSearch(input)
          : { status: 'ready', message: 'Use Consent Card flow to query peers.' }
      ),
    },
    {
      name: 'aidmesh_ask_followup',
      description: 'Ask a follow-up question strictly over sanitized public clinic and shelter matches.',
      inputSchema: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          lang: { type: 'string', enum: ['en', 'es'] },
        },
        required: ['question'],
        additionalProperties: false,
      },
      execute: async (input = {}) => (
        typeof invokeFollowup === 'function'
          ? await invokeFollowup(input)
          : await invokeAction('website_answer_followup', input)
      ),
    },
    {
      name: 'aidmesh_mesh_status',
      description: 'Inspect connected cross-origin Open Agentic Web peer status and strict sly_data isolation policy (never exposes private intake or API keys).',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      execute: async () => (
        typeof getMeshStatus === 'function'
          ? await getMeshStatus()
          : { origin: runtimeState.origin, identity: runtimeState.manifest?.name || 'aidmesh_concierge', sly_data_isolation: 'strict' }
      ),
    },
  ];

  webMcpRegistry.length = 0;
  webMcpRegistry.push(...tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })));

  let nativeRegistered = false;
  const mc = typeof navigator !== 'undefined' ? navigator.modelContext : null;
  if (mc) {
    try {
      if (typeof mc.provideContext === 'function') {
        mc.provideContext({ tools });
        nativeRegistered = true;
      } else if (typeof mc.registerTool === 'function') {
        tools.forEach((tool) => mc.registerTool(tool));
        nativeRegistered = true;
      }
    } catch (err) {
      console.warn('WebMCP registration skipped:', err?.message || err);
    }
  }

  return { registeredCount: tools.length, nativeRegistered, tools: [...webMcpRegistry] };
}

export function getRegisteredWebMcpTools() {
  return [...webMcpRegistry];
}

export function getRuntimeState() {
  return {
    origin: runtimeState.origin,
    manifest: runtimeState.manifest,
    network: runtimeState.network,
    links: runtimeState.links,
    initialized: runtimeState.initialized,
    webMcpTools: [...webMcpRegistry],
  };
}
