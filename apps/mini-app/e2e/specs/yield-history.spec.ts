import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { test, expect } from '../fixtures/test';
import { installEarnMarketFixture } from '../fixtures/earn-market';
import { buildLabGlobalCss } from '../harness/portfolio-states-build';

test.use({ telegram: false });
const appRoot = resolve(__dirname, '../..');
const appRequire = createRequire(resolve(appRoot, 'package.json'));
const esbuild = createRequire(appRequire.resolve('tsx/package.json'))('esbuild') as { build(options: Record<string, unknown>): Promise<{ outputFiles: Array<{ path: string; text: string }> }> };
let script: string;
let css: string;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  const built = await esbuild.build({
    stdin: { contents: `import React from 'react'; import { createRoot } from 'react-dom/client';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { FxSaveHistory } from './src/components/FxSaveHistory';
      import { warmEarnHistory } from './src/lib/fxSaveHistoryQuery';
      if (new URLSearchParams(location.search).get('mode') === 'deferred') warmEarnHistory(new AbortController().signal);
      createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><FxSaveHistory /></QueryClientProvider>);`, loader: 'tsx', resolveDir: appRoot },
    absWorkingDir: appRoot, tsconfig: resolve(appRoot, 'tsconfig.json'), bundle: true, write: false,
    outfile: 'nav-lab.js', format: 'iife', platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.module.css': 'local-css', '.css': 'css' },
    plugins: [{ name: 'nav-fixture', setup(build: {
      onResolve(options: { filter: RegExp }, callback: () => unknown): void;
      onLoad(options: { filter: RegExp; namespace: string }, callback: () => unknown): void;
    }) {
      build.onResolve({ filter: /^@\/lib\/fxSaveShareHistory$/ }, () => ({ path: 'nav', namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ loader: 'js', contents: `
        export const HISTORY_DAY_MS = 86400000;
        export const FX_SAVE_SHARE_HISTORY_SOURCE = 'https://etherscan.io/address/0x7743e50F534a7f9F1791DdE7dCD89F7783Eefc39#readContract';
        export async function fetchFxSaveShareHistory(signal, days, options) {
          if (days === 30) (globalThis.__budgets ??= []).push(options?.deadlineMs);
          globalThis.__navReads = (globalThis.__navReads ?? 0) + 1;
          const mode = new URLSearchParams(location.search).get('mode');
          if (mode === 'deferred') await new Promise(resolve => addEventListener('release-' + days, resolve, {once:true}));
          if (globalThis.__navFailure) throw Error('Archive unavailable');
          const count = mode === 'short' ? 20 : days + 31;
          const end = Math.floor(Date.now()/HISTORY_DAY_MS)*HISTORY_DAY_MS - (mode === 'stale' ? 4*HISTORY_DAY_MS : 0);
          if (mode === 'baseline') {
            return Array.from({length:count}, (_,i) => {
              const daysAgo = count - 1 - i;
              return {timestamp:end-daysAgo*HISTORY_DAY_MS, price:daysAgo === 60 || daysAgo === 120 ? .99 : 1};
            });
          }
          return Array.from({length:count}, (_,i)=>({timestamp:end-(count-1-i)*HISTORY_DAY_MS, price:mode === 'irregular' ? 1+i*i/100000 : 1.1*Math.pow(mode === 'negative' ? .92 : 1.08,i/365)}))
            .filter((_,i) => (mode !== 'irregular' || i !== days + 8) && (mode !== 'gap' || i < 40 || i > 45) && (mode !== 'lagging-yield' || (i !== 29 && i !== 30)));
        }` }));
    } }],
  });
  script = built.outputFiles.find(file => file.path.endsWith('.js'))!.text;
  css = (await buildLabGlobalCss()) + built.outputFiles.find(file => file.path.endsWith('.css'))!.text;
});

