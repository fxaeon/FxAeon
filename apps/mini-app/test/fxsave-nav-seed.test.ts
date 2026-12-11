import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeFunctionResult, multicall3Abi, toHex } from 'viem';
import { generate } from '../scripts/generate-fxsave-nav-seed';
import { resetPublicClientForTests } from '../src/lib/fx/clients';
import { FX_SAVE_TOKEN_ADDRESS } from '../src/lib/fxSaveApy';
import { fetchFxSaveShareHistory, HISTORY_DAY_MS as day } from '../src/lib/fxSaveShareHistory';
import { readDeploymentNavSeed, seedPath, validateNavSeed, type NavSeed } from '../src/lib/fxSaveNavSeed';
import { trailingNavReturns } from '../src/lib/fxSavePerformance';

function useFixtureProvider(t: TestContext) {
  const original = process.env;
  process.env = { ...original, NEXT_PUBLIC_ALCHEMY_ETHEREUM_RPC_URL: 'https://eth-mainnet.g.alchemy.com/v2/fixture' };
  delete process.env.NEXT_PUBLIC_ALCHEMY2_ETHEREUM_RPC_URL;
  delete process.env.NEXT_PUBLIC_INFURA_ETHEREUM_RPC_URL;
  delete process.env.NEXT_PUBLIC_FX_LOCAL_FORK_TEST_MODE;
  delete process.env.NEXT_PUBLIC_FX_SCREENSHOT_MODE;
  resetPublicClientForTests();
  t.after(() => { process.env = original; resetPublicClientForTests(); });
}

