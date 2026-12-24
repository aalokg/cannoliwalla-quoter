// Browser-safe client for the private Google Apps Script Kitchen Prep endpoint.
// Uses POST with Content-Type: text/plain;charset=utf-8 to avoid CORS preflight
// on Apps Script redirects, keeping the secret API token strictly in the JSON body.

export const KITCHEN_CONFIG_KEY = 'cw_kitchen_config';

function getDefaultStorage() {
  return typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null;
}

function validateConfig(config) {
  if (!config || typeof config !== 'object') {
    throw new Error('Kitchen config is required.');
  }
  const endpointUrl = String(config.endpointUrl || '').trim();
  const apiToken = String(config.apiToken || '').trim();
  if (!endpointUrl || !endpointUrl.startsWith('https://')) {
    throw new Error('Endpoint URL must be a valid HTTPS URL.');
  }
  try {
    const parsed = new URL(endpointUrl);
    if (parsed.protocol !== 'https:') {
      throw new Error('Endpoint URL must use HTTPS.');
    }
  } catch {
    throw new Error('Endpoint URL must be a valid HTTPS URL.');
  }
  if (!apiToken) {
    throw new Error('Secret API token is required.');
  }
  return { endpointUrl, apiToken };
}

export function loadKitchenConfig(storage = getDefaultStorage()) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(KITCHEN_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return validateConfig(parsed);
  } catch {
    return null;
  }
}

export function saveKitchenConfig(config, storage = getDefaultStorage()) {
  const validated = validateConfig(config);
  if (storage) {
    storage.setItem(KITCHEN_CONFIG_KEY, JSON.stringify(validated));
  }
  return validated;
}

export function clearKitchenConfig(storage = getDefaultStorage()) {
  if (storage) {
    storage.removeItem(KITCHEN_CONFIG_KEY);
  }
}

function encodeBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(b64url) {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function createSetupHash(config) {
  const validated = validateConfig(config);
  const payload = JSON.stringify({ u: validated.endpointUrl, t: validated.apiToken });
  return `#setup=${encodeBase64Url(payload)}`;
}

export function parseSetupHash(hash) {
  if (!hash || typeof hash !== 'string') return null;
  const match = hash.match(/^#setup=([A-Za-z0-9_-]+)$/);
  if (!match) return null;
  try {
    const decoded = JSON.parse(decodeBase64Url(match[1]));
    return validateConfig({ endpointUrl: decoded.u, apiToken: decoded.t });
  } catch {
    return null;
  }
}

export function createKitchenClient(config, { fetchImpl = globalThis.fetch } = {}) {
  const { endpointUrl, apiToken } = validateConfig(config);
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch implementation is required.');
  }

  async function postAction(action, payload = {}) {
    const body = { action, token: apiToken };
    for (const [k, v] of Object.entries(payload)) {
      if (v !== undefined) body[k] = v;
    }

    const res = await fetchImpl(endpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
    });

    let data = null;
    try {
      data = await res.json();
    } catch {
      if (!res.ok) {
        throw new Error(`Kitchen API HTTP ${res.status}`);
      }
      throw new Error('Kitchen API returned invalid JSON.');
    }

    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `Kitchen API HTTP ${res.status}`);
    }
    return data;
  }

  return {
    sync() {
      return postAction('sync');
    },
    saveOrder(orderPayload) {
      return postAction('saveOrder', orderPayload);
    },
    updateOrderStatus(orderId, status) {
      return postAction('updateOrderStatus', { orderId, status });
    },
  };
}