async function openChart(page: import('@playwright/test').Page, mode = '') {
  // Each fixture represents a different archive. Reloads within one fixture retain its cache.
  const origin = `http://${mode || 'history'}.nav.test`;
  await page.route(`${origin}/**`, route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/fonts/manrope-variable.woff2') {
      return route.fulfill({ path: resolve(appRoot, 'public/fonts/manrope-variable.woff2'), contentType: 'font/woff2' });
    }
    return route.fulfill({ contentType: path === '/lab.js' ? 'text/javascript' : path === '/lab.css' ? 'text/css' : 'text/html',
      body: path === '/lab.js' ? script : path === '/lab.css' ? css : '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/lab.css"><main id="root" style="max-width:520px;margin:auto;padding:16px"></main><script src="/lab.js"></script>' });
  });
  await page.goto(`${origin}/?mode=${mode}`);
}

test('a returning visitor sees verified history while the archive is offline', async ({ page }) => {
  const noon = new Date();
  noon.setUTCHours(12, 0, 0, 0);
  await page.clock.setFixedTime(noon);
  await openChart(page);
  const chart = page.getByRole('region', { name: 'fxSAVE performance' });
  await expect(chart.getByRole('slider')).toBeVisible();
  await expect(page.getByRole('region', { name: 'APY Breakdown' }).locator('dd').last()).toHaveText('8.00%');
  // Force a background refresh while the cached daily observations are still current.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage).filter(key => key.includes(':nav:v1:'))) {
      const snapshot = JSON.parse(localStorage.getItem(key)!);
      snapshot.readAt -= 2 * 60 * 60_000;
      localStorage.setItem(key, JSON.stringify(snapshot));
    }
  });
  await page.addInitScript(() => { (window as Window & { __navFailure?: boolean }).__navFailure = true; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => (window as Window & { __navReads?: number }).__navReads)).toBe(2);
  await expect(chart.getByRole('slider')).toBeVisible();
  await expect(chart.getByRole('heading')).toHaveAccessibleName('Historical APY 8.00%');
  await chart.getByRole('button', { name: '90D' }).click();
  await expect(chart.getByRole('slider')).toHaveAttribute('aria-valuemax', '90');
});

test('a saved 90D archive fills the default 30D view when only the longer range survived', async ({ page }) => {
  await openChart(page, 'deferred');
  const chart = page.getByRole('region', { name: 'fxSAVE performance' });
  await expect(chart.getByRole('status', { name: 'Loading 30-day APY history' })).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event('release-30')));
  await expect.poll(() => page.evaluate(() => (window as Window & { __navReads?: number }).__navReads)).toBe(2);
  await page.evaluate(() => dispatchEvent(new Event('release-90')));
  await expect(page.getByRole('region', { name: 'APY Breakdown' }).locator('dd').last()).toHaveText('8.00%');
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.endsWith(':nav:v1:30')) localStorage.removeItem(key);
  });
  await page.reload();
  await expect(chart.getByRole('slider')).toHaveAttribute('aria-valuemax', '30');
  await expect(chart.getByRole('heading')).toHaveAccessibleName('Historical APY 8.00%');
  await chart.getByRole('button', { name: 'Share value' }).click();
  await expect(chart.getByRole('slider')).toHaveAttribute('aria-valuemax', '30');
  expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.endsWith(':nav:v1:30')))).toBe(false);
});

for (const elapsed of [12_000, 30_000]) {
  test(`failed startup history uses the remaining budget after ${elapsed} ms`, async ({ page }) => {
    const start = Date.now();
    await page.clock.setFixedTime(start);
    await openChart(page, 'deferred');
    const chart = page.getByRole('region', { name: 'fxSAVE performance' });
    await expect(chart.getByRole('status', { name: 'Loading 30-day APY history' })).toBeVisible();
    await page.clock.setFixedTime(start + elapsed);
    await page.evaluate(() => {
      (window as Window & { __navFailure?: boolean }).__navFailure = true;
      dispatchEvent(new Event('release-30'));
    });
    const budgets = () => page.evaluate(() => (window as Window & { __budgets?: number[] }).__budgets);
    if (elapsed === 30_000) {
      await expect(chart.getByRole('status', { name: 'APY history unavailable' })).toBeVisible();
      expect(await budgets()).toEqual([30_000]);
    } else {
      await expect.poll(budgets).toEqual([30_000, 18_000]);
      await page.evaluate(() => {
        (window as Window & { __navFailure?: boolean }).__navFailure = false;
        dispatchEvent(new Event('release-30'));
      });
      await expect(chart.getByRole('slider')).toBeVisible();
    }
  });
}

