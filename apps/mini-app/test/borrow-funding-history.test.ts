import assert from 'node:assert/strict';
import { test } from 'node:test';
import { averageBorrowFundingRatio, BORROW_FUNDING_HISTORY_URL, readAnnualBorrowIndex, readBorrowFundingHistory, warmBorrowFundingHistory } from '../src/lib/fx/borrowFundingHistory';

const now = 1_792_852_224_000;
const indexedAt = now / 1000 - 60;
const start = indexedAt - 365 * 86_400;
const queryStart = now / 1000 - 366 * 86_400;
const row = (timestamp: number, ratio: string, type = 'wstETH') => ({ timestamp: String(timestamp), fundingRate: ratio, fundingId: { type } });
const result = (snapshots: unknown[] = [row(start + 1000, '45318576060452136')], previous: unknown[] = [row(queryStart - 100, '0')]) => ({ data: { _meta: { block: { number: 26263102, timestamp: indexedAt }, hasIndexingErrors: false }, previous, snapshots } });
const fetcher = (reply: unknown) => (async () => Response.json(reply)) as typeof fetch;

test('startup hands the matching public index request to the chart and respects cancellation', async t => {
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const browser = new EventTarget();
  const navigator = { onLine: true };
  for (const [key, value] of Object.entries({ document, window: browser, navigator })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const calls: AbortSignal[] = [];
  let finish!: () => void;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const signal = init.signal!;
    calls.push(signal);
    const query = JSON.parse(String(init.body)).query;
    const type = query.includes('"WBTC"') ? 'WBTC' : 'wstETH';
    if (type === 'WBTC') await new Promise<void>((resolve, reject) => {
      finish = resolve;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const timestamp = Math.floor(Date.now() / 1000) - 60;
    return Response.json({ data: { _meta: { block: { number: 100, timestamp }, hasIndexingErrors: false },
      previous: [], snapshots: [row(timestamp, '123456789012345678', type)] } });
  });
  warmBorrowFundingHistory('?fxDraft=1');
  warmBorrowFundingHistory('?position=2');
  document.visibilityState = 'hidden';
  warmBorrowFundingHistory('');
  document.visibilityState = 'visible';
  navigator.onLine = false;
  warmBorrowFundingHistory('');
  navigator.onLine = true;
  assert.equal(calls.length, 0);

  const query = '?collateral=WBTC';
  warmBorrowFundingHistory(query);
  warmBorrowFundingHistory(query);
  assert.equal(calls.length, 1);
  assert.equal((await readBorrowFundingHistory('ETH')).market, 'ETH');
  const chart = readBorrowFundingHistory('BTC', { range: '1Y' });
  finish();
  assert.deepEqual((await chart).snapshots[0].ratio, 123456789012345678n);
  assert.equal(calls.length, 2);

  warmBorrowFundingHistory(query);
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(calls[2].aborted, true);
  document.visibilityState = 'visible';
  warmBorrowFundingHistory(query);
  const caller = new AbortController();
  const cancelled = readBorrowFundingHistory('BTC', { signal: caller.signal });
  caller.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.equal(calls.length, 4);
  assert.equal(calls[3].aborted, true);
});

test('annual index recovers from a rejected batch at the same block and deadline', async t => {
  const calls: string[] = [];
  const signals = new Set<AbortSignal>();
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const query = JSON.parse(String(init.body)).query;
    calls.push(query);
    signals.add(init.signal!);
    if (query.includes('_meta')) return Response.json(result(Array.from({ length: 1000 }, (_, i) => row(start + i, '1')), []));
    if (query.includes('p7:')) return Response.json({ errors: [{ message: 'Offset too large', path: ['p7'] }] });
    return Response.json({ data: { snapshots: [row(start + 1000, '2')] } });
  });
  const { body } = await readAnnualBorrowIndex('ETH', now);
  const { rows } = JSON.parse(body);
  assert.equal(rows.length, 1001);
  assert.deepEqual(rows.at(-1), [start + 1000, '2']);
  assert.equal(calls.length, 3);
  assert.match(calls[1], /p7: snapshots/);
  assert.match(calls[2], /skip: 1000, block: {number: 26263102}/);
  assert.equal(signals.size, 1);
});

