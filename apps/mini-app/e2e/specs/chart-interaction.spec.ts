import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { test, expect } from '../fixtures/test';
import { buildLabGlobalCss } from '../harness/portfolio-states-build';
import { downloadChart } from '../fixtures/chart-download';

test.use({ telegram: false });
const appRoot = resolve(__dirname, '../..');
const appRequire = createRequire(resolve(appRoot, 'package.json'));
const esbuild = createRequire(appRequire.resolve('tsx/package.json'))('esbuild') as {
  build(options: Record<string, unknown>): Promise<{ outputFiles: Array<{ path: string; text: string }> }>;
};
let script: string, css: string;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  const built = await esbuild.build({
    stdin: { contents: `import React, { useState } from 'react'; import { createRoot } from 'react-dom/client';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { FxSaveHistory } from './src/components/FxSaveHistory';
      import { BorrowFundingHistory, useBorrowHistoryWindow } from './src/components/BorrowFundingHistory';
      import { BorrowMarketCosts } from './src/app/borrow/BorrowMarketCosts';
      const client = new QueryClient();
      globalThis.refreshCharts = () => { globalThis.chartShift = 1; return client.invalidateQueries(); };
      function FundingCards({market}) {
        const {data, loading} = useBorrowHistoryWindow(market, '1Y');
        return <div><BorrowFundingHistory market={market}/><BorrowMarketCosts market={market} data={data} funding={null} loading={loading}/></div>;
      }
      function Lab() { const [market, setMarket] = useState('ETH'); return <><button onClick={() => setMarket(market === 'ETH' ? 'BTC' : 'ETH')}>Switch market</button>
        {location.search.includes('borrow-axis') ? <FundingCards market={market}/> : location.search.includes('borrow') ? <BorrowFundingHistory market={market}/> : <FxSaveHistory/>}</>; }
      createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><Lab/></QueryClientProvider>);`, loader: 'tsx', resolveDir: appRoot },
    absWorkingDir: appRoot, tsconfig: resolve(appRoot, 'tsconfig.json'), bundle: true, write: false,
    outfile: 'chart-lab.js', format: 'iife', platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.module.css': 'local-css', '.css': 'css' },
    plugins: [{ name: 'history-fixtures', setup(build: {
      onResolve(options: { filter: RegExp }, callback: (args: { path: string }) => unknown): void;
      onLoad(options: { filter: RegExp; namespace: string }, callback: (args: { path: string }) => unknown): void;
    }) {
      build.onResolve({ filter: /^@\/lib\/(?:fxSaveShareHistory|fx\/borrowFundingHistory)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onResolve({ filter: /^\.\/borrowMarketFees$/ }, () => ({ path: 'fees', namespace: 'fees' }));
      build.onLoad({ filter: /.*/, namespace: 'fees' }, () => ({ loader: 'js',
        contents: 'export async function readBorrowMarketFees(market) { return {market, readAt:Date.now(), borrow:3000000n, repay:0n, supply:0n, withdraw:0n}; }' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'js', resolveDir: appRoot, contents: args.path.endsWith('fxSaveShareHistory') ? `
        export const HISTORY_DAY_MS = 86400000;
        export const FX_SAVE_SHARE_HISTORY_SOURCE = 'https://etherscan.io/address/0x7743e50F534a7f9F1791DdE7dCD89F7783Eefc39#readContract';
        export async function fetchFxSaveShareHistory(signal, days) {
          const end = Math.floor(Date.now()/HISTORY_DAY_MS)*HISTORY_DAY_MS-HISTORY_DAY_MS;
          return Array.from({length:days+31}, (_,i)=>{ const day = i + (globalThis.chartShift || 0); return { timestamp:end-(days+30-day)*HISTORY_DAY_MS, price:1.1+day*.001 }; })
            .filter((_,i)=>!location.search.includes('gap') || i < 40 || i > 45);
        }` : `
        import { averageBorrowFundingRatio, readBorrowFundingHistory as readPublicHistory } from './src/lib/fx/borrowFundingHistory';
        export { averageBorrowFundingRatio, BORROW_HISTORY_MAX_INDEX_AGE_SECONDS, readBorrowFundingSnapshot } from './src/lib/fx/borrowFundingHistory';
        export async function readBorrowFundingHistory(market, {range, signal}) {
          if (location.search.includes('borrow-persistence')) return readPublicHistory(market, {range, signal});
          const endAt = Math.floor(Date.now()/86400000)*86400;
          const startAt = endAt - (range === '1M' ? 30 : 365)*86400;
          const span = endAt-startAt;
          const rows = [{timestamp:startAt-86400, ratio:100000000000000000n},
            {timestamp:startAt+span*.2, ratio:300000000000000000n},
            {timestamp:startAt+span*.9, ratio:0n}];
          if(location.search.includes('axis')) {
            rows[0].ratio = 0n;
            rows[1].ratio = 45318576060452136n;
          }
          if(location.search.includes('same-minute')) rows.splice(1, 0,
            {timestamp:startAt+30,ratio:200000000000000000n}, {timestamp:startAt+45,ratio:400000000000000000n});
          if(location.search.includes('duplicates')) rows.splice(1,1,
            {timestamp:startAt,ratio:120000000000000000n}, {timestamp:startAt,ratio:210000000000000000n},
            {timestamp:startAt+span*.2,ratio:300000000000000000n}, {timestamp:startAt+span*.2,ratio:500000000000000000n});
          if(globalThis.chartShift) rows.splice(1,0,{timestamp:startAt+span*.1,ratio:200000000000000000n});
          return {market,startAt,endAt,indexedAt:endAt,averageRatio:averageBorrowFundingRatio(rows,startAt,endAt),snapshots:rows};
        }` }));
    } }],
  });
  script = built.outputFiles.find(file => file.path.endsWith('.js'))!.text;
  css = (await buildLabGlobalCss()) + built.outputFiles.find(file => file.path.endsWith('.css'))!.text;
});