test('pending history reserves its heading and preserves verified means through a range change and retry', async ({ page }, info) => {
  await openChart(page, 'deferred');
  const chart = page.getByRole('region', { name: 'fxSAVE performance' });
  const breakdown = page.getByRole('region', { name: 'APY Breakdown' });
  const reads = () => page.evaluate(() => (window as Window & { __navReads?: number }).__navReads);
  const release = (days: number) => page.evaluate(days => { dispatchEvent(new Event('release-' + days)); }, days);
  await expect.poll(reads).toBe(1);
  const skeleton = chart.getByRole('status', { name: 'Loading 30-day APY history' });
  await expect(skeleton).toBeVisible();
  expect((await skeleton.boundingBox())!.height).toBe(152);
  await expect(skeleton.locator('.missing-value-bar')).toBeVisible();
  await expect(chart.getByRole('slider')).toHaveCount(0);
  await expect(breakdown.getByText(/%|Unavailable|—/)).toHaveCount(0);
  // Match the chart columns in the phone and desktop Earn workspace.
  await page.addStyleTag({ content: '#root{max-width:659px!important}@media(max-width:360px){#root{padding-inline:10px!important}}' });
  const widths = [320, 368, 390, 1440];
  const headings = () => page.getByRole('heading').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
  const waitingHeadings = new Map<number, number[]>();
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 });
    await page.locator('#root').screenshot({ path: info.outputPath(`earn-history-waiting-${width}.png`), animations: 'disabled' });
    waitingHeadings.set(width, await headings());
  }
  await release(30);
  await expect(chart.getByRole('slider')).toBeVisible();
  await expect(breakdown.locator('dd').nth(1)).toHaveText('8.00%');
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 });
    await page.locator('#root').screenshot({ path: info.outputPath(`earn-history-ready-${width}.png`), animations: 'disabled' });
    const readyHeadings = await headings();
    waitingHeadings.get(width)!.forEach((top, index) => expect(readyHeadings[index]).toBeCloseTo(top, 0));
  }
  await expect.poll(reads).toBe(2);
  const anchors = [chart.locator('header'), chart.getByRole('group', { name: 'Performance metric' }), chart.getByRole('group', { name: 'Performance range' }), breakdown.getByRole('heading')];
  const positions = () => Promise.all(anchors.map(item => item.evaluate(node => node.getBoundingClientRect().top + scrollY)));
  const initial = await positions();
  const checkPositions = async () => {
    (await positions()).forEach((y, index) => expect(Math.abs(y - initial[index])).toBeLessThanOrEqual(1));
  };
  await chart.getByRole('button', { name: '90D' }).press('Enter');
  await expect(chart.getByRole('status', { name: 'Loading 90-day APY history' })).toBeVisible();
  await expect(chart.getByRole('slider')).toHaveCount(0);
  await expect(breakdown.locator('dd')).toHaveText(['8.00%', '8.00%', '']);
  await checkPositions();
  await page.evaluate(() => { (window as Window & { __navFailure?: boolean }).__navFailure = true; });
  await release(90);
  await expect(chart.getByRole('status', { name: 'APY history unavailable' })).toBeVisible();
  await expect(breakdown.locator('dd')).toHaveText(['8.00%', '8.00%', '']);
  await expect(breakdown.getByRole('status', { name: '90-day mean unavailable' })).toBeVisible();
  await checkPositions();
  await page.evaluate(() => { (window as Window & { __navFailure?: boolean }).__navFailure = false; });
  await page.getByRole('button', { name: /^Retry (30|90)-day APY history$/ }).click();
  await expect.poll(reads).toBe(3);
  await expect(chart.getByRole('status', { name: 'Loading 90-day APY history' })).toBeVisible();
  await checkPositions();
  await release(90);
  await expect(chart.getByRole('slider')).toHaveAttribute('aria-valuemax', '90');
  await expect(breakdown.locator('dd')).toHaveText(['8.00%', '8.00%', '8.00%']);
  await checkPositions();
});