test('annual index keeps a successful batch to two requests and never replays provider failures', async t => {
  const initial = result(Array.from({ length: 1000 }, (_, i) => row(start + i, '1')), []);
  const queries: string[] = [];
  let batch = () => Response.json({ data: { p1: [row(start + 1000, '2')] } });
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const query = JSON.parse(String(init.body)).query;
    queries.push(query);
    return query.includes('_meta') ? Response.json(initial) : batch();
  });
  const { body } = await readAnnualBorrowIndex('ETH', now);
  assert.equal(JSON.parse(body).rows.length, 1001);
  assert.equal(queries.length, 2);
  assert.match(queries[1], /p1: snapshots\(first: 1000, skip: 1000, block: \{number: 26263102\}/);

  for (const failure of [
    () => new Response('', { status: 429 }),
    () => new Response('', { status: 503 }),
    () => new Response('malformed'),
    () => { throw new TypeError('network down'); },
    () => Response.json({ errors: [{ message: 'index unavailable', path: ['p7'] }] }),
    () => Response.json({ errors: [{ message: 'Offset too large' }, { message: 'Rate limited' }] }),
  ]) {
    queries.length = 0;
    batch = failure;
    await assert.rejects(readAnnualBorrowIndex('ETH', now));
    assert.equal(queries.length, 2);
  }
});

test('history uses the official source and exact market-specific snapshots', async () => {
  for (const market of ['ETH', 'BTC'] as const) {
    let query = '';
    const history = await readBorrowFundingHistory(market, { now, fetch: async (url, options) => {
      assert.equal(url, BORROW_FUNDING_HISTORY_URL);
      query = JSON.parse(options!.body as string).query;
      return Response.json(result([row(start + 1000, '45318576060452136', market === 'ETH' ? 'wstETH' : 'WBTC')], [row(queryStart - 100, '0', market === 'ETH' ? 'wstETH' : 'WBTC')]));
    } });
    assert.match(query, new RegExp(`type: "${market === 'ETH' ? 'wstETH' : 'WBTC'}"`));
    assert.equal(history.market, market);
    assert.equal(history.snapshots[1].ratio, 45318576060452136n);
    assert.equal(history.startAt, start);
    assert.equal(history.endAt, now / 1000 - 60);
    assert.ok(history.averageRatio! > 0n);
  }
});

test('supported range bounds use the selected period and retain a preceding baseline', async () => {
  const nowAt = Math.floor(now / 1000);
  const windows = [
    ['1M', 30 * 86_400], ['3M', 90 * 86_400], ['6M', 180 * 86_400], ['1Y', 365 * 86_400],
  ] as const;
  for (const [range, seconds] of windows) {
    const rangeStart = indexedAt - seconds;
    const paddedStart = nowAt - seconds - 86_400;
    let query = '';
    const history = await readBorrowFundingHistory('ETH', { now, range, fetch: async (_url, options) => {
      query = JSON.parse(options!.body as string).query;
      return Response.json(result([
        row(rangeStart - 90, '500'), row(rangeStart - 10, '0'),
        row(rangeStart + 5, '100'), row(nowAt - 65, '200'),
      ], [row(paddedStart - 10, '600')]));
    } });
    assert.match(query, new RegExp(`timestamp_gte: "${paddedStart}"`));
    assert.match(query, /timestamp_lt:/);
    assert.equal(history.snapshots[0].timestamp, rangeStart - 10);
    assert.equal(history.startAt, rangeStart);
    assert.equal(history.endAt - history.startAt, seconds);
    assert.equal(history.endAt, nowAt - 60);
    const expected = (100n * BigInt(history.endAt - rangeStart - 10) + 200n * 5n) / BigInt(history.endAt - rangeStart);
    assert.equal(history.averageRatio, expected);
  }
});

test('an index delay cannot drop a rate change at the beginning of a 365-day window', async () => {
  const annual = 10n ** 18n;
  const reply = result([
    row(start - 2, annual.toString()), row(start + 30, '0'),
  ], [row(queryStart - 1, '0')]);
  const history = await readBorrowFundingHistory('ETH', { now, fetch: fetcher(reply) });
  assert.equal(history.averageRatio, annual * 30n / (365n * 86_400n));
  assert.equal(history.averageRatio, averageBorrowFundingRatio(history.snapshots, indexedAt - 365 * 86400, indexedAt));
  const partial = await readBorrowFundingHistory('ETH', { now, fetch: fetcher(result([row(start + 30, '1')], [])) });
  assert.equal(partial.startAt, start + 30);
  assert.equal(partial.averageRatio, null);
});

