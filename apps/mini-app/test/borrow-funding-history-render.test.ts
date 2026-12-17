import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const require = createRequire(import.meta.url);
const previousCss = require.extensions['.css'];
const globalReact = globalThis as typeof globalThis & { React?: typeof React };
const previousReact = globalReact.React;
globalReact.React = React;
require.extensions['.css'] = (module, path) => { module.exports = Object.fromEntries([...readFileSync(path, 'utf8').matchAll(/\.([_a-zA-Z][\w-]*)/g)].map(match => [match[1], match[1]])); };
after(() => { if (previousCss) require.extensions['.css'] = previousCss; else delete require.extensions['.css']; if (previousReact) globalReact.React = previousReact; else Reflect.deleteProperty(globalThis, 'React'); });

test('Borrow history labels historical annualized figures as costs and exposes a keyboard-readable APR chart with eight-hour units', async () => {
  const { BorrowFundingHistory } = await import('../src/components/BorrowFundingHistory');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const now = Math.floor(Date.now() / 1000);
  const ratio = 45318576060452136n;
  client.setQueryData(['borrow-funding-history', 'ETH', '1Y'], { market: 'ETH', startAt: now - 365 * 86_400, endAt: now, indexedAt: now,
    averageRatio: ratio / 2n, snapshots: [{ timestamp: now - 30 * 86_400, ratio: 0n }, { timestamp: now - 15 * 86_400, ratio }] });
  const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(BorrowFundingHistory, { market: 'ETH' })));
  assert.match(html, /Avg Funding Cost \(1Y\)/);
  assert.match(html, /<b[^>]*>≈ 2\.2659%<\/b>/);
  assert.equal((html.match(/>≈ 2\.2659%</g) ?? []).length, 1, 'The time-weighted mean has one readout');
  assert.equal((html.match(/>1Y</g) ?? []).length, 1, 'The selected range is labelled once');
  assert.match(html, /aria-label="Value axis"><span>5%<\/span><span>2\.5%<\/span><span>0%<\/span>/);
  assert.match(html, /<time dateTime=/);
  assert.doesNotMatch(html, /Funding status/);
  assert.doesNotMatch(html, /Current cost APR|Period average/);
  assert.match(html, /Avg Funding Cost/);
  assert.match(html, /2\.2659%/);
  assert.match(html, /aria-pressed="true">1Y/);
  assert.match(html, /Funding chart units/);
  assert.match(html, /4\.5318%/);
  assert.match(html, /role="slider"/);
  assert.match(html, /aria-valuetext="[^"]*APR"/);
  assert.match(html, /https:\/\/fx\.aladdin\.club\/v2\/fxmint/);
  assert.match(html, /stETH collateral/);
  assert.doesNotMatch(html, /Gross collateral charge · stETH/);
  assert.doesNotMatch(html, /APY|Earned|Yield history/);
  client.clear();
});

test('returning Borrow renders the verified period on its very first render with a fresh QueryClient', async t => {
  const { BorrowFundingHistory } = await import('../src/components/BorrowFundingHistory');
  const { readBorrowFundingHistory, readBorrowFundingSnapshot } = await import('../src/lib/fx/borrowFundingHistory');
  const storage = new Map<string, string>();
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    setItem: (key: string, value: string) => storage.set(key, value),
    getItem: (key: string) => storage.get(key) ?? null,
  } } });
  t.after(() => { if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow); else Reflect.deleteProperty(globalThis, 'window'); });
  const readAt = Date.now() - 360_000;
  const at = Math.floor(readAt / 1000);
  const indexedAt = at - 31;
  const start = indexedAt - 365 * 86400;
  const row = (timestamp: number, fundingRate: string) => ({ timestamp: String(timestamp), fundingRate, fundingId: { type: 'wstETH' } });
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: {
    _meta: { block: { number: 123, timestamp: indexedAt }, hasIndexingErrors: false },
    previous: [row(start - 86400, '0')], snapshots: [row(start - 12, '0'), row(start + 100, '45318576060452136'), row(indexedAt, '0')],
  } }));
  const firstRender = (market: 'ETH' | 'BTC') => {
    const client = new QueryClient();
    const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(BorrowFundingHistory, { market })));
    const state = client.getQueryState(['borrow-funding-history', market, '1Y']);
    client.clear();
    return { html, state };
  };
  assert.match(firstRender('ETH').html, /Loading funding history/);
  const live = await readBorrowFundingHistory('ETH', { now: readAt });
  assert.equal(live.startAt, start);
  assert.equal(live.snapshots[0].timestamp, start - 12);
  assert.equal(storage.size, 1);
  fetch.mock.mockImplementation(async () => { throw Error('offline'); });
  const returning = firstRender('ETH');
  assert.match(returning.html, /role="slider"/);
  assert.match(returning.html, /0% APR/);
  assert.deepEqual(returning.state?.data, live);
  assert.equal(returning.state?.dataUpdatedAt, readAt);
  assert.equal(fetch.mock.callCount(), 1, 'only the cold reader requested GraphQL');
  assert.match(firstRender('BTC').html, /Loading funding history/);
  assert.equal(readBorrowFundingSnapshot('ETH', '1M'), undefined);
  assert.equal(readBorrowFundingSnapshot('ETH', '1Y', (indexedAt + 86400) * 1000), undefined);

  const [key, original] = [...storage.entries()][0];
  const saved = JSON.parse(original);
  for (const invalid of [
    '{', JSON.stringify({ ...saved, range: 'All' }), JSON.stringify({ ...saved, market: 'BTC' }),
    JSON.stringify({ ...saved, readAt: Date.now() + 60_000 }), JSON.stringify({ ...saved, indexedAt: at + 61 }),
    JSON.stringify({ ...saved, rows: [] }), JSON.stringify({ ...saved, rows: [[indexedAt + 1, '0']] }),
    JSON.stringify({ ...saved, rows: [[start - 12, '0'], [start - 1, '0']] }),
    JSON.stringify({ ...saved, rows: [[start + 3, '0'], [start + 2, '0']] }),
    JSON.stringify({ ...saved, rows: [[start, (2n ** 256n).toString()]] }),
    JSON.stringify({ ...saved, rows: [[start, 123]] }), JSON.stringify({ ...saved, rows: [[start, '-1']] }),
    JSON.stringify({ ...saved, rows: Array(16001).fill([start, '0']) }),
  ]) {
    storage.set(key, invalid);
    assert.equal(readBorrowFundingSnapshot('ETH', '1Y'), undefined);
  }
  storage.set(key, original);
  t.mock.method(window.localStorage, 'getItem', () => { throw Error('storage blocked'); });
  assert.match(firstRender('ETH').html, /Loading funding history/);
});