for (const width of [320, 368, 393, 575, 1280]) {
  test(`Yield and NAV inspection fit ${width}px with touch, keyboard and reduced motion`, async ({ page, requests }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openChart(page);
    if (width === 393) await page.addStyleTag({ content: '#root{padding-inline:14px!important}' });
    const region = page.getByRole('region', { name: 'fxSAVE performance' });
    const reading = region.getByRole('heading');
    await expect(reading).toHaveAccessibleName('Historical APY 8.00%');
    await expect(reading.getByText('Historical APY', { exact: true })).toBeVisible();
    await expect(region.locator('time')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'About Historical APY', exact: true })).toBeVisible();
    const chart = page.getByRole('slider');
    await expect(chart).toHaveAccessibleName('Explore fxSAVE historical APY');
    await expect(chart).toHaveAttribute('aria-valuemax', '30');
    const breakdown = page.getByRole('region', { name: 'APY Breakdown' });
    await expect(breakdown.locator('dt')).toHaveText(['7 days', '30 days', '90 days']);
    await expect(breakdown.getByRole('heading', { name: 'APY Breakdown' })).toBeVisible();
    await expect(breakdown.getByRole('button', { name: 'About Average historical APY' })).toBeVisible();
    const periods = await breakdown.locator('dl > div').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
    for (const [index, row] of periods.entries()) {
      expect(row.left).toBe(periods[0].left);
      if (index) expect(row.top - periods[index - 1].bottom).toBeCloseTo(12, 0);
    }
    const values = await breakdown.locator('dd').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().right));
    expect(new Set(values).size).toBe(1);
    const plotBox = (await chart.boundingBox())!;
    const readoutBox = (await reading.boundingBox())!;
    for (const name of ['Performance metric', 'Performance range']) {
      const controls = (await region.getByRole('group', { name }).boundingBox())!;
      if (width <= 393) expect(controls.y).toBeGreaterThanOrEqual(readoutBox.y + readoutBox.height);
      else expect(controls.x).toBeGreaterThanOrEqual(readoutBox.x + readoutBox.width);
      expect(controls.y + controls.height).toBeLessThanOrEqual(plotBox.y);
    }
    const dates = region.getByRole('group', { name: 'Chart dates' });
    expect((await dates.boundingBox())!.y).toBeGreaterThanOrEqual(plotBox.y + plotBox.height);
    const chartHeight = plotBox.height;
    expect(chartHeight).toBe(152);
    if (width === 393) {
      const card = (await region.boundingBox())!;
      expect(card.x).toBe(14);
      expect(card.y + card.height).toBeGreaterThanOrEqual((await dates.boundingBox())!.y + (await dates.boundingBox())!.height);
      await region.screenshot({ path: testInfo.outputPath('earn-history-393.png') });
    }
    await expect(chart).toHaveAttribute('aria-valuetext', /8.00% historical APY/);
    await page.getByRole('button', { name: 'About Historical APY', exact: true }).click();
    await expect(page.getByRole('link', { name: /Performance source/ })).toHaveAttribute('href', /etherscan.io/);
    await expect(page.getByRole('dialog')).toContainText('Each point annualizes the previous 30 days');
    await expect(page.getByRole('dialog')).toContainText('Current APY is a separate estimate from f(x) Protocol');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '90D', exact: true }).click();
    await expect(chart).toHaveAttribute('aria-valuemax', '90');
    await expect(reading).toHaveAccessibleName('Historical APY 8.00%');
    await chart.focus();
    await chart.press('Home');
    await expect(chart).toHaveAttribute('aria-valuenow', '0');
    const inspectedDate = (await chart.getAttribute('aria-valuetext'))!.split(':')[0];
    const sampleDate = region.locator('time');
    await expect(sampleDate).toContainText(inspectedDate);
    const firstSampleDate = await sampleDate.getAttribute('datetime');
    await chart.press('ArrowRight');
    await expect(chart).toHaveAttribute('aria-valuenow', '1');
    await expect(sampleDate).not.toHaveAttribute('datetime', firstSampleDate!);
    await chart.press('End');
    await expect(chart).toHaveAttribute('aria-valuenow', '90');
    const bounds = (await chart.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await chart.dispatchEvent('pointerdown', { clientX: bounds.x + 9, clientY: bounds.y + 50, pointerType: 'touch', pointerId: 1, button: 0, isPrimary: true });
    await chart.dispatchEvent('pointerleave', { pointerType: 'touch' });
    await expect(chart).toHaveAttribute('aria-valuenow', '0');
    await page.getByRole('button', { name: 'Share value', exact: true }).click();
    await expect(reading).toContainText('$');
    await expect(reading.getByText('Share value', { exact: true })).toBeVisible();
    await expect(chart).toHaveAccessibleName('Explore fxSAVE share value');
    await chart.focus(); await chart.press('Home');
    await expect(chart).toHaveAttribute('aria-valuetext', /per fxSAVE/);
    await chart.press('Escape');
    await page.getByRole('button', { name: 'About Share value' }).click();
    await expect(page.getByRole('dialog')).toContainText('The share value changed by');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'APY', exact: true }).click();
    expect(await page.evaluate(() => (window as Window & { __navReads?: number }).__navReads), 'switching metric never refetches NAV').toBe(2);
    await expect(page.getByRole('button', { name: 'APY', exact: true })).toHaveAttribute('aria-pressed', 'true');

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const name of ['APY', 'Share value', '30D', '90D', 'Download chart']) {
      const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect(await page.locator('strong').first().evaluate(node => getComputedStyle(node).animationName)).toBe('none');
    if (width === 320) await page.screenshot({ path: testInfo.outputPath('earn-yield-320.png'), fullPage: true });
    await page.addInitScript(() => { (window as Window & { __navFailure?: boolean }).__navFailure = true; });
    await openChart(page, 'cold');
    await expect(page.getByRole('status', { name: 'APY history unavailable' })).toBeVisible();
    const unavailable = page.getByRole('status', { name: 'APY history unavailable' });
    expect((await unavailable.boundingBox())!.height).toBe(152);
    await expect(unavailable.locator('.missing-value-bar')).toHaveCSS('animation-name', 'none');
    expect((await page.getByRole('button', { name: /^Retry (30|90)-day APY history$/ }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => { (window as Window & { __navFailure?: boolean }).__navFailure = false; });
    await page.getByRole('button', { name: /^Retry (30|90)-day APY history$/ }).click();
    await expect(chart).toBeVisible();
    expect(requests.all.filter(url => /(?:llama\.fi|defillama\.com)/.test(url))).toEqual([]);
  });
}

