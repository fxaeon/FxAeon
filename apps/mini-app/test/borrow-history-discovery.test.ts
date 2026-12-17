import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { SHELL_INITIALIZER } from '../src/app/shellInitializer';
import { borrowEntryCollateral } from '../src/lib/fx/borrowHistoryEntry';
import { readBorrowFundingHistory } from '../src/lib/fx/borrowFundingHistory';
import type { TestContext } from 'node:test';

function onPages(t: TestContext) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { hostname: 'fxaeon.com' } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'location', descriptor);
    else Reflect.deleteProperty(globalThis, 'location');
  });
}

test('HTML discovery requests the entry market only, with the fetch consumer credentials', () => {
  for (const [search, market] of [['', 'ETH'], ['?collateral=WBTC', 'BTC'], ['?collateral=wstETH', 'ETH'],
    ['?collateral=WBTC&collateral=ETH', 'ETH'], ['?fxDraft=1', null], ['?position=4&market=BTC', null]] as const) {
    const links: { href: string; rel: string; as: string; crossOrigin: string }[] = [];
    const document = { documentElement: { dataset: {}, style: {} }, visibilityState: 'visible', addEventListener() {},
      createElement: () => ({}), head: { appendChild: (link: typeof links[number]) => links.push(link) } };
    runInNewContext(SHELL_INITIALIZER, { document, URLSearchParams, navigator: { onLine: true }, location: { hostname: 'fxaeon.com', pathname: '/borrow', search } });
    const asset = borrowEntryCollateral(search);
    assert.equal(asset === undefined ? null : asset === 'WBTC' ? 'BTC' : 'ETH', market);
    assert.deepEqual(links.map(link => [link.href, link.rel, link.as, link.crossOrigin]), market ? [[`/api/borrow-funding-history?market=${market}`, 'preload', 'fetch', 'anonymous']] : []);
  }
});

test('the annual reader validates the shared snapshot and retains its market, bigint units and index age', async t => {
  const readAt = Date.now() - 1800;
  const at = Math.floor(readAt / 1000) - 10;
  onPages(t);
  const payload = { market: 'BTC', range: '1Y', readAt, indexedAt: at, rows: [[at - 365 * 86_400, '10000000000000001'], [at, '0']] };
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests++;
    if (url.startsWith('https://api.goldsky.com/')) throw new Error('Direct fallback unavailable');
    assert.equal(url, '/api/borrow-funding-history?market=BTC');
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.mode, 'cors');
    return Response.json(payload);
  });
  const data = await readBorrowFundingHistory('BTC');
  assert.equal(requests, 1);
  assert.equal(data.market, 'BTC');
  assert.equal(data.endAt, at);
  assert.equal(data.startAt, at - 365 * 86_400);
  assert.equal(data.averageRatio, 10000000000000001n);
  assert.equal(data.snapshots[1].ratio, 0n);
  payload.market = 'ETH';
  await assert.rejects(readBorrowFundingHistory('BTC'), /Direct fallback/);
  payload.market = 'BTC';
  payload.readAt -= 300_000;
  await assert.rejects(readBorrowFundingHistory('BTC'), /Direct fallback/);
  payload.readAt = readAt;
  payload.indexedAt = at - 86_400;
  await assert.rejects(readBorrowFundingHistory('BTC'), /Direct fallback/);
});

test('edge body stalls yield to the official BTC index within the original deadline', async t => {
  onPages(t);
  const deadlines = new Map<number, AbortController>();
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    const controller = new AbortController();
    deadlines.set(ms, controller);
    return controller.signal;
  });
  const timestamp = Math.floor(Date.now() / 1000) - 30;
  let stallIndex = false;
  let resolveIndex!: () => void;
  let indexStarted: Promise<void>;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const signal = init.signal!;
    if (url.startsWith('/api/')) {
      const body = new ReadableStream({ start(controller) {
        signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
      } });
      return new Response(body, { headers: { 'Content-Type': 'application/json' } });
    }
    assert.ok(String(init.body).includes('WBTC'));
    resolveIndex();
    if (stallIndex) return new Promise<Response>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    return Response.json({ data: { _meta: { hasIndexingErrors: false, block: { number: 17, timestamp } }, previous: [],
      snapshots: [{ timestamp: String(timestamp), fundingRate: '0', fundingId: { type: 'WBTC' } }] } });
  });
  for (const outcome of ['success', 'deadline', 'cancel']) {
    stallIndex = outcome !== 'success';
    const caller = new AbortController();
    indexStarted = new Promise(resolve => { resolveIndex = resolve; });
    const result = readBorrowFundingHistory('BTC', { signal: caller.signal });
    const total = deadlines.get(12_000)!;
    deadlines.get(6_000)!.abort();
    await indexStarted;
    if (outcome === 'success') {
      const data = await result;
      assert.equal(data.market, 'BTC');
      assert.equal(data.indexedAt, timestamp);
      assert.equal(data.snapshots[0].ratio, 0n);
    } else {
      (outcome === 'cancel' ? caller : total).abort();
      await assert.rejects(result, { name: 'AbortError' });
    }
    deadlines.clear();
  }
});