async function open(page: import('@playwright/test').Page, chart = 'earn') {
  await page.route('http://charts.test/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/fonts/manrope-variable.woff2') {
      return route.fulfill({ path: resolve(appRoot, 'public/fonts/manrope-variable.woff2'), contentType: 'font/woff2' });
    }
    return route.fulfill({ contentType: path === '/lab.js' ? 'text/javascript' : path === '/lab.css' ? 'text/css' : 'text/html',
      body: path === '/lab.js' ? script : path === '/lab.css' ? css : '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/lab.css"><div id="scroll" style="height:100dvh;overflow-y:auto"><main id="root" style="max-width:600px;margin:auto;padding:16px"></main><div style="height:1600px"></div></div><script src="/lab.js"></script>' });
  });
  await page.goto(`http://charts.test/?${chart}`);
  await expect(page.getByRole('slider')).toBeVisible();
}
const marker = (page: import('@playwright/test').Page) => page.locator('[data-chart-indicator]');

test('Borrow reload paints verified funding on its first render while GraphQL is pending', async ({ page }) => {
  const now = Math.floor(Date.now() / 1000);
  await page.clock.setFixedTime(now * 1000);
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const card = document.querySelector('[aria-label="ETH borrow funding history"]');
      if (!card) return;
      document.documentElement.dataset.firstFundingPaint = card.querySelector('[role=slider]') ? 'ready' : 'pending';
      observer.disconnect();
    });
    observer.observe(document, { subtree: true, childList: true });
  });
  const api = '**/subgraphs/fx-v2-funding/**/gn';
  await page.route(api, route => route.fulfill({ json: { data: {
    _meta: { block: { number: 123, timestamp: now - 30 }, hasIndexingErrors: false }, previous: [],
    snapshots: [{ fundingId: { type: 'wstETH' }, timestamp: String(now - 3600), fundingRate: '0' }],
  } } }));
  await open(page, 'borrow-persistence');
  await expect(page.locator('html')).toHaveAttribute('data-first-funding-paint', 'pending');
  await page.clock.setFixedTime((now + 360) * 1000);
  let heldRefresh: import('@playwright/test').Route | undefined;
  await page.route(api, route => { heldRefresh = route; });
  await page.reload();
  await expect.poll(() => Boolean(heldRefresh)).toBe(true);
  const card = page.getByRole('region', { name: 'ETH borrow funding history' });
  await expect(page.locator('html')).toHaveAttribute('data-first-funding-paint', 'ready');
  await expect(card.getByRole('slider')).toBeVisible();
  await expect(card.locator('[data-active=false] strong')).toHaveText('0% APR');
  await heldRefresh!.fulfill({ status: 503, body: '' });
  await expect(card.getByRole('slider')).toBeVisible();
});