test('Borrow overview rounds the average APR only for display and keeps tiny charges visible', async () => {
  const { BorrowFundingHistory } = await import('../src/components/BorrowFundingHistory');
  const client = new QueryClient();
  const now = Math.floor(Date.now() / 1000);
  for (const [ratio, visible, exact] of [
    [45587500000000001n, '≈ 4.56%', '4.5587500000000001%'],
    [13950000000000000n, '≈ 1.40%', '1.395%'],
    [1n, '&lt;0.0001%', '0.0000000000000001%'],
    [0n, '0.00%', '0%'],
  ] as const) {
    client.setQueryData(['borrow-funding-history', 'ETH', '1Y'], { market: 'ETH', startAt: now - 86400, endAt: now, indexedAt: now,
      averageRatio: ratio, snapshots: [{ timestamp: now - 86400, ratio }] });
    const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(BorrowFundingHistory, { market: 'ETH', overview: true })));
    assert.ok(html.includes(`title="${exact}">${visible}</b>`), `headline for ${exact}`);
  }
  client.clear();
});

test('a one-second funding spike retains both step edges and its own inspection stop in a yearly plot', async () => {
  const { BorrowFundingHistory } = await import('../src/components/BorrowFundingHistory');
  const { averageBorrowFundingRatio } = await import('../src/lib/fx/borrowFundingHistory');
  const client = new QueryClient();
  const endAt = Math.floor(Date.now() / 1000);
  const startAt = endAt - 365 * 86_400;
  const snapshots = [
    { timestamp: startAt, ratio: 0n },
    { timestamp: startAt + 86_400, ratio: 4n * 10n ** 18n },
    { timestamp: startAt + 86_401, ratio: 0n },
  ];
  client.setQueryData(['borrow-funding-history', 'ETH', '1Y'], {
    market: 'ETH', startAt, endAt, indexedAt: endAt, snapshots, averageRatio: averageBorrowFundingRatio(snapshots, startAt, endAt),
  });
  const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(BorrowFundingHistory, { market: 'ETH' })));
  assert.match(html, /aria-valuemax="2"/);
  const trace = html.match(/<path d="([^"]+)" class="trace"/)?.[1];
  assert.ok(trace);
  const edges = [...trace.matchAll(/ H[\d.]+ V([\d.]+)/g)].map(match => Number(match[1]));
  assert.equal(edges.length, 2);
  assert.ok(edges[0] >= 14 && edges[0] < 50, 'the peak fits inside the labelled domain');
  assert.equal(edges[1], 126, 'the rate returns directly to zero');
  client.clear();
});

test('aged cached history shows unavailable with retry rather than an endless loading state', async () => {
  const { BorrowFundingHistory } = await import('../src/components/BorrowFundingHistory');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const now = Math.floor(Date.now() / 1000);
  client.setQueryData(['borrow-funding-history', 'ETH', '1Y'], { market: 'ETH', startAt: now - 30 * 86_400, endAt: now - 86_401, indexedAt: now - 86_401,
    averageRatio: 0n, snapshots: [{ timestamp: now - 30 * 86_400, ratio: 0n }] });
  const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(BorrowFundingHistory, { market: 'ETH' })));
  assert.match(html, /Funding history unavailable/);
  assert.match(html, /Retry/);
  assert.doesNotMatch(html, /Loading funding history|role="slider"/);
  client.clear();
});