test('negative historical APYs remain visible and gaps break the trace', async ({ page }) => {
  await openChart(page, 'negative');
  const chart = page.getByRole('slider');
  await expect(chart).toHaveAttribute('aria-valuetext', /-8.00% historical APY/);
  await expect(page.getByRole('region', { name: 'APY Breakdown' }).locator('dd')).toHaveText(['-8.00%', '-8.00%', '-8.00%']);
  await expect(page.getByRole('group', { name: 'Value axis' }).locator('span').last()).toContainText('-');
  await openChart(page, 'gap');
  await expect(chart).toBeVisible();
  const path = await chart.locator('path').getAttribute('d');
  expect(path!.split('M').length - 1).toBeGreaterThan(1);
});

test('complete APY windows exclude the plotted baseline and agree with the breakdown even at zero', async ({ page }) => {
  await openChart(page, 'baseline');
  const chart = page.getByRole('region', { name: 'fxSAVE performance' });
  const breakdown = page.getByRole('region', { name: 'APY Breakdown' });
  const slider = chart.getByRole('slider');
  const decline = (Math.pow(.99, 365 / 30) - 1) * 100;
  const recovery = (Math.pow(1 / .99, 365 / 30) - 1) * 100;
  for (const days of [30, 90]) {
    await chart.getByRole('button', { name: days + 'D', exact: true }).click();
    const expected = (days === 30 ? 0 : (decline + recovery) / days).toFixed(2) + '%';
    await expect(chart.getByText('Avg ' + expected, { exact: true })).toBeVisible();
    await expect(breakdown.locator('dl > div').filter({ hasText: days + ' days' }).locator('dd')).toHaveText(expected);
    await expect(chart.getByRole('heading')).toHaveAccessibleName('Historical APY 0.00%');
    const { meanY, dailyYs } = await slider.evaluate(svg => ({
      meanY: svg.querySelector<SVGLineElement>(':scope > line')!.y1.baseVal.value,
      dailyYs: svg.querySelector(':scope > path')!.getAttribute('d')!.split(' L').slice(1).map(pair => Number(pair.split(',')[1])),
    }));
    expect(dailyYs).toHaveLength(days);
    expect(meanY).toBeCloseTo(dailyYs.reduce((sum, value) => sum + value, 0) / days, 2);
  }
});

