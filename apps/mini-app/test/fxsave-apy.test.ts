import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FX_SAVE_APY_ENDPOINT,
  FX_SAVE_TOKEN_ADDRESS,
  fetchFxSaveApy,
  parseFxSaveApyResponse,
} from '../src/lib/fxSaveApy';

test('hosted APY preserves the edge observation and falls back on stale, failed or stalled responses', async t => {
  const location = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { hostname: 'fxaeon.com' } });
  t.after(() => {
    if (location) Object.defineProperty(globalThis, 'location', location);
    else Reflect.deleteProperty(globalThis, 'location');
  });
  const stamp = Date.now() - 25_000;
  let edge: (signal: AbortSignal) => Promise<Response> = async () => Response.json({ apy: 0, observedAt: stamp });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(url);
    if (url === '/api/fxsave-apy') return edge(init.signal!);
    assert.equal(url, FX_SAVE_APY_ENDPOINT);
    init.signal!.throwIfAborted();
    return Response.json({ code: 200, data: { fxSave: { address: FX_SAVE_TOKEN_ADDRESS, apy: 4.125 } } });
  });
  assert.deepEqual(await fetchFxSaveApy(), { apy: 0, observedAt: stamp });
  assert.deepEqual(calls, ['/api/fxsave-apy']);
  const stall = (signal: AbortSignal) => new Promise<Response>((_, reject) => {
    signal.throwIfAborted();
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  for (edge of [
    async () => Response.json({ apy: 0, observedAt: Date.now() - 61_000 }),
    async () => Response.json({ apy: 0, observedAt: stamp, tvlUsd: -1 }),
    async () => new Response(null, { status: 503 }),
    stall,
  ]) {
    calls.length = 0;
    assert.equal((await fetchFxSaveApy()).apy, 4.125);
    assert.deepEqual(calls, ['/api/fxsave-apy', FX_SAVE_APY_ENDPOINT]);
  }
  const caller = new AbortController();
  calls.length = 0;
  const cancelled = fetchFxSaveApy(caller.signal);
  caller.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.deepEqual(calls, ['/api/fxsave-apy']);
});

test('parses the official fxSAVE APY response', () => {
  const result = parseFxSaveApyResponse({
    code: 200,
    data: { fxSave: { address: FX_SAVE_TOKEN_ADDRESS, apy: '6.96' } },
  }, 123);
  assert.deepEqual(result, { apy: 6.96, observedAt: 123 });
});

test('rejects an APY response for another token or invalid value', () => {
  assert.throws(() => parseFxSaveApyResponse({
    code: 200,
    data: { fxSave: { address: '0x0000000000000000000000000000000000000001', apy: '6.96' } },
  }), /unexpected token/);
  assert.throws(() => parseFxSaveApyResponse({
    code: 200,
    data: { fxSave: { address: FX_SAVE_TOKEN_ADDRESS, apy: 'not-a-number' } },
  }), /value is invalid/);
});

test('fetches and validates the official APY payload', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    code: 200,
    data: { fxSave: { address: FX_SAVE_TOKEN_ADDRESS, apy: 4.125 } },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  try {
    const result = await fetchFxSaveApy();
    assert.equal(result.apy, 4.125);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('validates optional USD TVL independently of APY for the same fxSAVE address', () => {
  const payload = (tvl: unknown) => ({ code: 200, data: { fxSave: { address: FX_SAVE_TOKEN_ADDRESS, apy: '6.7', tvl } } });
  assert.deepEqual(parseFxSaveApyResponse(payload('84423918.8125'), 123), { apy: 6.7, observedAt: 123, tvlUsd: 84423918.8125 });
  for (const invalid of [-1, Infinity, 'garbage', '0x10', '', undefined, 1e14]) {
    assert.deepEqual(parseFxSaveApyResponse(payload(invalid), 123), { apy: 6.7, observedAt: 123 });
  }
});