test('Earn downloads the selected metric and range as a PNG', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await open(page, 'earn-gap');
  const region = page.getByRole('region', { name: 'fxSAVE performance' });
  const apy = await downloadChart(region);
  expect(apy.labels).toEqual(expect.arrayContaining(['fxSAVE historical APY (trailing 30 days)', '30D', '% APY']));
  expect(apy.name).toMatch(/^fxaeon-earn-fxsave-historical-apy-30d-.*\.png$/);
  await region.getByRole('button', { name: 'Share value', exact: true }).click();
  await region.getByRole('button', { name: '90D', exact: true }).click();
  const share = await downloadChart(region);
  expect(share.labels).toEqual(expect.arrayContaining(['fxSAVE share value', '90D', 'USD / fxSAVE']));
  expect(share.name).toMatch(/^fxaeon-earn-fxsave-share-value-90d-.*\.png$/);
  expect(share.bytes.equals(apy.bytes)).toBe(false);
});

test('Borrow downloads the selected period and rate unit as a PNG', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await open(page, 'borrow-duplicates');
  const region = page.getByRole('region', { name: 'ETH borrow funding history' });
  await region.getByRole('button', { name: '1M', exact: true }).click();
  const annual = await downloadChart(region);
  expect(annual.labels).toEqual(expect.arrayContaining(['ETH gross funding', '1M', '% APR']));
  expect(annual.name).toMatch(/borrow-eth-funding-apr-1m-.*\.png$/);
  await region.getByRole('button', { name: '8h', exact: true }).click();
  const periodic = await downloadChart(region);
  expect(periodic.labels).toEqual(expect.arrayContaining(['ETH gross funding', '1M', '% / 8h']));
  expect(periodic.name).toMatch(/borrow-eth-funding-8h-1m-.*\.png$/);
  expect(periodic.bytes.equals(annual.bytes)).toBe(false);
});

test('a failed chart PNG can be retried directly from the keyboard', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
      HTMLCanvasElement.prototype.toBlob = encode;
      if (this.width === 1440 && this.height === 810) { callback(null); return; }
      return encode.call(this, callback, ...args);
    };
  });
  const region = page.getByRole('region', { name: 'fxSAVE performance' });
  const trigger = region.getByRole('button', { name: 'Download chart' });
  await trigger.focus();
  await trigger.press('Enter');
  await expect(region.getByRole('alert')).toContainText('Download failed');
  await expect(trigger).toBeFocused();
  const [file] = await Promise.all([page.waitForEvent('download'), trigger.press('Enter')]);
  expect(file.suggestedFilename()).toMatch(/\.png$/);
  await expect(region.getByRole('alert')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(region.getByRole('button', { name: /CSV data|Meme PNG/ })).toHaveCount(0);
});

