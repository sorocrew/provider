import test from 'node:test';
import assert from 'node:assert/strict';

import defaultProvider, {
  DEFAULT_PUBLIC_KEY,
  SoroCrewProvider,
  getNetwork,
  getNetworkDetails,
  getPublicKey,
  isConnected,
  off,
  on,
  provider,
  signAuthEntry,
  signBlob,
  signTransaction,
} from '../dist/index.js';

function createMockBrowserWindow() {
  const listeners = new Map();
  const postedToParent = [];

  const mockParent = {
    postMessage(message, targetOrigin) {
      postedToParent.push({ message, targetOrigin });
    },
  };

  const mockWindow = {
    parent: mockParent,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchMessage(data) {
      for (const fn of listeners.get('message') ?? []) {
        fn({ data });
      }
    },
  };

  return { mockWindow, postedToParent };
}

test('exports top-level named Freighter-compatible helpers and valid default public key', async () => {
  assert.strictEqual(defaultProvider, provider);
  assert.match(DEFAULT_PUBLIC_KEY, /^G[A-Z2-7]{55}$/);

  assert.equal(await isConnected(), true);
  assert.equal(await getPublicKey(), DEFAULT_PUBLIC_KEY);
  assert.equal(await getNetwork(), 'LOCAL');

  const details = await getNetworkDetails();
  assert.equal(details.network, 'LOCAL');
  assert.equal(details.networkUrl, 'http://localhost:8000');
  assert.equal(details.sorobanRpcUrl, 'http://localhost:8000/soroban/rpc');

  assert.equal(typeof signTransaction, 'function');
  assert.equal(typeof signBlob, 'function');
  assert.equal(typeof signAuthEntry, 'function');
  assert.equal(typeof on, 'function');
  assert.equal(typeof off, 'function');
});

test('supports custom signer override in standalone mode', async () => {
  const instance = new SoroCrewProvider({
    signer: {
      signTransaction: async (xdr, opts) => `signed_tx:${xdr}:${opts?.network ?? 'default'}`,
      signBlob: async (blob) => `signed_blob:${blob}`,
      signAuthEntry: async (entry) => `signed_auth:${entry}`,
    },
  });

  assert.equal(
    await instance.signTransaction('AAAA', { network: 'TESTNET' }),
    'signed_tx:AAAA:TESTNET'
  );
  assert.equal(await instance.signBlob('hello'), 'signed_blob:hello');
  assert.equal(await instance.signAuthEntry('AUTH_XDR'), 'signed_auth:AUTH_XDR');

  instance.dispose();
});

test('syncs state and logs calls with Studio over bidirectional postMessage', async () => {
  const { mockWindow, postedToParent } = createMockBrowserWindow();
  const prevWindow = globalThis.window;
  globalThis.window = mockWindow;

  try {
    const instance = new SoroCrewProvider({ requestTimeoutMs: 500 });

    assert.equal(postedToParent.length, 1);
    assert.equal(postedToParent[0].message.source, 'sorocrew-provider');
    assert.equal(postedToParent[0].message.type, 'PROVIDER_READY');

    const networkEvents = [];
    const accountEvents = [];
    const onNet = (d) => networkEvents.push(d);
    const onAcc = (k) => accountEvents.push(k);
    instance.on('networkChange', onNet);
    instance.on('accountChange', onAcc);

    mockWindow.dispatchMessage({
      source: 'sorocrew-studio',
      type: 'INIT_STATE',
      payload: {
        publicKey: 'GBRUXVBDOINN7AWLNWHQUZCZWYQXCVNWNEWIO4DADYE4VO3OCG755X6F',
        name: 'TESTNET',
        details: {
          network: 'TESTNET',
          networkUrl: 'https://horizon-testnet.stellar.org',
          networkPassphrase: 'Test SDF Network ; September 2015',
          sorobanRpcUrl: 'https://soroban-testnet.stellar.org',
        },
      },
    });

    assert.equal(await instance.getNetwork(), 'TESTNET');
    assert.equal(
      await instance.getPublicKey(),
      'GBRUXVBDOINN7AWLNWHQUZCZWYQXCVNWNEWIO4DADYE4VO3OCG755X6F'
    );
    assert.equal(networkEvents.length, 1);
    assert.equal(accountEvents.length, 1);

    const logMessages = postedToParent
      .map((entry) => entry.message)
      .filter((msg) => msg.type === 'PROVIDER_LOG');
    assert.equal(logMessages.length, 2);
    assert.equal(logMessages[0].payload.method, 'getNetwork');
    assert.equal(logMessages[1].payload.method, 'getPublicKey');

    // Unsubscribe and verify listener is removed
    instance.off('accountChange', onAcc);
    mockWindow.dispatchMessage({
      source: 'sorocrew-studio',
      type: 'ACCOUNT_CHANGE',
      payload: { publicKey: DEFAULT_PUBLIC_KEY },
    });
    assert.equal(accountEvents.length, 1);

    // Test Studio-delegated signing round-trip
    const signPromise = instance.signTransaction('UNSIGNED_XDR', {
      networkPassphrase: 'Test SDF Network ; September 2015',
    });

    const signReq = postedToParent
      .map((entry) => entry.message)
      .find((msg) => msg.type === 'SIGN_REQUEST');
    assert.ok(signReq);
    assert.equal(signReq.payload.kind, 'transaction');
    assert.equal(signReq.payload.data, 'UNSIGNED_XDR');

    mockWindow.dispatchMessage({
      source: 'sorocrew-studio',
      type: 'SIGN_RESPONSE',
      requestId: signReq.requestId,
      payload: { signed: 'REAL_SIGNED_XDR' },
    });

    assert.equal(await signPromise, 'REAL_SIGNED_XDR');

    // Test signing error propagation
    const failPromise = instance.signBlob('bad_blob');
    const blobReq = postedToParent
      .map((entry) => entry.message)
      .filter((msg) => msg.type === 'SIGN_REQUEST')[1];
    mockWindow.dispatchMessage({
      source: 'sorocrew-studio',
      type: 'SIGN_RESPONSE',
      requestId: blobReq.requestId,
      payload: { error: 'User rejected signature' },
    });

    await assert.rejects(failPromise, /User rejected signature/);

    instance.dispose();
  } finally {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  }
});
