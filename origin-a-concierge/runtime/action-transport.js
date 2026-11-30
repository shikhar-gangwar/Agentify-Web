// action-transport.js – Cross-origin hidden iframe + postMessage transport
// Protocol: nsdeploy-actions-v1 / nsdeploy-response
// SPDX-License-Identifier: Apache-2.0

const iframePool = new Map();

function createRequestId() {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

/**
 * Creates or reuses a hidden iframe pointed at a peer origin's bridge/action-bridge.html.
 */
export function ensureBridgeFrame(bridgeUrl, { timeoutMs = 8000 } = {}) {
  const existing = iframePool.get(bridgeUrl);
  if (existing && existing.iframe.isConnected) {
    return existing.readyPromise;
  }

  const iframe = document.createElement('iframe');
  iframe.src = bridgeUrl;
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('tabindex', '-1');
  iframe.title = `AidMesh action bridge (${new URL(bridgeUrl).origin})`;
  iframe.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden;pointer-events:none;';

  const readyPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      iframe.remove();
      iframePool.delete(bridgeUrl);
      reject(new Error(`Timed out loading bridge: ${bridgeUrl}`));
    }, timeoutMs);

    iframe.addEventListener('load', () => {
      clearTimeout(timer);
      resolve(iframe);
    }, { once: true });

    iframe.addEventListener('error', () => {
      clearTimeout(timer);
      iframe.remove();
      iframePool.delete(bridgeUrl);
      reject(new Error(`Failed to load bridge: ${bridgeUrl}`));
    }, { once: true });
  });

  iframePool.set(bridgeUrl, { iframe, readyPromise });
  document.body.appendChild(iframe);
  return readyPromise;
}

/**
 * Posts a correlated nsdeploy-actions-v1 message to an already-loaded peer bridge iframe.
 */
export function postToBridge(iframe, message, { targetOrigin, timeoutMs = 8000 } = {}) {
  const resolvedOrigin = targetOrigin || new URL(iframe.src).origin;
  const requestId = message.requestId || createRequestId();

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener('message', handleMessage);
      reject(new Error(`Bridge response timeout from ${resolvedOrigin} (${message.action})`));
    }, timeoutMs);

    function handleMessage(event) {
      if (event.origin !== resolvedOrigin) return;
      if (event.source !== iframe.contentWindow) return;
      const data = event.data;
      if (!data || data.type !== 'nsdeploy-response') return;
      if (data.requestId && data.requestId !== requestId) return;

      clearTimeout(timeout);
      window.removeEventListener('message', handleMessage);
      const responsePayload = data.result !== undefined ? data.result : data.payload;
      if (responsePayload && responsePayload.error) {
        reject(new Error(responsePayload.error));
        return;
      }
      resolve(responsePayload);
    }

    window.addEventListener('message', handleMessage);
    iframe.contentWindow.postMessage(
      {
        type: 'nsdeploy-actions-v1',
        requestId,
        action: message.action,
        payload: message.payload,
        params: message.payload,
      },
      resolvedOrigin
    );
  });
}

/**
 * Ensures the peer bridge iframe is mounted and invokes the specified action cleanly.
 */
export async function invokePeerAction({ bridgeUrl, peerOrigin, action, payload, timeoutMs = 8000 }) {
  const targetOrigin = peerOrigin || new URL(bridgeUrl).origin;
  const iframe = await ensureBridgeFrame(bridgeUrl, { timeoutMs });
  return await postToBridge(
    iframe,
    { action, payload },
    { targetOrigin, timeoutMs }
  );
}