for (const chart of ['earn', 'borrow']) {
  test(`${chart}: date notch tracks exact keyboard readouts through refresh and context reset`, async ({ page, requests }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, chart);
    if (chart === 'earn') await page.getByRole('button', { name: 'Share value', exact: true }).click();
    const slider = page.getByRole('slider');
    await slider.focus(); await slider.press('Home'); await slider.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuenow', '1');
    const selected = await slider.getAttribute('aria-valuetext');
    const reading = chart === 'earn' ? page.locator('strong').first() : page.locator('[data-active="true"] strong');
    await expect(reading).toHaveText(chart === 'earn' ? '$1.131' : '30% APR');
    const readoutNode = await reading.elementHandle();
    const guide = marker(page).locator('line');
    const notchId = await slider.locator('marker').getAttribute('id');
    await expect(guide).toHaveCSS('marker-end', `url("#${notchId}")`);
    await expect(guide).not.toHaveCSS('opacity', '0');
    await expect(marker(page)).toHaveCSS('transition-duration', '0s');
    await expect(marker(page).locator('circle')).toHaveCSS('transition-duration', '0s');
    expect(await reading.evaluate(node => node.getAnimations().length)).toBe(0);
    const bounds = (await slider.boundingBox())!;
    await page.mouse.move(bounds.x + 10, bounds.y + 75); await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width + 6, bounds.y + 75);
    await expect(slider).toHaveAttribute('aria-valuenow', chart === 'earn' ? '30' : '2');
    await expect(marker(page)).toHaveCSS('transition-duration', '0s');
    await page.mouse.up();
    await expect(marker(page).locator('line')).toHaveCSS('opacity', '0');
    await slider.press('Home'); await slider.press('ArrowRight');
    await page.evaluate(() => (window as unknown as { refreshCharts: () => Promise<void> }).refreshCharts());
    await expect(slider).toHaveAttribute('aria-valuetext', selected!);
    expect(await readoutNode!.evaluate(node => node.isConnected)).toBe(true);
    await expect(slider).toHaveAttribute('aria-valuenow', chart === 'earn' ? '0' : '2');
    await slider.press('End');
    await expect(slider).toHaveAttribute('aria-valuenow', chart === 'earn' ? '30' : '3');
    await slider.press('ArrowLeft'); await slider.press('ArrowUp');
    await expect(slider).toHaveAttribute('aria-valuenow', chart === 'earn' ? '30' : '3');
    await slider.press('Escape');
    await expect(marker(page).locator('line')).toHaveCSS('opacity', '0');
    await slider.press('Home');
    if (chart === 'earn') await page.getByRole('button', { name: '90D', exact: true }).click();
    else await page.getByRole('button', { name: 'Switch market', exact: true }).click();
    await expect(marker(page).locator('line')).toHaveCSS('opacity', '0');
    await slider.focus(); await slider.press('Home');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(marker(page)).toHaveCSS('transition-duration', '0s');
    await slider.press('End');
    expect(await marker(page).evaluate(node => node.getAnimations({ subtree: true }).length)).toBe(0);
    expect(requests.all.filter(url => /llama\.fi|defillama\.com/.test(url))).toEqual([]);
  });

  test(`${chart}: native touch capture scrubs to edges, release persists, vertical swipe scrolls`, async ({ page }, testInfo) => {
    await open(page, chart);
    const slider = page.getByRole('slider');
    const bounds = (await slider.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 7 }] });
    const y = bounds.y + 70;
    await touch('touchStart', bounds.x + 10, y);
    await expect(slider).toHaveAttribute('aria-valuenow', '0');
    await expect(marker(page)).toHaveAttribute('data-immediate', 'true');
    await expect(marker(page)).toHaveCSS('transition-duration', '0s');
    await touch('touchMove', bounds.x + bounds.width + 5, y);
    const last = await slider.getAttribute('aria-valuemax');
    await expect(slider).toHaveAttribute('aria-valuenow', last!);
    await touch('touchEnd', 0, 0);
    await expect(slider).toHaveAttribute('aria-valuenow', last!);
    await expect(marker(page)).not.toHaveAttribute('data-immediate');
    await page.screenshot({ path: testInfo.outputPath(`${chart}-scrub-390.png`), fullPage: false });
    // The browser's native pan-y cancels inspection; it must not trap page scrolling.
    await touch('touchStart', bounds.x + 40, y);
    for (const delta of [20, 50, 100, 150]) await touch('touchMove', bounds.x + 40, y - delta);
    await touch('touchEnd', 0, 0);
    await expect.poll(() => page.locator('#scroll').evaluate(node => node.scrollTop)).toBeGreaterThan(30);
    await expect(marker(page).locator('line')).toHaveCSS('opacity', '0');
    await cdp.detach();
  });
}