test('no-cache offline history is explicit, then foreground connectivity enables bounded refreshes', async () => {
  const { transformSync } = createRequire(require.resolve('tsx/package.json'))('esbuild') as { transformSync: (source: string, options: Record<string, string>) => { code: string } };
  const funding = await import('../src/lib/fx/borrowFunding');
  const hooks: unknown[] = [];
  let index = 0;
  let effects: Array<() => void> = [];
  let queryOptions: Record<string, unknown> = {};
  const listeners = new Map<string, () => void>();
  const events = { addEventListener: (name: string, callback: () => void) => listeners.set(name, callback), removeEventListener: (name: string) => listeners.delete(name) };
  const document = { ...events, visibilityState: 'visible' };
  const navigator = { onLine: false };
  const cancellations: unknown[] = [];
  const queryClient = { getQueryData: () => undefined, cancelQueries: async (options: unknown) => { cancellations.push(options); } };
  const module = { exports: {} as { BorrowFundingHistory: (props: unknown) => React.ReactNode } };
  const source = readFileSync(new URL('../src/components/BorrowFundingHistory.tsx', import.meta.url), 'utf8');
  runInNewContext(transformSync(source, { loader: 'tsx', format: 'cjs', jsx: 'automatic' }).code, {
    module, exports: module.exports, document, window: events, navigator, Date,
    require: (name: string) => {
      if (name === 'react/jsx-runtime') return require(name);
      if (name === 'react') return {
        useId: () => 'history-test',
        useMemo: (compute: () => unknown) => compute(),
        useState: (initial: unknown) => { const slot = index++; if (!(slot in hooks)) hooks[slot] = initial; return [hooks[slot], (next: unknown) => { hooks[slot] = next; }]; },
        useEffect: (effect: () => (() => void) | undefined, deps: unknown[]) => {
          const slot = index++; const previous = hooks[slot] as { deps: unknown[]; cleanup?: () => void } | undefined;
          if (!previous || deps.some((value, i) => value !== previous.deps[i])) effects.push(() => { previous?.cleanup?.(); hooks[slot] = { deps, cleanup: effect() }; });
        },
      };
      if (name === '@tanstack/react-query') return { useQueryClient: () => queryClient, useQuery: (options: Record<string, unknown>) => { queryOptions = options; return { data: undefined, isError: false, isFetching: false, refetch: async () => undefined }; } };
      if (name === 'lucide-react') return { ExternalLink: () => null, RefreshCw: () => null };
      if (name === './InfoHelp') return { MetricLabel: ({ label }: { label: string }) => React.createElement('span', null, label) };
      if (name === './MissingValue') return { MissingValue: () => null };
      if (name === './ChartExport') return { ChartExport: () => null };
      if (name === './HistoryPlot') return require('../src/components/HistoryPlot');
      if (name === '@/lib/fx/borrowFundingHistory') return require('../src/lib/fx/borrowFundingHistory');
      if (name === './useChartWidth') return { useChartWidth: () => ({ ref: null, width: 480 }) };
      // This harness tests no-data connectivity; chart gestures run in the browser suite.
      if (name === './useChartInspection') return { useChartInspection: ({ points }: { points: unknown[] }) => {
        assert.equal(points.length, 0);
        return { index: null, dragging: false, reset: () => undefined, handlers: {} };
      } };
      if (name.endsWith('.css')) return { __esModule: true, default: {} };
      return funding;
    },
  });
  const render = () => {
    index = 0; effects = [];
    const tree = module.exports.BorrowFundingHistory({ market: 'ETH' });
    effects.forEach(effect => effect());
    return renderToStaticMarkup(tree);
  };
  render();
  const offline = render();
  assert.match(offline, /class="skeleton [^"]*" data-state="unavailable" role="img" aria-label="Offline · funding history unavailable"/);
  assert.match(offline, /<button[^>]*aria-label="Retry funding history"[^>]*disabled/);
  assert.doesNotMatch(offline, /Loading funding history/);
  assert.equal(queryOptions.enabled, false);
  assert.equal(queryOptions.refetchInterval, false);
  assert.equal(cancellations.length, 1);
  assert.equal(JSON.stringify(cancellations[0]), JSON.stringify({ queryKey: ['borrow-funding-history', 'ETH'] }));
  navigator.onLine = true; listeners.get('online')!(); render();
  assert.equal(queryOptions.enabled, true);
  assert.equal(queryOptions.refetchInterval, 300_000);
  assert.equal(cancellations.length, 1);
  document.visibilityState = 'hidden'; listeners.get('visibilitychange')!(); render();
  assert.equal(queryOptions.enabled, false);
  assert.equal(queryOptions.refetchInterval, false);
  assert.equal(cancellations.length, 2);
  hooks.forEach(hook => (hook as { cleanup?: () => void } | null)?.cleanup?.());
});
