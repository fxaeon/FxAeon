import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { formatUsdPrice } from '../src/lib/prices';
import { tradeMarketReference } from '../src/lib/tradeMarketReference';

const file = ts.createSourceFile('MarketChart.tsx', readFileSync(new URL('../src/components/MarketChart.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX);
function component(name: string, bindings: object) {
  const declaration = file.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!;
  const code = ts.transpileModule(declaration.getText(file).replace(/^export /, '') + `\n${name};`, { compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
  return runInNewContext(code, { React, formatUsdPrice, ...bindings }) as (props: object) => React.ReactElement<any>;
}
const candles = [{ time: 100, open: 1000, close: 1100 }, { time: 302500, open: 1100, close: 1200 }, { time: 604900, open: 1200, close: 1300 }];
const snapshot = { market: 'ETH', range: '7D', currentPrice: 1300, lastClosedPrice: 1200, high: 1400, low: 900, percentChange: 30, candles };
const nothing = () => null;
function header(range: string, fresh: boolean, history = snapshot) {
  let nullState = 0;
  const Chart = component('TradeMarketChart', {
    useState: (initial: unknown) => [initial === '1D' ? range : initial === null ? nullState++ === 0 ? false : null : initial, nothing],
    useId: () => 'chart', useEffect: nothing, useChartStyle: () => ['line', nothing], useLiveCandles: () => ({ status: 'ready', snapshot: history }),
    useUsdPrices: () => ({ prices: {}, status: 'ready' }), useLiveMarketQuote: () => ({ isFresh: fresh, status: 'ready', quote: { price: 1500, percentChange24h: 5, high24h: 1600, low24h: 1450 } }),
    useTradeDayQuote: () => ({ loading: false }), tradeMarketReference, barMinutes: { '7D': 180, '1D': 30 },
    styles: {}, TokenIcon: nothing, RollingFigure: ({ value }: { value: unknown }) => value,
    ValueOrSkeleton: ({ value }: { value: unknown }) => value, TradeMarketPlot: nothing, ChartExport: nothing, ChartSkeleton: nothing,
    BarChart3: nothing, ChartCandlestick: nothing, ChevronDown: nothing, RANGE_OPTIONS: [], CHART_STYLES: [], liveQuotePending: () => false,
  });
  return renderToStaticMarkup(Chart({ market: 'ETH' }));
}
test('selected-range history labels never masquerade as 24-hour statistics', () => {
  const html = header('7D', false);
  assert.match(html, /30\.00% 7D/);
  assert.match(html, /7D high/);
  assert.match(html, /7D low/);
  assert.doesNotMatch(html, /24h/);
  assert.match(header('1D', false, { ...snapshot, range: '1D' }), /24h high/);
});
test('daily chart uses the fresh ticker for its 24-hour move and extrema', () => {
  const html = header('1D', true, { ...snapshot, range: '1D' });
  assert.match(html, /5\.00% 24h/);
  assert.match(html, /24h high/);
  assert.match(html, /1,600\.00/);
  assert.doesNotMatch(html, /7D high|Last close|Latest bar|Coinbase|CoinGecko|30 min (?:candles|closes)/);
});
test('a few hours of observations do not count as a 24-hour change or high', () => {
  const html = header('1D', false, { ...snapshot, range: '1D', candles: candles.map((bar, i) => ({ ...bar, time: 100 + i * 300 })) });
  assert.doesNotMatch(html, /30\.00%|1,400\.00|900\.00/);
  assert.match(html, /1,200\.00/);
  assert.doesNotMatch(html, /1,300\.00/);
  assert.match(html, /Last close/);
});

test('previous range or market data cannot appear under the newly selected range labels', () => {
  assert.doesNotMatch(header('30D', false), /30\.00%|1,400\.00|900\.00/);
  assert.doesNotMatch(header('7D', false, { ...snapshot, market: 'BTC' }), /30\.00%|1,400\.00|900\.00/);
});
test('switching away from one day keeps a live spot but labels the selected range change', () => {
  const html = header('7D', true);
  assert.match(html, /30\.00% 7D/);
  assert.match(html, /1,500\.00/);
  assert.doesNotMatch(html, /Last close/);
  assert.doesNotMatch(html, /5\.00% 24h/);
});

test('UTC buckets retain the first open, last close and all observed extremes across gaps', () => {
  const file = ts.createSourceFile('TradeMarketPlot.tsx', readFileSync(new URL('../src/components/TradeMarketPlot.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX);
  const group = file.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'groupTradeBars')!;
  const fn = runInNewContext(ts.transpileModule(group.getText(file).replace(/^export /, '') + '\ngroupTradeBars;', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText);
  const bar = (time: number, open: number, high: number, low: number, close: number) => ({ time, open, high, low, close });
  const source = [bar(1800, 10, 15, 8, 11), bar(2100, 11, 13, 7, 12), bar(7200, 9, 14, 8, 13)];
  const before = structuredClone(source);
  assert.deepEqual(JSON.parse(JSON.stringify(fn(source, 30))), [
    { ...bar(2100, 10, 15, 7, 12), timestamp: 1800 }, { ...source[2], timestamp: 7200 },
  ]);
  assert.deepEqual(source, before);
});