test('Earn gaps break both the trace and indicator motion; pointer cancellation resets inspection', async ({ page }) => {
  await open(page, 'earn-gap');
  await page.getByRole('button', { name: 'Share value', exact: true }).click();
  const slider = page.getByRole('slider');
  expect((await slider.locator('path').getAttribute('d'))!.split('M').length).toBeGreaterThan(2);
  await slider.focus(); await slider.press('Home');
  const old = await marker(page).elementHandle();
  await slider.press('End');
  expect(await old!.evaluate(node => node.isConnected)).toBe(false);
  const bounds = (await slider.boundingBox())!;
  await slider.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 9, button: 0, isPrimary: true, clientX: bounds.x + 8, clientY: bounds.y + 50 });
  await expect(marker(page)).toHaveAttribute('data-immediate', 'true');
  await slider.dispatchEvent('pointercancel', { pointerId: 9, pointerType: 'touch' });
  await expect(marker(page)).not.toHaveAttribute('data-immediate');
  await expect(marker(page).locator('line')).toHaveCSS('opacity', '0');
});

test('Borrow pointer holds the previous snapshot across an uneven interval and retains its real baseline date', async ({ page }) => {
  await open(page, 'borrow');
  await page.getByRole('button', { name: '8h', exact: true }).click();
  const slider = page.getByRole('slider');
  const bounds = (await slider.boundingBox())!;
  await page.mouse.move(bounds.x + 8, bounds.y + 80);
  const baseline = await slider.getAttribute('aria-valuetext');
  const baselineIso = await page.evaluate(() => new Date((Math.floor(Date.now() / 86_400_000) - 366) * 86_400_000).toISOString());
  expect(baseline).toContain(baselineIso);
  await page.mouse.move(bounds.x + 8 + (bounds.width - 16) * .85, bounds.y + 80);
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
  await expect(slider).toHaveAttribute('aria-valuetext', /0.0273% per eight hours/);
  await page.mouse.move(bounds.x + 8 + (bounds.width - 16) * .95, bounds.y + 80);
  await expect(slider).toHaveAttribute('aria-valuetext', /0% per eight hours/);
});

test('Borrow shows seconds only between distinct snapshots in the same UTC minute', async ({ page }) => {
  await open(page, 'borrow-same-minute');
  const clock = page.locator('time');
  const slider = page.getByRole('slider');
  await expect(clock).not.toContainText('UTC');
  await slider.focus();
  await slider.press('Home');
  await expect(clock).toContainText('00:00 UTC');
  for (const seconds of ['30', '45']) {
    await slider.press('ArrowRight');
    await expect(clock).toContainText(`00:00:${seconds} UTC`);
    const iso = await clock.getAttribute('datetime');
    expect(iso).toMatch(new RegExp(`T00:00:${seconds}\\.000Z$`));
    await expect(clock).toHaveAttribute('title', iso!);
    await expect(slider).toHaveAttribute('aria-valuetext', new RegExp('^' + iso!.replace('.', '\\.')));
  }
  await slider.press('Escape');
  await expect(clock).not.toContainText('UTC');
});

test('Borrow duplicate timestamps use the last held rate and every keyboard stop advances', async ({ page }) => {
  await open(page, 'borrow-duplicates');
  await page.getByRole('button', { name: '8h', exact: true }).click();
  const slider = page.getByRole('slider');
  await expect(slider).toHaveAttribute('aria-valuemax', '2');
  await slider.focus(); await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuenow', '0');
  await expect(slider).toHaveAttribute('aria-valuetext', /≈ 0.0191% per eight hours/);
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
  await expect(slider).toHaveAttribute('aria-valuetext', /≈ 0.0456% per eight hours/);
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', '2');
  await expect(slider).toHaveAttribute('aria-valuetext', /0% per eight hours/);
  await slider.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
  const bounds = (await slider.boundingBox())!;
  await page.mouse.move(bounds.x + 8 + (bounds.width - 16) * .85, bounds.y + 80);
  await expect(slider).toHaveAttribute('aria-valuetext', /≈ 0.0456% per eight hours/);
});

