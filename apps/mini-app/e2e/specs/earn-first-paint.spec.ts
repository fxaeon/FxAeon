import { test, expect, type Route } from '@playwright/test';
import { FX_SAVE_MARKET_KEY } from '../../src/lib/fxSavePublicCache';
import { FX_SAVE_APY_ENDPOINT, FX_SAVE_TOKEN_ADDRESS } from '../../src/lib/fxSaveApy';

// Use the real export and its CSP, with the hosted origin and Pages Link header.
// Hold the async Next chunks to isolate the HTML renderer from React hydration.
for (const phase of ['cold', 'pending', 'warm expiry'] as const) {
  test(`Earn static figures before hydration and through handoff: ${phase}`, async ({ page, request, baseURL }, info) => {
    test.setTimeout(90_000);
    const origin = 'https://earn-test.fxaeon.pages.dev';
    const observedAt = Date.now();
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => {
      if (msg.type() === 'error' && /hydrat|Minified React error|Content Security Policy/i.test(msg.text())) errors.push(msg.text());
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.setViewportSize({ width: 368, height: 800 });
    if (phase !== 'cold') {
      await page.clock.install({ time: observedAt });
      await page.clock.pauseAt(observedAt + 10_000);
    }
    await page.addInitScript(({ key, stamp, warm }) => {
      if (warm) localStorage.setItem(key, JSON.stringify({ apy: 0, tvlUsd: 0, observedAt: stamp - 288_000 }));
      else Object.defineProperty(window, 'localStorage', { get() { throw new Error('Storage unavailable'); } });
    }, { key: FX_SAVE_MARKET_KEY, stamp: observedAt, warm: phase === 'warm expiry' });
    const headers = await (await request.get('/_headers')).text();
    const link = headers.match(/\/earn\r?\n\s*Link:\s*([^\r\n]+)/)?.[1];
    const csp = headers.match(/^\s*Content-Security-Policy:\s*([^\r\n]+)/m)?.[1];
    expect(link).toContain('/api/fxsave-apy');
    expect(csp).toContain('frame-ancestors');
    let release!: () => void;
    const nextChunks = new Promise<void>(resolve => { release = resolve; });
    // Measure the cold skeleton before its script starts the real feed deadline.
    // A slow font or a busy test runner must not consume the five-second window.
    let startFigures!: () => void;
    const initialLayout = new Promise<void>(resolve => { startFigures = resolve; });
    const feed: Route[] = [];
    const official: Route[] = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.href === FX_SAVE_APY_ENDPOINT && phase === 'pending') {
        official.push(route);
        return;
      }
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/fxsave-apy') {
        feed.push(route);
        if (phase === 'cold') {
          // The HTTP Link header can preload the feed before the HTML is parsed.
          await initialLayout;
          await route.fulfill({ headers: { 'cache-control': 'no-store' },
            json: { apy: 6.25, tvlUsd: 12_500_000, observedAt: Date.now() } });
        }
        return;
      }
      if (url.pathname.startsWith('/_next/') && url.pathname.endsWith('.js')) await nextChunks;
      const asset = await request.get(new URL(url.pathname, baseURL).href);
      if (phase === 'cold' && url.pathname.endsWith('.js')) await initialLayout;
      await route.fulfill({ response: asset, headers: { ...asset.headers(),
        ...(url.pathname === '/earn' && { link: link!, 'content-security-policy': csp! }) } });
    });
    try {
      // Wait for the static document to be parsed. The intercepted async Next
      // chunks still cannot hydrate the page until release() below.
      await page.goto(origin + '/earn', { waitUntil: 'domcontentloaded' });
      const apy = page.locator('fx-earn-figure[data-figure="apy"]');
      const tvl = page.locator('fx-earn-figure[data-figure="tvl"]');
      const text = (el: Element) => el.shadowRoot?.textContent;
      const row = page.locator('[class*="balanceTop"]').first();
      await expect(row.getByText('Current APY', { exact: true })).toBeVisible();
      await expect(apy.locator('.skeleton')).toBeAttached();
      await page.evaluate(() => document.fonts.ready);
      const height = (await row.boundingBox())!.height;
      startFigures();
      await expect.poll(() => apy.evaluate(el => Boolean(el.shadowRoot))).toBe(true);
      await expect.poll(() => feed.length).toBe(1);
      const overview = page.getByRole('region', { name: 'fxSAVE vault overview' });
      if (phase === 'pending') {
        // Hold the actual fallback response across the provider mount. The test
        // clock controls the feed deadline independently of runner CPU speed.
        await feed[0].fulfill({ status: 503, body: '' });
        await expect.poll(() => official.length).toBe(1);
      } else if (phase === 'cold') {
        await expect.poll(() => apy.evaluate(text)).toBe('6.25%');
        await expect.poll(() => tvl.evaluate(text)).toBe('$12.5M');
        await expect(overview).toHaveCount(0);
        expect(Math.abs((await row.boundingBox())!.height - height)).toBeLessThanOrEqual(1);
        const timing = await page.evaluate(() => ({
          quoteVisibleByMs: performance.now(), firstContentfulPaintMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
          completedNextScripts: performance.getEntriesByType('resource').filter(r => r.name.includes('/_next/') && r.name.endsWith('.js')).length,
        }));
        expect(timing.completedNextScripts).toBe(0);
        await info.attach('early-quote', { contentType: 'application/json', body: JSON.stringify(timing) });
      } else if (phase === 'warm expiry') {
        await expect.poll(() => apy.evaluate(text)).toBe('0.00%');
        await expect.poll(() => tvl.evaluate(text)).toBe('$0');
        await feed[0].fulfill({ json: { apy: 70, tvlUsd: 1, observedAt: observedAt - 300_000 } });
        await page.clock.fastForward(2_000);
        await expect(apy.locator('.skeleton')).toBeVisible();
        await expect(tvl.locator('.skeleton')).toBeVisible();
        await page.clock.resume();
      }
      release();
      if (phase === 'pending') {
        await expect.poll(async () => {
          await page.clock.runFor(50);
          return overview.isVisible();
        }, { timeout: 45_000 }).toBe(true);
        await official[0].fulfill({ headers: { 'access-control-allow-origin': '*' },
          json: { code: 200, data: { fxSave: { address: FX_SAVE_TOKEN_ADDRESS, apy: 6.25, tvl: 12_500_000 } } } });
        await page.clock.resume();
        expect(official).toHaveLength(1);
      }
      await expect(overview).toBeVisible({ timeout: 45_000 });
      if (phase === 'warm expiry') {
        await expect(overview.getByRole('status', { name: 'fxSAVE APY unavailable' })).toBeAttached();
      } else {
        await expect(overview.getByText('6.25%', { exact: true })).toBeVisible();
        await expect(overview.getByText('$12.5M', { exact: true })).toBeVisible();
      }
      expect(feed).toHaveLength(1);
      expect(errors).toEqual([]);
    } finally {
      startFigures();
      release();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

test('Earn static figure slots retain their skeletons with JavaScript disabled', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: { width: 368, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto('/earn');
    for (const figure of ['apy', 'tvl']) await expect(page.locator(`fx-earn-figure[data-figure="${figure}"] .skeleton`)).toBeVisible();
  } finally { await context.close(); }
});
