import { expect, test } from '@playwright/test';

// The app can still be prefetching sibling routes when the chart becomes interactive.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' });
});

for (const [market, search] of [['ETH', ''], ['BTC', '?collateral=WBTC']]) {
  test(`the exported Borrow route reuses its in-flight ${market} preload`, async ({ page, baseURL }) => {
    const origin = 'https://fxaeon.pages.dev';
    const api = '/api/borrow-funding-history';
    const requests: string[] = [];
    const directReads: string[] = [];
    await page.addInitScript((path: string) => {
      const fetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const request = new Request(input, init);
        if (new URL(request.url).pathname === path) {
          document.documentElement.dataset.historyConsumer = [request.mode, request.credentials].join('/');
        }
        return fetch(input, init);
      };
    }, api);
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        if (url.hostname === 'api.goldsky.com') directReads.push(url.href);
        return route.abort();
      }
      if (url.pathname === api) {
        requests.push(url.search);
        await held;
        const readAt = Date.now();
        const indexedAt = Math.floor(readAt / 1000) - 30;
        return route.fulfill({ json: { market, range: '1Y', readAt, indexedAt, rows: [[indexedAt - 86_400, '1'], [indexedAt, '0']] } });
      }
      // Serve the CI export under its Pages origin without reaching a deployment.
      return route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
    });
    try {
      await page.goto(origin + '/borrow' + search, { waitUntil: 'commit' });
      await expect.poll(() => requests).toEqual(['?market=' + market]);
      await expect(page.locator('html')).toHaveAttribute('data-history-consumer', 'cors/same-origin', { timeout: 20_000 });
    } finally {
      release();
    }
    await expect(page.getByRole('slider', { name: 'Explore historical gross funding' })).toBeVisible();
    expect(requests).toEqual(['?market=' + market]);
    expect(directReads).toEqual([]);
    const initiators = await page.evaluate(path => performance.getEntriesByType('resource')
      .filter(entry => new URL(entry.name).pathname === path).map(entry => (entry as PerformanceResourceTiming).initiatorType), api);
    expect(initiators).toEqual(['link']);
  });
}