test('Borrow step marker snaps both coordinates without ever animating the new rate at an earlier time', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, 'borrow');
  const slider = page.getByRole('slider');
  await slider.focus(); await slider.press('Home');
  const frames = await slider.evaluate(async node => {
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const frames = [];
    for (let i = 0; i < 4; i++) {
      await new Promise(requestAnimationFrame);
      const group = node.querySelector<SVGGElement>('[data-chart-indicator]')!;
      const dot = group.querySelector('circle')!;
      frames.push({ x: new DOMMatrix(getComputedStyle(group).transform).e,
        targetX: parseFloat(group.style.transform.replace('translateX(', '')),
        y: new DOMMatrix(getComputedStyle(dot).transform).f,
        targetY: parseFloat(dot.style.transform.replace('translateY(', '')),
        animations: group.getAnimations({ subtree: true }).length,
        groupDuration: getComputedStyle(group).transitionDuration, dotDuration: getComputedStyle(dot).transitionDuration });
    }
    return frames;
  });
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
  for (const frame of frames) {
    expect(frame.groupDuration).toBe('0s'); expect(frame.dotDuration).toBe('0s');
    expect(frame.animations).toBe(0);
    expect(frame.x).toBeCloseTo(frame.targetX, 3); expect(frame.y).toBeCloseTo(frame.targetY, 3);
  }
});

