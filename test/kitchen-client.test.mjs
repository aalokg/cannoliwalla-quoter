import test from 'node:test';
import assert from 'node:assert/strict';

import {
  KITCHEN_CONFIG_KEY,
  loadKitchenConfig,
  saveKitchenConfig,
  clearKitchenConfig,
  parseSetupHash,
  createSetupHash,
  createKitchenClient,
} from '../lib/kitchen-client.mjs';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const VALID_CONFIG = {
  endpointUrl: 'https://script.google.com/macros/s/AKfycbxTestDeploymentId/exec',
  apiToken: 'super-secret-256-bit-token-value',
};

test('sends POST with Content-Type text/plain;charset=utf-8 and token in JSON body, never in URL', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, bases: [], recipes: [], orders: [], settings: {} }),
    };
  };

  const client = createKitchenClient(VALID_CONFIG, { fetchImpl });
  const data = await client.sync();

  assert.equal(data.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, VALID_CONFIG.endpointUrl);
  assert.equal(calls[0].url.includes('?'), false);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'text/plain;charset=utf-8');
  const parsedBody = JSON.parse(calls[0].init.body);
  assert.equal(parsedBody.action, 'sync');
  assert.equal(parsedBody.token, VALID_CONFIG.apiToken);
});

test('throws clear Error on { ok: false, error: "Unauthorized" } or non-OK HTTP status', async () => {
  const unauthClient = createKitchenClient(VALID_CONFIG, {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: false, error: 'Unauthorized' }),
    }),
  });
  await assert.rejects(() => unauthClient.sync(), /Unauthorized/);

  const httpErrClient = createKitchenClient(VALID_CONFIG, {
    fetchImpl: async () => ({
      ok: false,
      status: 500,
      json: async () => ({ ok: false, error: 'Internal failure' }),
    }),
  });
  await assert.rejects(() => httpErrClient.sync(), /Internal failure/);
});

test('saveOrder sends orderId when updating in place and omits it on create', async () => {
  const bodies = [];
  const client = createKitchenClient(VALID_CONFIG, {
    fetchImpl: async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ ok: true, orderId: 'ord_123' }) };
    },
  });

  await client.saveOrder({
    customerName: 'Sarah',
    deliveryDate: '2026-12-27',
    items: [{ productKey: 'cannoli', flavourKey: 'mango', quantity: 6 }],
  });
  assert.equal(bodies[0].action, 'saveOrder');
  assert.equal(bodies[0].orderId, undefined);
  assert.equal(bodies[0].customerName, 'Sarah');

  await client.saveOrder({
    orderId: 'ord_123',
    customerName: 'Sarah',
    deliveryDate: '2026-12-28',
    items: [{ productKey: 'cannoli', flavourKey: 'mango', quantity: 10 }],
  });
  assert.equal(bodies[1].action, 'saveOrder');
  assert.equal(bodies[1].orderId, 'ord_123');
});

test('updateOrderStatus sends action updateOrderStatus with orderId and status', async () => {
  let sentBody = null;
  const client = createKitchenClient(VALID_CONFIG, {
    fetchImpl: async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });

  await client.updateOrderStatus('ord_123', 'shopped');
  assert.equal(sentBody.action, 'updateOrderStatus');
  assert.equal(sentBody.token, VALID_CONFIG.apiToken);
  assert.equal(sentBody.orderId, 'ord_123');
  assert.equal(sentBody.status, 'shopped');
});

test('parseSetupHash round-trips createSetupHash and returns null on malformed/non-setup hashes', () => {
  const hash = createSetupHash(VALID_CONFIG);
  assert.ok(hash.startsWith('#setup='));
  const parsed = parseSetupHash(hash);
  assert.deepEqual(parsed, VALID_CONFIG);

  assert.equal(parseSetupHash(''), null);
  assert.equal(parseSetupHash('#other=123'), null);
  assert.equal(parseSetupHash('#setup=not-valid-base64!!!'), null);
});

test('saveKitchenConfig rejects non-HTTPS URLs or empty tokens and loadKitchenConfig reads saved values', () => {
  assert.equal(KITCHEN_CONFIG_KEY, 'cw_kitchen_config');
  const storage = makeMemoryStorage();

  assert.equal(loadKitchenConfig(storage), null);
  assert.throws(() => saveKitchenConfig({ endpointUrl: 'http://insecure.test/exec', apiToken: 'abc' }, storage), /HTTPS/i);
  assert.throws(() => saveKitchenConfig({ endpointUrl: VALID_CONFIG.endpointUrl, apiToken: '   ' }, storage), /token/i);

  saveKitchenConfig(VALID_CONFIG, storage);
  assert.deepEqual(loadKitchenConfig(storage), VALID_CONFIG);

  clearKitchenConfig(storage);
  assert.equal(loadKitchenConfig(storage), null);
});
