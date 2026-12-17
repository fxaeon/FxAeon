import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { configuredBrowserChannel } from './e2e_browser_channel.cjs';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(resolve(root, 'apps/mini-app/package.json'));
const { chromium, expect } = require('@playwright/test');
const browserChannel = configuredBrowserChannel();
const port = process.env.LANDING_TEST_PORT || '4319';
const origin = `http://127.0.0.1:${port}`;
const TELEGRAM = 'https://t.me/FxAeonBot?startapp=';
const WEB = 'https://fxaeon.com/';
const routes = ['trade', 'earn', 'borrow', 'move'];
const captures = resolve(root, process.env.LANDING_CAPTURE_DIR || 'artifacts/landing-review');

// Leave enough time to finish a cold reload before advancing the browser clock.
const expiryWindowMs = 15_000;
function marketFixture(mode = 'ready') {
  const now = Date.now() - (mode === 'stale' ? 360_000 : mode === 'expiring' ? 300_000 - expiryWindowMs : 0);
  // Every metric comes from f(x)'s feeds and is as current as its fetch.
  const metric = (value, sourceUrl) => ({ value, status: 'fresh', fetchedAt: now, source: 'aladdin', sourceUrl });
  const result = { status: 'ready',
    fxSaveTvlUsd: metric(12_345_678, 'https://fx.aladdin.club/earn'),
    fxSaveApy: metric(6.5, 'https://fx.aladdin.club/earn'),
    ethUsd: metric(2_500, 'https://fx.aladdin.club'),
    btcUsd: metric(80_000, 'https://fx.aladdin.club'),
  };
  if (mode === 'partial') for (const key of ['fxSaveTvlUsd', 'fxSaveApy']) result[key] = { ...result[key], value: null, status: 'unavailable' };
  return result;
}

const server = spawn(process.execPath, ['apps/landing/serve.mjs'], {
  cwd: root,
  env: { ...process.env, PORT: port },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
let browser;

function parseRgb(value) {
  const wideGamut = value.match(/color\(srgb ([^)]+)\)/);
  if (wideGamut) {
    const channels = wideGamut[1].split(/[ /]+/).filter(Boolean).map(Number);
    if (channels.length >= 3 && (channels[3] ?? 1) >= 0.99) return channels.slice(0, 3).map((channel) => channel * 255);
    return null;
  }
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) return null;
  const channels = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  if (channels.length < 3 || (channels[3] ?? 1) < 0.99) return null;
  return channels.slice(0, 3);
}

function luminance([red, green, blue]) {
  const linear = (channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

async function assertTextContrast(page, selector, label) {
  const samples = await page.locator(selector).evaluateAll((elements) => elements.flatMap((element) => {
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height || getComputedStyle(element).visibility === 'hidden') return [];
    const foreground = getComputedStyle(element).color;
    const label = `${element.tagName.toLowerCase()}.${typeof element.className === 'string' ? element.className : ''} ${element.textContent.trim().slice(0, 40)}`;
    for (let background = element; background; background = background.parentElement) {
      const color = getComputedStyle(background).backgroundColor;
      if (!/^rgba\([^)]*[, /] *0(?:\.0+)?\s*\)$/.test(color)) return [{ foreground, background: color, label }];
    }
    return [];
  }));
  assert.ok(samples.length > 0, `Expected visible ${label} text for contrast check`);
  for (const { foreground, background, label } of samples) {
    const text = parseRgb(foreground);
    const surface = parseRgb(background);
    assert.ok(text && surface, `Could not resolve ${label} colors: ${foreground} on ${background}`);
    const [high, low] = [luminance(text), luminance(surface)].sort((a, b) => b - a);
    assert.ok((high + 0.05) / (low + 0.05) >= 4.5, `${label} contrast is below 4.5:1 for ${label}: ${foreground} on ${background}`);
  }
}

async function visibleRoutes(page, selector) {
  return page.locator(selector).evaluateAll((elements) => elements.filter((element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  }).map((element) => element.getAttribute('href')));
}