test('a gap breaks both fills and hides an incomplete APY mean while share values average observed samples', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await openChart(page, 'irregular');
  const chart = page.getByRole('region', { name: 'fxSAVE performance' });
  const slider = chart.getByRole('slider');
  for (const days of [30, 90]) {
    await chart.getByRole('button', { name: days + 'D' }).click();
    for (const metric of ['APY', 'Share value']) {
      await chart.getByRole('button', { name: metric, exact: true }).click();
      const price = (i: number) => 1 + i * i / 100000;
      const values: number[] = [];
      const missing = days + 8;
      for (let i = 30; i <= 30 + days; i++) {
        if (i === missing || (metric === 'APY' && i - 30 === missing)) continue;
        values.push(metric === 'APY' ? ((price(i) / price(i - 30)) ** (365 / 30) - 1) * 100 : price(i));
      }
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      const formatted = metric === 'APY' ? mean.toFixed(2) + '%' : mean.toLocaleString('en-US', {
        style: 'currency', currency: 'USD', maximumFractionDigits: 4,
      });
      if (metric === 'APY') {
        await expect(chart.getByText(/^Avg /)).toHaveCount(0);
      } else {
        await expect(chart.getByText('Avg ' + formatted, { exact: true })).toBeVisible();
      }
      await expect(chart.getByText(`${values.length} of ${days + 1} daily observations`, { exact: true })).toBeVisible();
      // A resize can reproject every x coordinate between Playwright calls.
      const geometry = await slider.evaluate(svg => ({
        trace: svg.querySelector(':scope > path')!.getAttribute('d')!,
        fills: Array.from(svg.querySelectorAll(':scope > polygon'), fill => fill.getAttribute('points')!),
        meanY: svg.querySelector<SVGLineElement>(':scope > line')?.y1.baseVal.value ?? null,
      }));
      const segments = geometry.trace.split('M').slice(1).map(run => run.trim().split(' L'));
      expect(segments.map(run => run.length)).toEqual([missing - 30, 30 + days - missing]);
      const fillRuns = geometry.fills.map(points => points.split(' ').slice(1, -1));
      expect(fillRuns).toEqual(segments);
      const ordinates = segments.flat().map(pair => Number(pair.split(',')[1]));
      const meanY = ordinates.reduce((sum, value) => sum + value, 0) / ordinates.length;
      if (metric === 'APY') expect(geometry.meanY).toBeNull();
      else expect(geometry.meanY).toBeCloseTo(meanY, 2);
      const idle = (await chart.boundingBox())!;
      await slider.press('Home');
      await expect(chart.locator('time')).toBeVisible();
      expect(Math.abs((await chart.boundingBox())!.height - idle.height)).toBeLessThanOrEqual(1);
      await slider.press('Escape');
    }
  }
});

