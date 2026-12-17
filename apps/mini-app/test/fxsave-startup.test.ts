import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { QueryClient } from '@tanstack/react-query';
import type { PublicClient } from 'viem';
import { getEthereumClient, resetPublicClientForTests } from '../src/lib/fx/clients';
import { activityRangeStart, readShareRange, takeActivityStartup } from '../src/lib/fxSaveActivityQuery';
import { historyQuery, warmEarnHistory } from '../src/lib/fxSaveHistoryQuery';
import { HISTORY_DAY_MS, NavArchiveUnavailableError } from '../src/lib/fxSavePerformance';
import { protocolReader } from '../src/lib/fxSaveShareHistory';

const now = Date.UTC(2026, 10, 3, 12);
const head = 24_000_000n;
const stamp = (block: bigint) => now - Number(head - block) * 12_000;
const sample = (block: bigint) => [BigInt(stamp(block) / 1000), 10n ** 18n];

function fixture(t: TestContext, visible = false) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  const original = process.env;
  process.env = { ...original, NEXT_PUBLIC_ALCHEMY_ETHEREUM_RPC_URL: 'https://eth-mainnet.g.alchemy.com/v2/fixture' };
  delete process.env.NEXT_PUBLIC_ALCHEMY2_ETHEREUM_RPC_URL;
  delete process.env.NEXT_PUBLIC_INFURA_ETHEREUM_RPC_URL;
  delete process.env.NEXT_PUBLIC_FX_LOCAL_FORK_TEST_MODE;
  delete process.env.NEXT_PUBLIC_FX_SCREENSHOT_MODE;
  delete process.env.NEXT_PUBLIC_FXSAVE_NAV_SEED_DAY;
  resetPublicClientForTests();
  const route = new AbortController();
  t.after(() => {
    route.abort();
    process.env = original;
    resetPublicClientForTests();
  });
  const saved = new Map<string, string>();
  const localStorage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) };
  const document = { visibilityState: visible ? 'visible' : 'hidden' };
  for (const [key, value] of Object.entries({ window: { localStorage }, document, navigator: { onLine: true } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const reader = protocolReader();
  t.mock.method(reader, 'blockTimestamp', async (block: bigint) => stamp(block));
  t.mock.method(reader, 'sample', async (block: bigint) => sample(block));
  return { reader, route, query: historyQuery(30, true), observer: new AbortController() };
}

test('a delayed seed, remount and expired handoff share the startup head and matching in-flight logs', async t => {
  const { route, query, observer } = fixture(t, true);
  process.env.NEXT_PUBLIC_FXSAVE_NAV_SEED_DAY = String(Math.floor(now / HISTORY_DAY_MS) * HISTORY_DAY_MS);
  const seed = Promise.withResolvers<Response>();
  const block = Promise.withResolvers<{ number: bigint }>();
  const logs = Promise.withResolvers<never[]>();
  const client = getEthereumClient() as unknown as PublicClient;
  const heads = t.mock.method(client, 'getBlock', () => block.promise);
  const scans = t.mock.method(client, 'getLogs', () => logs.promise);
  t.mock.method(globalThis, 'fetch', () => seed.promise);

  warmEarnHistory(route.signal);
  const nav = query.queryFn(observer);
  const first = takeActivityStartup()!;
  assert.ok(first);
  assert.equal(takeActivityStartup(), first);
  block.resolve({ number: head });
  await setImmediate();
  assert.equal(scans.mock.callCount(), 1);
  seed.resolve(Response.json({}));
  assert.equal((await nav).length, 61);
  assert.equal(heads.mock.callCount(), 1);

  t.mock.timers.tick(12_000);
  assert.equal(takeActivityStartup(), undefined);
  const start = activityRangeStart(head);
  const same = readShareRange(start, head);
  assert.equal(scans.mock.callCount(), 1);
  const different = readShareRange(start - 1n, head - 1n);
  assert.equal(scans.mock.callCount(), 2);
  logs.resolve([]);
  assert.equal(await same, await first.firstRange);
  await different;
  await readShareRange(start, head);
  assert.equal(scans.mock.callCount(), 3, 'settled intervals are left to the query cache');
});

test('a failed interval is shared only while pending and can be retried', async t => {
  fixture(t);
  const client = getEthereumClient();
  let calls = 0;
  t.mock.method(client, 'getLogs', async () => {
    if (++calls === 1) throw new Error('provider unavailable');
    return [];
  });
  const read = () => readShareRange(activityRangeStart(head), head);
  await Promise.all([assert.rejects(read(), /provider unavailable/), assert.rejects(read(), /provider unavailable/)]);
  assert.deepEqual(await read(), []);
  assert.equal(calls, 2);
});

for (const mounted of [true, false]) {
  test(`a failed full archive scan is not replayed when the observer mounts ${mounted ? 'during' : 'after'} warmup`, async t => {
    const { reader, route, query, observer } = fixture(t);
    const heads = t.mock.method(reader, 'head', async () => head);
    let unavailable = true;
    let attempts = 0;
    t.mock.method(reader, 'sample', async (block: bigint) => {
      if (block !== head && unavailable) {
        attempts++;
        throw new Error('archive unavailable');
      }
      return sample(block);
    });
    warmEarnHistory(route.signal);
    if (!mounted) await setImmediate();
    await assert.rejects(query.queryFn(observer), NavArchiveUnavailableError);
    assert.equal(attempts, 61);
    assert.equal(heads.mock.callCount(), 1);
    unavailable = false;
    assert.equal((await query.queryFn(observer)).length, 61);
    assert.equal(heads.mock.callCount(), 2);
  });
}

test('a late startup retry shares the deadline and partial snapshots expire in memory and storage', async t => {
  const { reader, route, query, observer } = fixture(t);
  const initial = Promise.withResolvers<bigint>();
  const stalled = Promise.withResolvers<void>();
  let calls = 0;
  t.mock.method(reader, 'head', async () => ++calls === 1 ? initial.promise : head);
  t.mock.method(reader, 'blockTimestamp', async (block: bigint) => {
    if (now - stamp(block) >= 2 * HISTORY_DAY_MS) await stalled.promise;
    return stamp(block);
  });
  warmEarnHistory(route.signal);
  const result = query.queryFn(observer);
  await setImmediate();
  t.mock.timers.tick(28_000);
  initial.reject(new Error('head RPC failed'));
  await setImmediate();
  assert.equal(calls, 2);
  t.mock.timers.tick(2_000);
  const data = await result;
  assert.equal(data.length, 2);
  assert.deepEqual(query.initialData(), data);
  const state = { data, dataUpdatedAt: Date.now() };
  assert.equal(query.staleTime({ state }), 60_000);
  assert.equal(query.refetchOnWindowFocus({ state }), true);
  stalled.resolve();
  t.mock.timers.tick(59_999);
  warmEarnHistory(route.signal);
  await setImmediate();
  assert.equal(calls, 2);
  t.mock.timers.tick(1);
  warmEarnHistory(route.signal);
  const complete = await query.queryFn(observer);
  assert.equal(complete.length, 61);
  assert.equal(calls, 3);
  const restored = { data: complete, dataUpdatedAt: Date.now() };
  assert.equal(query.staleTime({ state: restored }), 3_600_000);
  assert.equal(query.refetchOnWindowFocus({ state: restored }), false);
  t.mock.timers.tick(60_000);
  warmEarnHistory(route.signal);
  await setImmediate();
  assert.equal(calls, 3);
});

test('an explicit refresh after partial warmup hydration reads the missing observations', async t => {
  const { reader, route, query } = fixture(t);
  const client = new QueryClient();
  t.after(() => client.clear());
  let partial = true;
  t.mock.method(reader, 'head', async () => head);
  t.mock.method(reader, 'sample', async (block: bigint) => {
    if (partial && now - stamp(block) >= 2 * HISTORY_DAY_MS) throw new Error('archive gap');
    return sample(block);
  });
  warmEarnHistory(route.signal);
  await setImmediate();
  assert.equal((await client.fetchQuery(query)).length, 2);
  partial = false;
  assert.equal((await client.fetchQuery({ ...query, staleTime: 0 })).length, 61);
});

test('freshness checks each visible APY anchor, including snapshots with implicit anchors', () => {
  for (const days of [30, 90] as const) {
    const query = historyQuery(days, true);
    const boundary = Math.floor(now / HISTORY_DAY_MS) * HISTORY_DAY_MS;
    const data = Array.from({ length: days + 31 }, (_, i) => ({
      timestamp: boundary - (days + 30 - i) * HISTORY_DAY_MS, price: 1,
    }));
    const state = { data, dataUpdatedAt: now };
    assert.equal(query.staleTime({ state }), 3_600_000);
    data[30].timestamp -= 12_000;
    assert.equal(query.staleTime({ state }), 60_000);
    Object.assign(data[30], { windowStart: { timestamp: data[0].timestamp - 12_000, price: 1 } });
    assert.equal(query.staleTime({ state }), 3_600_000);
    state.dataUpdatedAt += HISTORY_DAY_MS;
    assert.equal(query.staleTime({ state }), 60_000);
  }
});