async function checkNoOverflow(page, width) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    overflowing: [...document.body.querySelectorAll('*')].map((element) => ({
      name: `${element.tagName.toLowerCase()}${element.className && typeof element.className === 'string' ? `.${element.className.trim().replace(/\s+/g, '.')}` : ''}`,
      left: Math.round(element.getBoundingClientRect().left),
      right: Math.round(element.getBoundingClientRect().right),
      width: Math.round(element.getBoundingClientRect().width),
    })).filter((element) => element.right > document.documentElement.clientWidth || element.left < 0).slice(0, 12),
  }));
  assert.ok(dimensions.document <= dimensions.viewport && dimensions.body <= dimensions.viewport,
    `Horizontal overflow at ${width}px: ${JSON.stringify(dimensions)}`);
}

async function checkProductSelection(page) {
  const rail = page.locator('.product-grid');
  const pressed = page.locator('[data-product][aria-pressed="true"]');
  const step = await rail.evaluate(node => node.children[1].offsetLeft - node.children[0].offsetLeft);
  const position = () => rail.evaluate(node => node.scrollLeft);
  const select = async index => {
    const selected = await page.locator(`[data-product="${index}"]`).evaluate(button => {
      button.click();
      return button.getAttribute('aria-pressed');
    });
    assert.equal(selected, 'true', 'Product selection is synchronous');
  };

  // Control the frame clock so interruption always falls inside a move, even on slow CI.
  await rail.evaluate(node => node.scrollTo({ left: 0, behavior: 'instant' }));
  await expect(pressed).toHaveText('Trade');
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 5_000)));
  await select(3);
  await page.clock.runFor(32);
  const intermediate = await position();
  assert.ok(intermediate > 0 && intermediate < 3 * step, 'The rail is between cards');
  await expect(pressed).toHaveText('Move');
  await select(1);
  await page.clock.runFor(300);
  assert.equal(await position(), step, 'The latest tap wins');
  await expect(pressed).toHaveText('Earn');

  await select(3);
  await rail.dispatchEvent('pointerdown');
  await page.clock.runFor(300);
  assert.equal(await position(), step, 'Pointer input cancels the pending move');
  await expect(pressed).toHaveText('Earn');
  await expect(rail).toHaveCSS('scroll-snap-type', 'x mandatory');

  await select(3);
  await page.clock.runFor(32);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
  assert.equal(await position(), 3 * step, 'Switching to reduced motion completes the selection immediately');
  await select(0);
  assert.equal(await position(), 0, 'Reduced motion jumps directly to the selected card');
  await page.clock.runFor(300);
  assert.equal(await position(), 0, 'Cancelled frames cannot move the rail later');
  await page.clock.resume();
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (server.exitCode !== null) throw new Error(`Landing server exited with ${server.exitCode}`);
    try {
      const response = await fetch(origin);
      if (response.ok) { ready = true; break; }
    } catch { /* The child has not bound its port yet. */ }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  assert.ok(ready, `Landing server did not become ready at ${origin}`);
  assert.equal((await fetch(`${origin}/api/market-data?source=untrusted`)).status, 400, 'Local preview invokes the same closed-source API handler');
  assert.equal((await fetch(`${origin}/api/market-data`, { method: 'POST' })).status, 405);

  browser = await chromium.launch({ headless: true, ...(browserChannel ? { channel: browserChannel } : {}) });
  const errors = [];
  const externalRequests = [];
  const fontRequests = new Set();
  const failedResponses = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  let feedMode = 'ready';
  const firstFeed = Promise.withResolvers();
  await context.route('**/api/market-data', async route => {
    await firstFeed.promise;
    if (feedMode === 'offline') return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
    return route.fulfill({ json: marketFixture(feedMode) });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== origin) externalRequests.push(url.href);
    if (request.resourceType() === 'font') fontRequests.add(url.pathname);
  });
  page.on('response', response => { if (response.status() >= 400 && !response.url().endsWith('/api/market-data')) failedResponses.push(response.url()); });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.fonts.ready);
  const projection = page.locator('[data-earn-projection]');
  const earnVisual = page.locator('.earn-visual');
  const placeholder = page.locator('[data-earn-status]');
  await expect(projection).toBeHidden();
  await expect(placeholder).toHaveRole('status');
  await expect(placeholder).toHaveText('Loading current APY…');
  await expect(placeholder).toHaveCSS('font-size', '0px');
  assert.ok((await placeholder.boundingBox()).height >= 36, 'The loading placeholder retains its space');
  const earnHeight = await earnVisual.evaluate(node => node.offsetHeight);
  firstFeed.resolve();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.equal(await page.locator('.outcome-panel').count(), 3);
  assert.match(await page.locator('body').evaluate(node => getComputedStyle(node).fontFamily), /^Geist/);
  assert.match(await page.locator('.site-header .brand').evaluate(node => getComputedStyle(node).fontFamily), /^Manrope/);
  assert.equal(await page.locator('.site-header a[href="https://fxaeon.com/"]').count(), 0, 'The header does not duplicate the hero launch action');
  const footerApp = page.locator('.footer-about .footer-launch');
  await expect(footerApp).toHaveAttribute('href', WEB);
  const footerAppBox = await footerApp.boundingBox();
  assert.ok(footerAppBox?.width >= 44 && footerAppBox?.height >= 44, 'The footer app action remains touch-sized');
  await expect(page.locator('.hero .hero-credit')).toHaveText('Built on f(x) Protocol');
  const productCards = page.locator('#products .product-card');
  assert.equal(await productCards.count(), 4);
  assert.equal(await page.locator('#products details').count(), 0, 'Products retain the compact artwork cards from the live site');
  for (const route of routes) {
    const card = page.locator(`#products .${route}-card`);
    const link = card.locator(`a[href="https://fxaeon.com/${route}"]`);
    await expect(link).toBeVisible();
    await link.focus();
    await expect(link).toBeFocused();
    assert.equal(await card.locator('.product-link').count(), 1, 'Each card has one full-card launch target');
  }
  await expect(page.locator('[data-market-value="fxSaveApy"]')).toHaveText('6.5%');
  await expect(page.locator('[data-market-value="fxSaveTvlUsd"]')).toHaveText('$12.35M');
  for (const route of ['earn', 'borrow', 'trade']) {
    await page.getByRole('tab', { name: route, exact: false }).click();
    const panel = page.locator(`#outcome-${route}`);
    await expect(panel).toBeVisible();
    await assertTextContrast(page, `#outcome-${route} h3, #outcome-${route} p`, `${route} text`);
    assert.deepEqual(await visibleRoutes(panel, 'a[href^="https://fxaeon.com/"]'), [
      `https://fxaeon.com/${route}${route === 'trade' ? '?market=ETH' : ''}`,
    ], `${route} opens the real web app on a phone`);
  }
  assert.ok(await page.locator('a[href="https://fxaeon.com/move"]').count());
  await assertTextContrast(page, 'main h1, summary, footer .footer-launch', 'dark theme');
  await assertTextContrast(page, '.hero .lede, .hero-credit, .card-copy h3, .card-copy p', 'hero and product text');
  await assertTextContrast(page, '.hero .button, .outcome-cta, .amount-presets button, .visual-label, .trade-scenarios strong', 'actions and calculator');
  const ribbons = page.locator('.hero-emblem img');
  await expect(ribbons).toHaveCount(2);
  for (const ribbon of await ribbons.all()) {
    await expect(ribbon).toBeVisible();
    const { pixels, required } = await ribbon.evaluate(async image => {
      await image.decode();
      const bitmap = await createImageBitmap(image);
      const pixels = bitmap.width;
      bitmap.close();
      return { pixels, required: Math.min(1280, Math.ceil(image.clientWidth * devicePixelRatio)) };
    });
    assert.ok(pixels >= required, 'The selected ribbon covers the display at its device pixel ratio');
  }

  await checkNoOverflow(page, 390);

  const amount = page.getByRole('textbox', { name: 'Amount in US dollars' });
  await page.getByRole('tab', { name: 'Earn', exact: true }).click();
  await expect(projection).toHaveText('$1,065.00');
  assert.equal(await earnVisual.evaluate(node => node.offsetHeight), earnHeight, 'Loading reserves the Earn result footprint');
  await expect(page.locator('[data-earn-gain]')).toHaveText('+$65.00');
  await expect(page.locator('[data-earn-checked]')).toHaveText(/APY checked \d{2}:\d{2} UTC/);
  await expect(page.locator('#outcome-earn .market-provenance a')).toBeVisible();
  await expect(page.locator('[data-earn-availability]')).toBeHidden();
  await expect(amount).toHaveAttribute('aria-describedby', 'amount-context');
  await amount.fill('1');
  await expect(page.locator('[data-earn-gain]')).toHaveText('+$0.07');
  await expect(projection).toHaveText('$1.07');
  await page.getByRole('button', { name: '$1,000', exact: true }).click();
  await amount.focus();
  await expect(amount).toHaveValue('1,000');
  await amount.press('End');
  await amount.press('Backspace');
  await expect(amount).toHaveValue('100');
  await expect(projection).toHaveText('$106.50');
  await amount.press('0');
  await amount.press('0');
  await expect(projection).toHaveText('$10,650.00');
  await amount.blur();
  await expect(amount).toHaveValue('10,000');
  await amount.focus();
  assert.equal(await page.locator('.amount-entry').evaluate(element => getComputedStyle(element).outlineStyle), 'solid', 'The amount input has one container focus ring');
  assert.equal(await amount.evaluate(element => getComputedStyle(element).outlineStyle), 'none', 'The input does not add a second ring');
  await page.getByRole('button', { name: '$100', exact: true }).focus();
  assert.equal(await page.locator('.amount-entry').evaluate(element => getComputedStyle(element).outlineStyle), 'none', 'Preset focus does not also outline the amount container');
  await page.getByRole('button', { name: '$10,000', exact: true }).click();
  await expect(projection).toHaveText('$10,650.00');
  await page.getByRole('tab', { name: 'Earn', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Borrow', exact: true })).toBeFocused();
  await expect(page.locator('[data-borrow-output]')).toHaveText('$5,000.00');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Trade', exact: true })).toBeFocused();
  await page.getByRole('button', { name: '$1,000', exact: true }).click();
  await expect(page.locator('[data-trade-exposure]')).toHaveText('$2,000.00');
  await expect(page.locator('[data-trade-up]')).toHaveText('+$200.00');
  await expect(page.locator('[data-trade-down]')).toHaveText('−$200.00');
  await page.getByRole('slider', { name: 'Leverage' }).fill('5');
  await expect(page.locator('[data-trade-exposure]')).toHaveText('$5,000.00');
  await expect(page.locator('[data-trade-down]')).toHaveText('−$500.00');
  for (const draft of ['', '0', '0.']) {
    await amount.fill(draft);
    await expect(page.locator('#amount-error')).toBeHidden();
    await expect(page.locator('[data-trade-exposure]')).toHaveText('—');
    await amount.blur();
    await expect(page.locator('#amount-error')).toBeVisible();
    await expect(amount).toHaveAttribute('aria-invalid', 'true');
  }
  for (const invalid of ['-1', '1e6', '1000001', '12.345', '12,34']) {
    await amount.fill(invalid);
    await expect(amount).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#amount-error')).toBeVisible();
    await expect(page.locator('[data-trade-exposure]')).toHaveText('—');
  }
  await amount.fill('1000.50');
  await expect(amount).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('[data-trade-exposure]')).toHaveText('$5,002.50');
  await page.getByRole('button', { name: '$1,000', exact: true }).click();

  const refresh = page.locator('[data-market-refresh]');
  const checkUnavailableEarn = async () => {
    await expect(projection).toBeVisible();
    await expect(projection).toHaveRole('status');
    await expect(projection).toHaveAccessibleName('Live APY unavailable');
    await expect(projection).toHaveText('—');
    await expect(page.locator('[data-earn-gain]')).toHaveText('—');
    await expect(page.locator('[data-earn-caption]')).toBeEmpty();
    await expect(page.locator('[data-earn-checked]')).toBeHidden();
    await expect(page.locator('[data-earn-availability]')).toBeHidden();
    assert.equal(await earnVisual.evaluate(node => node.offsetHeight), earnHeight, 'Unavailable APY keeps the Earn result footprint');
  };
  await expect(refresh).toBeHidden();
  for (const mode of ['partial', 'stale', 'offline', 'ready']) {
    feedMode = mode;
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('[data-market-value="fxSaveApy"]')).toHaveText(mode === 'ready' ? '6.5%' : '—');
    if (mode === 'ready') {
      await expect(projection).toBeVisible();
      await expect(projection).toHaveText('$1,065.00');
      await expect(projection).not.toHaveAttribute('aria-label');
      await expect(page.locator('[data-earn-availability]')).toBeHidden();
    } else {
      await checkUnavailableEarn();
      await expect(refresh).toBeVisible();
    }
    if (mode === 'partial') {
      await page.getByRole('tab', { name: 'Trade', exact: true }).click();
      await expect(page.locator('[data-trade-units]')).toContainText('$2,500.00 / ETH');
      await expect(page.locator('[data-trade-checked]')).toHaveText(/Checked \d{2}:\d{2} UTC/);
      await expect(page.locator('#outcome-trade .market-provenance a')).toBeVisible();
    }
    if (mode === 'ready') await expect(refresh).toBeHidden();
    else await expect(refresh).toBeEnabled();
  }
  await page.clock.install({ time: new Date() });
  feedMode = 'expiring';
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('[data-market-value="fxSaveApy"]')).toHaveText('6.5%');
  await page.clock.fastForward(expiryWindowMs + 1_000);
  await expect(page.locator('[data-market-value="fxSaveApy"]')).toHaveText('—');
  await checkUnavailableEarn();
  await page.getByRole('tab', { name: 'Trade', exact: true }).click();
  const conversion = page.locator('[data-trade-units]');
  await expect(conversion).toHaveText('2× on $1,000.00');
  await expect(conversion).toHaveAccessibleName(/fresh ETH price unavailable/);
  await expect(conversion).not.toHaveAttribute('data-missing');
  await expect(page.locator('#outcome-trade .market-provenance')).toBeHidden();
  await page.getByRole('slider', { name: 'Leverage' }).fill('3');
  await expect(conversion).toHaveText('3× on $1,000.00');
  await expect(page.locator('[data-trade-checked]')).toBeHidden();
  feedMode = 'ready';
  await refresh.click();
  await expect(conversion).toHaveText('≈ 1.2 ETH at $2,500.00 / ETH');
  await expect(conversion).not.toHaveAttribute('aria-label');
  await expect(page.locator('#outcome-trade .market-provenance')).toBeVisible();
  await expect(page.locator('[data-market-value="fxSaveApy"]')).toHaveText('6.5%');
  await expect(projection).toHaveText('$1,065.00');
  await expect(projection).not.toHaveAttribute('aria-label');
  await expect(page.locator('[data-earn-gain]')).toHaveText('+$65.00');
  await expect(refresh).toBeHidden();
  await expect(page.locator('[data-market-value="fxSaveApy"]')).toHaveAttribute('title', /Aladdin.*Checked.*UTC/);
  await amount.focus();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fxaeon:market-data', { detail: window.__fxaeonMarketData })));
  await expect(amount).toBeFocused();

  // The native dialog contains focus and closes on Escape, restoring the opener.
  const opener = page.locator('.site-header button[aria-haspopup="dialog"]');
  assert.ok(await opener.getAttribute('aria-label'));
  await opener.click();
  const dialog = page.locator('dialog[open]');
  assert.equal(await dialog.count(), 1);
  assert.ok(await dialog.getAttribute('aria-label'));
  await assertTextContrast(page, 'dialog a', 'dark menu');
  assert.equal(await dialog.evaluate((element) => element.open), true);
  assert.equal(await opener.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflow), 'hidden');
  assert.equal(await dialog.evaluate((element) => element.contains(document.activeElement)), true);
  // Confirm forward and reverse keyboard navigation reaches the current menu
  // links. Tab through the actual link list so removed or added destinations
  // do not leave a stale traversal count.
  const menuLinks = dialog.locator('nav[aria-label="Menu"] a[href]');
  const menuLinkCount = await menuLinks.count();
  assert.ok(menuLinkCount > 0, 'The menu exposes navigation links');
  assert.deepEqual(await menuLinks.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href'))), [
    '#products', '#outcomes', '#telegram', 'https://fxaeon.com/docs',
  ], 'The menu presents the current primary destinations');
  for (let index = 0; index < menuLinkCount; index += 1) {
    await page.keyboard.press('Tab');
    await expect(menuLinks.nth(index)).toBeFocused();
  }
  const menuLaunches = dialog.locator('.menu-actions a');
  assert.deepEqual(await visibleRoutes(page, 'dialog .menu-actions a'), [WEB, TELEGRAM]);
  for (let index = 0; index < 2; index += 1) {
    await page.keyboard.press('Tab');
    await expect(menuLaunches.nth(index)).toBeFocused();
  }
  await page.keyboard.press('Shift+Tab');
  await expect(menuLaunches.first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(menuLinks.last()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(menuLinks.nth(menuLinkCount - 2)).toBeFocused();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.site-menu').open);
  await page.waitForFunction(() => document.querySelector('.menu-toggle').getAttribute('aria-expanded') === 'false');
  assert.equal(await opener.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.menu-toggle')), true);
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).overflow), 'hidden');
  await opener.click();
  const sectionLink = dialog.locator('a[href^="#"]').first();
  const destination = await sectionLink.getAttribute('href');
  assert.ok(destination);
  await sectionLink.click();
  await page.waitForFunction((hash) => !document.querySelector('dialog').open && location.hash === hash, destination);
  await checkNoOverflow(page, 390);
  await opener.click();
  await page.setViewportSize({ width: 820, height: 900 });
  await expect(page.locator('.site-menu')).not.toBeVisible();
  await expect(opener).toHaveAttribute('aria-expanded', 'false');
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).overflow), 'hidden', 'Resizing an open menu restores page scrolling');
  await expect(page.locator('.nav-links a').first()).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });

  // Old light-theme preferences are cleared and the landing stays dark-only.
  assert.equal(await page.locator('.theme-toggle').count(), 0);
  assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'), '#000000');
  await page.evaluate(() => localStorage.setItem('fxaeon-theme', 'light'));
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark', 'The landing remains dark-only after reload');
  assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'), '#000000');
  assert.equal(await page.evaluate(() => localStorage.getItem('fxaeon-theme')), null, 'Legacy theme preference is removed');

  // Device routing depends on CSS capability, and narrow screens remain usable.
  for (const width of [320, 360, 390, 430, 760, 820, 860, 861, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin, { waitUntil: 'networkidle' });
    await checkNoOverflow(page, width);
    assert.ok(await page.locator('.calculator-controls').evaluate(controls => controls.scrollWidth <= controls.clientWidth),
      `Calculator controls fit within the panel at ${width}px`);
    const heroFits = await page.locator('.hero').evaluate(hero => {
      const copy = hero.querySelector('.hero-copy');
      const art = hero.querySelector('.hero-emblem');
      // Check layout boxes independently of the entrance transforms.
      return (copy.offsetLeft + copy.offsetWidth <= art.offsetLeft + 1
          || copy.offsetTop + copy.offsetHeight <= art.offsetTop + 1)
        && [...copy.querySelectorAll('.hero-line')].every(line =>
          line.scrollWidth <= line.clientWidth + 1 && line.clientHeight < 2 * parseFloat(getComputedStyle(line).lineHeight));
    });
    assert.ok(heroFits, 'The headline and mark have separate space at ' + width + 'px');
    assert.equal(await page.locator('.site-header a[href="https://fxaeon.com/"]').count(), 0, `The header remains free of a duplicate app action at ${width}px`);
    assert.deepEqual(await visibleRoutes(page, '.hero .actions a'), [WEB, TELEGRAM], `Web app and Mini App remain visible at ${width}px`);
    assert.equal(await page.locator('.site-header button[aria-haspopup="dialog"]').isVisible(), width <= 760, `Menu breakpoint at ${width}px`);
    const visibleNavigationCount = await page.locator('.site-header .nav-links').evaluateAll((elements) => elements.filter((element) => {
      const style = getComputedStyle(element);
      return style.display !== 'none' && style.visibility !== 'hidden' && element.getBoundingClientRect().width > 0;
    }).length);
    assert.equal(visibleNavigationCount > 0, width > 760, `Desktop navigation breakpoint at ${width}px`);
    const header = await page.locator('.site-header').boundingBox();
    assert.equal(header.x, 0, `Navigation background starts at the viewport edge at ${width}px`);
    assert.equal(Math.round(header.width), await page.evaluate(() => document.documentElement.clientWidth), `Navigation background spans the viewport at ${width}px`);
    assert.ok(header.height <= 73, `Navigation stays compact at ${width}px`);
    await amount.fill('1000000');
    await expect(amount).toHaveAttribute('aria-invalid', 'false');
    await page.getByRole('tab', { name: 'Trade', exact: true }).click();
    await page.getByRole('slider', { name: 'Leverage' }).fill('5');
    await expect(page.locator('[data-trade-exposure]')).toHaveText('$5,000,000.00');
    const brokenAmounts = await page.locator('#outcome-trade .outcome-figure, .trade-scenarios strong').evaluateAll(nodes =>
      nodes.filter(node => {
        const text = document.createRange();
        text.selectNodeContents(node);
        return text.getClientRects().length > 1 || node.scrollWidth > node.clientWidth + 1;
      }).map(node => node.textContent));
    assert.deepEqual(brokenAmounts, [], 'All currency digits fit on one line at ' + width + 'px');
    await checkNoOverflow(page, width);
    await amount.fill('1000');
    assert.deepEqual((await visibleRoutes(page, '#products .product-link')).sort(), routes.map(route => `https://fxaeon.com/${route}`).sort(), `All four product links remain reachable at ${width}px`);
    const smallTargets = await page.locator('button:visible, .actions a:visible, .outcome-cta:visible, .footer-launch:visible, .footer-directory a:visible, summary').evaluateAll(nodes => nodes.filter(node => node.getBoundingClientRect().height < 44).map(node => node.textContent));
    assert.deepEqual(smallTargets, [], `Touch targets remain 44px at ${width}px`);
  }

  // A narrow phone must show the complete usable form in the first viewport,
  // without clipping any interactive element inside its ancestors.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(origin, { waitUntil: 'networkidle' });
  for (const selector of ['.hero h1', '.hero .actions a']) {
    for (const element of await page.locator(selector).all()) {
      const box = await element.boundingBox();
      assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 568, `${selector} fits the 320px opening viewport: ${JSON.stringify(box)}`);
      if (selector !== '.hero h1') assert.ok(box.width >= 44 && box.height >= 44, `${selector} has a 44px target: ${JSON.stringify(box)}`);
      assert.equal(await element.evaluate(node => {
        const rect = node.getBoundingClientRect();
        for (let parent = node.parentElement; parent; parent = parent.parentElement) {
          const style = getComputedStyle(parent), bounds = parent.getBoundingClientRect();
          if (['hidden', 'clip'].includes(style.overflowX) && (rect.left < bounds.left || rect.right > bounds.right)) return true;
          if (['hidden', 'clip'].includes(style.overflowY) && (rect.top < bounds.top || rect.bottom > bounds.bottom)) return true;
        }
        return false;
      }), false, `${selector} is not clipped`);
    }
  }

  const reduced = await page.evaluate(() => ({
    scroll: getComputedStyle(document.documentElement).scrollBehavior,
    transition: getComputedStyle(document.querySelector('.button')).transitionDuration,
    animations: document.getAnimations().length,
  }));
  assert.equal(reduced.scroll, 'auto');
  assert.equal(reduced.transition, '0s');
  assert.equal(reduced.animations, 0, 'Reduced motion starts no CSS animations');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('html').getAttribute('data-motion'), 'on');
  assert.equal(await page.locator('.hero-line > span').first().evaluate(element => getComputedStyle(element).animationName), 'type-arrive');
  for (const route of routes) {
    const card = page.locator(`.${route}-card`);
    const link = card.locator('.product-link');
    await link.focus();
    await expect(link).toBeFocused();
    assert.equal(await card.evaluate(element => getComputedStyle(element).outlineStyle), 'solid', 'Product focus outlines the full tile');
    await card.locator('img').evaluate(image => image.decode());
  }
  await checkProductSelection(page);
  assert.equal(await page.locator('.hero-line > span').first().evaluate(element => getComputedStyle(element).animationName), 'none');
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'Reduced motion stops entrance animation');
  assert.equal(await page.locator('.site-header').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(0, 0, 0)', 'Scrolled navigation stays opaque over the page');
  assert.equal(await page.locator('.motion-toggle').count(), 0);
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('html').getAttribute('data-motion'), 'off', 'Reduced motion is respected after reload');

  // Product cards and their actions remain available on phone and desktop,
  // with reduced motion enabled.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.documentElement.dataset.motion === 'off');
  for (const width of [390, 820, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin, { waitUntil: 'networkidle' });
    const cards = page.locator('#products .product-card');
    await expect(cards).toHaveCount(4);
    for (const card of await cards.all()) {
      await expect(card).toBeVisible();
      await expect(card.locator('.product-link')).toBeVisible();
    }
    assert.deepEqual(await visibleRoutes(page, '.hero .actions a'), [WEB, TELEGRAM], `First-screen actions stay available at ${width}px`);
    await assertTextContrast(page, '.hero h1, .hero h1 span, .hero-intro .lede', `hero text at ${width}px`);
  }

  assert.deepEqual(errors, [], 'Landing threw browser errors');
  assert.deepEqual(failedResponses, [], 'No missing page assets');
  assert.deepEqual(externalRequests, [], 'Landing requested no external services');
  assert.deepEqual([...fontRequests].sort(), ['/assets/geist-latin.woff2', '/assets/manrope-en.woff2'], 'Geist for the interface and Manrope for the brand');

  const staticContext = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 700 } });
  const staticPage = await staticContext.newPage();
  await staticPage.goto(origin, { waitUntil: 'networkidle' });
  assert.deepEqual(await visibleRoutes(staticPage, '.site-header .nav-links a'), ['#products', '#outcomes', '#telegram', 'https://fxaeon.com/docs'], 'Phone navigation remains available without JavaScript');
  await expect(staticPage.locator('.menu-toggle')).toBeHidden();
  await expect(staticPage.locator('.calculator-controls')).toBeHidden();
  await expect(staticPage.locator('.outcome-frame')).toBeHidden();
  for (const route of routes) await expect(staticPage.locator(`.${route}-card .product-link`)).toHaveAttribute('href', `https://fxaeon.com/${route}`);
  assert.deepEqual(await visibleRoutes(staticPage, '.hero .actions a'), [WEB, TELEGRAM]);
  await checkNoOverflow(staticPage, 320);
  await staticPage.locator('.nav-links a[href="#products"]').click();
  await expect(staticPage).toHaveURL(`${origin}/#products`);
  await staticContext.close();

  await mkdir(captures, { recursive: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    for (const card of await page.locator('.product-card').all()) {
      await card.scrollIntoViewIfNeeded();
      await card.locator('img').evaluate(image => image.decode());
    }
    await page.locator('.product-grid').evaluate(rail => rail.scrollLeft = 0);
    await page.locator('#telegram').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.images].every(image => !image.checkVisibility() || (image.complete && image.naturalWidth > 0)));
    await page.locator('.hero').scrollIntoViewIfNeeded();
    await page.keyboard.press('Control+Home');
    await page.screenshot({ path: resolve(captures, `opening-${width}px.png`) });
    await page.screenshot({ path: resolve(captures, `landing-${width}px.png`), fullPage: true });
    await page.locator('.borrow-card').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(captures, `topbar-scrolled-${width}px.png`) });
    for (const section of ['hero', 'products', 'telegram', 'footer-frame']) {
      await page.locator(`.${section}`).screenshot({ path: resolve(captures, `${section}-${width}px.png`) });
    }
    await page.getByRole('tab', { name: 'Trade', exact: true }).click();
    await page.locator('#outcomes').screenshot({ path: resolve(captures, `calculator-trade-${width}px.png`) });
  }
  await writeFile(resolve(captures, 'fixture-note.txt'), 'Screenshots use deterministic test data: TVL$12,345,678, APY6.5%, ETH$2,500, BTC$80,000. These are test fixtures, not current market claims.\n');

console.log('Landing browser checks passed: USD scenarios, feed freshness/recovery, keyboard tabs/menu, routes, 44px targets, contrast, responsive overflow, product artwork and reduced-motion/no-JavaScript fallbacks and local-only requests.');
} finally {
  await browser?.close();
  server.kill();
}
