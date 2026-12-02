import { expect, test } from '../fixtures/test';

test.use({ telegram: false, marketPrices: true });

test('Workspace Search can select ETH and BTC on the mounted Trade route', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/trade?market=BTC');
  await expect(page.getByRole('radio', { name: 'BTC', exact: true })).toBeChecked();
  for (const market of ['ETH', 'BTC'] as const) {
    await page.getByRole('textbox', { name: /^Amount in/ }).fill('0.25');
    await page.getByRole('button', { name: 'Search' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').fill('Trade ' + market);
    await dialog.getByRole('option', { name: new RegExp('Trade ' + market) }).click();
    await expect(page).toHaveURL(new RegExp('market=' + market + '$'));
    await expect(page.getByRole('radio', { name: market, exact: true })).toBeChecked();
    await expect(page.getByRole('textbox', { name: 'Amount in ' + (market === 'ETH' ? 'ETH' : 'WBTC') })).toBeEmpty();
  }
  await page.goBack();
  await expect(page.getByRole('radio', { name: 'ETH', exact: true })).toBeChecked();
});

for (const width of [320, 390, 768, 899, 900, 1280]) {
  test(`Trade chart, ticket and support hierarchy at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/trade');
    const panel = page.getByRole('region', { name: 'ETH market chart' });
    const toggle = panel.getByRole('button', { name: /chart$/ });
    await expect(toggle).toHaveAttribute('aria-expanded', String(width >= 900));
    const measure = async () => page.evaluate(() => {
      const selectors = { layout: '[data-trade-layout]', chart: '.market-chart-panel', header: '.market-chart-header', markets: '.market-chart-market-switch', plot: '.market-chart-frame', toolbar: '.market-chart-footer', ticket: '.trade-ticket', side: '[aria-label="Position side"]', amount: '.amount-control', input: '.range-control', presets: '[aria-label="Leverage presets"]', conditions: '[aria-labelledby="trade-conditions-title"]', protection: 'details:has(summary svg.lucide-shield-check)' };
      return Object.fromEntries(Object.entries(selectors).map(([key, selector]) => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return [key, [box.x, box.y, box.width, box.height].map(Math.round)];
      }));
    });
    await expect(panel.getByRole('heading', { name: 'ETH / USD' })).toBeVisible();
    await expect(panel.locator('.market-chart-token')).toBeVisible();
    await expect(panel).not.toContainText(/USD · (Live quote|Market quote|Selected bar)/);
    if (width <= 640) {
      const name = await panel.getByRole('heading').boundingBox();
      const quote = await panel.locator('.market-chart-header .text-display').boundingBox();
      expect(quote!.x).toBeGreaterThanOrEqual(name!.x + name!.width);
    }
    const initial = await measure();
    expect(initial.markets[1]).toBeGreaterThanOrEqual(initial.header[1] + initial.header[3] - 1);
    await expect(page.getByRole('heading', { name: 'Open position' })).toHaveCount(0);
    if (width < 900) await toggle.click();
    const chart = panel.getByRole('slider');
    await expect(chart).toBeVisible();
    await expect(chart).toHaveAttribute('data-chart-style', 'line');
    await expect(chart.locator('canvas').first()).toBeVisible();
    await expect(panel).not.toContainText(/Latest bar|Coinbase|CoinGecko|(?:min|hr) (?:candles|closes)/i);
    const expanded = await measure();
    await info.attach('geometry', { body: JSON.stringify({ initial, expanded }), contentType: 'application/json' });
    expect(expanded.plot[3]).toBe(width <= 640 ? 168 : width < 840 ? 220 : 240);
    expect(initial.conditions[1]).toBeGreaterThan(initial.chart[1]);
    expect(initial.protection[1]).toBeGreaterThan(initial.conditions[1]);
    const ticketGap = width <= 760 ? 10 : 14;
    // The chart may start expanded on a tablet while the sidebar leaves
    // too little workspace to place the order ticket beside it.
    const sideBySide = width >= 900 && initial.layout[2] >= 772;
    expect(initial.ticket[1]).toBe(sideBySide ? initial.chart[1] : initial.chart[1] + initial.chart[3] + ticketGap);
    if (sideBySide) {
      expect(initial.ticket[2]).toBeGreaterThanOrEqual(360);
      expect(initial.ticket[2]).toBeLessThanOrEqual(400);
      expect(initial.ticket[0]).toBeGreaterThanOrEqual(initial.chart[0] + initial.chart[2]);
    } else {
      expect(initial.ticket[0]).toBe(initial.chart[0]);
    }
    await panel.screenshot({ path: info.outputPath('line.png') });
    await chart.focus();
    await chart.press('Home');
    await expect(chart).toHaveAttribute('aria-valuenow', '0');
    await expect(panel.locator('[data-scrub-time]')).toContainText('UTC');
    await chart.press('Escape');
    await expect(panel.locator('[data-scrub-time]')).toHaveCount(0);
    const lines = panel.getByRole('radio', { name: 'Line chart' });
    const candles = panel.getByRole('radio', { name: 'Candlestick chart' });
    await lines.press('ArrowRight');
    await expect(candles).toBeFocused();
    await expect(candles).toBeChecked();
    await expect(chart).toHaveAttribute('data-chart-style', 'candles');
    await panel.screenshot({ path: info.outputPath('candles.png') });
    for (const range of ['1H', '7D', '30D', '1D']) {
      await panel.getByRole('radio', { name: range }).click();
      await expect(chart).toHaveAccessibleName('ETH ' + range + ' USD price chart');
    }
    await toggle.click();
    await expect(chart).toHaveCount(0);
    await page.getByRole('radio', { name: 'Short', exact: true }).click();
    await page.getByRole('button', { name: '3×', exact: true }).click();
    await expect(page.getByRole('slider', { name: 'Target leverage slider' })).toHaveValue('3');
    await page.locator('.trade-ticket').screenshot({ path: info.outputPath('short-ticket.png') });
    await expect(page.getByRole('link', { name: 'How rebalancing works' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