for (const chart of ['earn', 'borrow']) {
  for (const width of [320, 368, 390, 548, 575, 1280]) {
    test(`${chart}: axes and controls fit a ${width}px viewport`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await open(page, chart);
      if (chart === 'borrow') await page.getByRole('button', { name: '8h', exact: true }).click();
      else await page.getByRole('button', { name: 'Share value', exact: true }).click();
      const slider = page.getByRole('slider');
      const region = page.getByRole('region', { name: chart === 'earn' ? 'fxSAVE performance' : 'ETH borrow funding history' });
      const dates = region.getByRole('group', { name: 'Chart dates' });
      const scale = region.getByRole('group', { name: 'Value axis' });
      await expect(scale.locator('span')).toHaveCount(3);
      await page.evaluate(() => document.fonts.ready);
      const bounds = (await slider.boundingBox())!;
      const regionBox = (await region.boundingBox())!;
      const boxes = async (labels: import('@playwright/test').Locator) =>
        labels.evaluateAll(nodes => nodes.map(node => {
          const r = document.createRange(); r.selectNodeContents(node);
          const { left, right, top, bottom } = r.getBoundingClientRect();
          return { left, right, top, bottom };
        }));
      expect(bounds.height).toBe(152);
      expect(bounds.x - regionBox.x).toBe(width <= 600 ? 16 : 22);
      const valueLabels = await boxes(scale.locator('span:visible'));
      const average = chart === 'borrow' ? region.locator('header b') : region.getByText(/^Avg /);
      const readout = (await average.boundingBox())!;
      expect(readout.y + readout.height).toBeLessThanOrEqual(bounds.y);
      const guideY = await slider.locator(':scope > line').evaluate(line => line.getBoundingClientRect().y);
      expect(guideY).toBeGreaterThanOrEqual(bounds.y + 16);
      expect(guideY).toBeLessThanOrEqual(bounds.y + 128);
      const axis = (await scale.boundingBox())!;
      expect(axis.x).toBeGreaterThanOrEqual(bounds.x + bounds.width);
      expect(axis.x + axis.width).toBeLessThanOrEqual(regionBox.x + regionBox.width);
      expect(valueLabels).toHaveLength(3);
      for (const [i, label] of valueLabels.entries()) {
        expect(label.left).toBeGreaterThanOrEqual(axis.x - 1);
        expect(label.right).toBeCloseTo(axis.x + axis.width, 0);
        expect(label.top).toBeGreaterThanOrEqual(bounds.y);
        expect(label.bottom).toBeLessThanOrEqual(bounds.y + bounds.height);
        expect(Math.abs((label.top + label.bottom) / 2 - (bounds.y + 16 + 56 * i))).toBeLessThan(3);
      }
      const dateLabels = await boxes(dates.locator('span:visible'));
      expect(dateLabels).toHaveLength(bounds.width <= 210 ? 2 : bounds.width <= 435 ? 3 : 5);
      for (const [i, label] of dateLabels.entries()) {
        expect(label.left).toBeGreaterThanOrEqual(i ? dateLabels[i - 1].right + 1 : bounds.x);
        expect(label.right).toBeLessThanOrEqual(bounds.x + bounds.width);
      }
      for (const button of await region.locator('button[aria-pressed]').all()) {
        const box = (await button.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      expect(await region.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await slider.focus();
      await slider.press('Home');
      await expect(slider).toHaveAttribute('aria-valuenow', '0');
      if (chart === 'earn') {
        const sample = region.locator('header time');
        await expect(sample).toBeVisible();
        expect((await sample.boundingBox())!.y).toBeLessThan(bounds.y);
      }
      await slider.press('Escape');
      await slider.blur();
      await region.screenshot({ path: info.outputPath(`${chart}-${width}.png`) });
    });
  }
}

test('Borrow scales the guides and time-weighted average in the selected unit and keeps the cost card separate', async ({ page }, info) => {
  await page.setViewportSize({ width: 548, height: 844 });
  await open(page, 'borrow-axis');
  const history = page.getByRole('region', { name: 'ETH borrow funding history' });
  const costs = page.getByRole('region', { name: 'Borrowing cost breakdown' });
  const ticks = history.getByRole('group', { name: 'Value axis' }).locator('span');
  const slider = history.getByRole('slider');
  await expect(ticks).toHaveText(['5%', '2.5%', '0%']);
  const average = history.locator('b');
  // 4.531857606…% applies for 70% of the covered time. The rest has a verified zero rate.
  await expect(average).toHaveText('≈ 3.1723%');
  await expect(history.locator('[data-active=false] strong')).toHaveText('0% APR');
  await expect(history.getByRole('group', { name: 'Funding chart controls', exact: true }).getByRole('group')).toHaveCount(2);
  await expect(history.getByRole('button', { name: 'About Avg Funding Cost (1Y)' })).toBeVisible();
  await slider.focus();
  await slider.press('Home');
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', /≈ 4\.5318% APR$/);
  await expect(history.locator('[data-active=true] strong')).toHaveText('≈ 4.5318% APR');
  const expectedSnapshot = await page.evaluate(() => new Date((Math.floor(Date.now() / 86_400_000) - 292) * 86_400_000).toISOString());
  await expect(history.locator('time')).toHaveAttribute('datetime', expectedSnapshot);
  await expect(history.locator('time')).toHaveAttribute('title', expectedSnapshot);
  await expect(history.locator('time')).toContainText('00:00 UTC');
  for (const width of [320, 390, 548, 575]) {
    await page.setViewportSize({ width, height: 844 });
    const historyBox = (await history.boundingBox())!;
    const costBox = (await costs.boundingBox())!;
    const gap = costBox.y - (historyBox.y + historyBox.height);
    expect(gap).toBe(16);
  }
  await slider.blur();
  const bounds = (await slider.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await history.locator('..').screenshot({ path: info.outputPath('funding-and-costs-575.png') });
  await history.getByRole('button', { name: '8h', exact: true }).click();
  await expect(ticks).toHaveText(['0.005%', '0.0025%', '0%']);
  await expect(average).toHaveText('≈ 0.0028%');
  await expect(history.getByRole('button', { name: 'About Avg Funding Cost / 8h (1Y)' })).toBeVisible();
  await slider.focus();
  await slider.press('Home');
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', /≈ 0\.0041% per eight hours$/);
});