test('a seed recovers from a mid-scan 429, serves both cold ranges and tops up new UTC days', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'fxsave-seed-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const baseTime = Date.UTC(2026, 11, 11, 12);
  const baseHead = 25_000_000n;
  let now = baseTime;
  const started = performance.now();
  let generating = true;
  t.mock.method(Date, 'now', () => generating ? baseTime + Math.floor(performance.now() - started) : now);
  useFixtureProvider(t);
  const browser = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (browser) Object.defineProperty(globalThis, 'window', browser); else Reflect.deleteProperty(globalThis, 'window');
  });
  let archiveCalls = 0, samples = 0, assetReads = 0;
  let seedJson = '';
  let rejectedBlock: bigint | undefined;
  let throttledAt = 0;
  let headReads = 0;
  const confirmed = new Set<bigint>();
  const duplicateSamples: bigint[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/data/')) {
      assetReads++;
      return new Response(seedJson, { headers: { 'Content-Type': 'application/json' } });
    }
    archiveCalls++;
    const { method, id, params } = JSON.parse(String(init?.body));
    const head = baseHead + BigInt((now - baseTime) / 12000);
    const stamp = (n: bigint) => BigInt(baseTime / 1000) + (n - baseHead) * 12n - 7n;
    let result;
    if (method === 'eth_chainId') result = '0x1';
    else if (method === 'eth_getBlockByNumber') {
      if (generating && params[0] === 'finalized') headReads++;
      const n = params[0] === 'finalized' ? head : BigInt(params[0]);
      result = { number: toHex(n), timestamp: toHex(stamp(n)), hash: toHex(n, { size: 32 }), transactions: [] };
    } else {
      assert.equal(method, 'eth_call');
      assert.ok(params[0].data.includes(FX_SAVE_TOKEN_ADDRESS.slice(2).toLowerCase()));
      const n = BigInt(params[1]);
      if (generating) {
        if (confirmed.size === 40 && rejectedBlock === undefined) {
          rejectedBlock = n;
          throttledAt = performance.now();
          return Response.json({ jsonrpc: '2.0', id, error: { code: 429, message: 'Too many requests' } }, { status: 429 });
        }
        if (rejectedBlock === n) assert.ok(performance.now() - throttledAt >= 5_000);
        if (confirmed.has(n)) duplicateSamples.push(n);
        confirmed.add(n);
      }
      samples++;
      result = encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result:
        [stamp(n), 10n ** 18n + n * 1000000n].map(value => ({ success: true, returnData: toHex(value, { size: 32 }) })) });
    }
    return Response.json({ jsonrpc: '2.0', id, result });
  });
  const boundary = await generate(directory);
  now = baseTime + Math.ceil((performance.now() - started) / 12000) * 12000;
  generating = false;
  assert.equal(headReads, 1);
  assert.ok(rejectedBlock !== undefined && confirmed.has(rejectedBlock));
  assert.deepEqual(duplicateSamples, []);
  assert.equal(boundary, Math.floor(now / day) * day);
  seedJson = await readFile(join(directory, seedPath(boundary)), 'utf8');
  assert.ok(Buffer.byteLength(seedJson) <= 32768);
  const seed: NavSeed = JSON.parse(seedJson);
  assert.equal(seed.points.length, 121);
  assert.equal(seed.points.at(-1)!.timestamp, boundary - 7000);
  assert.equal(seed.points.at(-1)!.windowStart!.timestamp, boundary - 30 * day - 7000);
  for (const patch of [{ chainId: 8453 }, { contract: '0x0000' }, { generatedAt: now + 1 },
    { points: seed.points.slice(1) }, { finalized: { ...seed.finalized, hash: 'latest' } }]) {
    assert.equal(validateNavSeed({ ...seed, ...patch }, now), undefined);
  }
  for (const bad of [{ ...seed.points[30], timestamp: seed.points[29].timestamp },
    { ...seed.points[30], price: 0 }, { ...seed.points[30], windowStart: undefined },
    { ...seed.points[30], windowStart: { ...seed.points[30].windowStart!, timestamp: seed.points[30].timestamp - 30 * day + 1000 } }]) {
    const points = seed.points.slice(); points[30] = bad;
    assert.equal(validateNavSeed({ ...seed, points }, now), undefined);
  }
  assert.equal(validateNavSeed(seed, now + 7 * day), undefined);
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  delete process.env.NEXT_PUBLIC_FXSAVE_NAV_SEED_DAY;
  assert.equal(await readDeploymentNavSeed(), undefined);
  assert.equal(assetReads, 0, 'ordinary builds skip the asset entirely');
  process.env.NEXT_PUBLIC_FXSAVE_NAV_SEED_DAY = String(boundary);
  resetPublicClientForTests();
  archiveCalls = samples = 0;
  // An invalid response must take the live path, without poisoning its observations.
  const good = seedJson;
  seedJson = '{}';
  assert.equal((await fetchFxSaveShareHistory(undefined, 30)).length, 61);
  assert.ok(samples >= 61);
  now += 60_000;
  seedJson = good;
  archiveCalls = samples = 0; assetReads = 0;
  resetPublicClientForTests();
  const [short, long] = await Promise.all([fetchFxSaveShareHistory(undefined, 30), fetchFxSaveShareHistory(undefined, 90)]);
  assert.equal(assetReads, 1);
  assert.equal(archiveCalls, 0);
  assert.equal(trailingNavReturns(short).length, 31);
  assert.deepEqual(long, seed.points);
  now = baseTime + day;
  const updated = await fetchFxSaveShareHistory(undefined, 90);
  assert.equal(updated.length, 121);
  assert.equal(updated.at(-1)!.timestamp, boundary + day - 7000);
  assert.equal(samples, 2, 'only the finalized head and missing daily NAV are sampled');
  assert.equal(trailingNavReturns(updated).length, 91);
  now = boundary + 7 * day;
  assert.equal(await readDeploymentNavSeed(), undefined, 'an open tab also ages out its cached seed');
  assert.equal(assetReads, 1);
  now = baseTime + day;
  process.env.NEXT_PUBLIC_FX_LOCAL_FORK_TEST_MODE = '1';
  resetPublicClientForTests();
  samples = 0;
  await fetchFxSaveShareHistory(undefined, 30);
  assert.ok(samples >= 61, 'fork fixtures never use the deployment seed');
  assert.equal(assetReads, 1);
});

test('sustained throttling exhausts three passes and writes no asset', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'fxsave-throttled-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  useFixtureProvider(t);
  let finalizedRequests = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { method, id, params } = JSON.parse(String(init.body));
    if (method === 'eth_chainId') return Response.json({ jsonrpc: '2.0', id, result: '0x1' });
    if (method === 'eth_getBlockByNumber' && params[0] === 'finalized') finalizedRequests++;
    return Response.json({ jsonrpc: '2.0', id, error: { code: 429, message: 'Rate limited' } }, { status: 429 });
  });
  await assert.rejects(generate(directory), /Incomplete finalized history/);
  assert.equal(finalizedRequests, 3);
  assert.deepEqual(await readdir(directory), []);
});