test('insufficient warmup leaves Yield unavailable while valid share values remain usable', async ({ page }) => {
  await openChart(page, 'short');
  await expect(page.getByRole('status', { name: 'APY history unavailable' })).toBeVisible();
  await expect(page.getByRole('slider')).toHaveCount(0);
  await page.getByRole('button', { name: 'Share value', exact: true }).click();
  await expect(page.getByRole('slider')).toBeVisible();
  await page.getByRole('button', { name: 'About Share value' }).click();
  await expect(page.getByRole('dialog')).not.toContainText('changed by');
});

test('stale archive history cannot masquerade as a current return', async ({ page }) => {
  await openChart(page, 'stale');
  await expect(page.getByRole('status', { name: 'APY history unavailable' })).toBeVisible();
  await expect(page.getByRole('slider')).toHaveCount(0);
});

test('Yield expires on its own observation time even when newer NAV has no full return window', async ({ page }) => {
  await page.clock.install({ time: new Date(Date.UTC(2026, 10, 3)) });
  await openChart(page, 'lagging-yield');
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', /1 Nov: 8.00%/);
  const endpoint = page.locator('[data-chart-indicator] circle');
  await expect(endpoint).toBeVisible();
  const svg = page.getByRole('slider');
  // The last valid APY is two days short of the displayed NAV window.
  const plotBox = (await svg.boundingBox())!;
  const dot = (await endpoint.boundingBox())!;
  expect(dot.x + dot.width / 2 - plotBox.x).toBeCloseTo(8 + (plotBox.width - 16) * 28 / 30, 0);
  await page.clock.fastForward(86_400_001);
  await expect(page.getByRole('status', { name: 'APY history unavailable' })).toBeVisible();
  await page.getByRole('button', { name: 'Share value', exact: true }).click();
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', /3 Nov:/);
  // The missing 30-day boundary also prevents a full-range period summary.
  await page.getByRole('button', { name: 'About Share value' }).click();
  await expect(page.getByRole('dialog')).not.toContainText('changed by');
});

test('unconfigured archive reads leave the real Earn form usable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/earn');
  const history = page.getByRole('region', { name: 'fxSAVE performance' });
  const amount = page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true });
  await expect(amount).toBeVisible();
  expect(await amount.evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThan(await history.evaluate(node => node.getBoundingClientRect().top));
  const topbar = page.locator('.app-topbar');
  const initialTop = (await topbar.boundingBox())!.y;
  await history.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
  expect((await topbar.boundingBox())!.y).toBe(initialTop);
  await expect(history.getByRole('status', { name: 'APY history unavailable' })).toBeVisible();
  await amount.fill('12.5');
  await expect(amount).toHaveValue('12.5');
});

test('Earn quote omits the routine read date, survives reload and expires after five minutes', async ({ page }) => {
  const start = Date.now();
  await page.clock.setFixedTime(start);
  await installEarnMarketFixture(page, true);
  await page.goto('/earn');
  const summary = page.getByRole('region', { name: 'fxSAVE vault overview' });
  const breakdown = page.getByRole('region', { name: 'APY Breakdown' });
  await expect(summary.getByText('8.40%', { exact: true })).toBeVisible();
  await expect(breakdown.getByText('8.40%', { exact: true })).toBeVisible();
  await expect(summary.getByText(/^Read [A-Z][a-z]{2} \d/)).toHaveCount(0);
  await installEarnMarketFixture(page, false);
  await page.clock.setFixedTime(start + 65_000);
  await page.reload();
  await expect(summary.getByText('8.40%', { exact: true })).toBeVisible();
  await page.clock.setFixedTime(start + 300_000);
  await page.reload();
  await expect(summary.getByRole('status', { name: 'fxSAVE APY unavailable' })).toBeVisible();
  await expect(summary.getByText('8.40%', { exact: true })).toHaveCount(0);
  await expect(breakdown.getByRole('status', { name: 'Current vault APY unavailable' })).toBeVisible();
  await expect(breakdown.getByText('8.40%', { exact: true })).toHaveCount(0);
});