test('All loads from the first indexed observation and time-weights the full long interval', async () => {
  const endAt = Math.floor(now / 1000) - 60;
  const middle = endAt - 200 * 86_400;
  const last = endAt - 10;
  let query = '';
  const history = await readBorrowFundingHistory('ETH', { now, range: 'All', fetch: async (_url, options) => {
    query = JSON.parse(options!.body as string).query;
    return Response.json({ data: {
      _meta: { block: { number: 26263102, timestamp: endAt }, hasIndexingErrors: false },
      snapshots: [row(100, '0'), row(middle, '100'), row(last, '200')],
    } });
  } });
  assert.match(query, /timestamp_gte: "1"/);
  assert.doesNotMatch(query, /previous:/);
  assert.equal(history.startAt, 100);
  assert.equal(history.endAt, endAt);
  const expected = (100n * BigInt(last - middle) + 200n * BigInt(endAt - last)) / BigInt(endAt - 100);
  assert.equal(history.averageRatio, expected);
});

test('All keeps reading at the same block when the index passes 8,000 rows', async () => {
  const page = (offset: number) => Array.from({ length: 1000 }, (_, i) => row(start + offset + i, '123'));
  const calls: string[] = [];
  const history = await readBorrowFundingHistory('ETH', { now, range: 'All', fetch: async (_url, options) => {
    const query = JSON.parse(options!.body as string).query;
    calls.push(query);
    if (calls.length === 1) return Response.json(result(page(0), []));
    if (calls.length === 2) {
      return Response.json({ data: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [
        'p' + (i + 1), page(1000 * (i + 1)),
      ])) });
    }
    assert.match(query, /p8: snapshots\(first: 1000, skip: 8000, block: \{number: 26263102\}/);
    return Response.json({ data: { p8: [row(start + 8000, '123')] } });
  } });
  assert.equal(calls.length, 3);
  assert.equal(history.snapshots.length, 8001);
  assert.equal(history.averageRatio, 123n);
});

test('time weighted averages preserve zero periods and stop at the indexed block', () => {
  assert.equal(averageBorrowFundingRatio([{ timestamp: 5, ratio: 0n }, { timestamp: 20, ratio: 100n }], 10, 30), 50n);
  assert.equal(averageBorrowFundingRatio([{ timestamp: 20, ratio: 100n }], 10, 30), null);
  assert.equal(averageBorrowFundingRatio([], 10, 30), null);
});

test('pagination is bound to the original index block rather than a changing latest result', async () => {
  let calls = 0;
  const fullPage = Array.from({ length: 1000 }, (_, index) => row(start + index, '1000'));
  const history = await readBorrowFundingHistory('ETH', { now, fetch: async (_url, options) => {
    calls += 1;
    if (calls === 1) return Response.json(result(fullPage));
    const query = JSON.parse(options!.body as string).query;
    assert.match(query, /skip: 1000/);
    assert.match(query, /block: \{number: 26263102\}/);
    return Response.json({ data: { snapshots: [row(start + 1001, '0')] } });
  } });
  assert.equal(calls, 2);
  assert.equal(history.snapshots.length, 1002);
});

test('malformed, stale, future, cross-market and errored index data stay unavailable', async () => {
  const bad: unknown[] = [
    { errors: [{ message: 'index error' }], ...result() },
    result([row(start, '-1')]), result([row(start, (2n ** 256n).toString())]),
    result([row(start, '1', 'WBTC')]), result([row(now / 1000 + 1, '1')]),
    result([row(start + 2, '1'), row(start + 1, '0')]),
  ];
  const indexingError = result(); indexingError.data._meta.hasIndexingErrors = true; bad.push(indexingError);
  const stale = result(); stale.data._meta.block.timestamp = now / 1000 - 86_401; bad.push(stale);
  const future = result(); future.data._meta.block.timestamp = now / 1000 + 61; bad.push(future);
  for (const reply of bad) await assert.rejects(readBorrowFundingHistory('ETH', { now, fetch: fetcher(reply) }));
  await assert.rejects(readBorrowFundingHistory('ETH', { now, fetch: async () => new Response('', { status: 503 }) }));
});

test('history aborts transport requests at its deadline', async () => {
  await assert.rejects(readBorrowFundingHistory('ETH', { now, deadlineMs: 5, fetch: async (_url, options) => new Promise((_resolve, reject) => {
    options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }) }), /aborted/);
});
