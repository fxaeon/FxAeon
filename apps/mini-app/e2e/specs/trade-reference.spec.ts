import { expect, test } from '../fixtures/test';

test.use({ telegram: false, marketPrices: true });

test('Trade keeps sub-dollar BTC ticks distinct on the price axis', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const start = Math.floor(Date.now() / 300000) * 300 - 3600;
  const candles = Array.from({ length: 12 }, (_, i) => {
    const price = 104000 + i / 20;
    return [start + i * 300, price, price, price, price, 1];
  });
  await page.route('https://api.exchange.coinbase.com/products/BTC-USD/candles**', route => route.fulfill({ json: candles }));
  await page.addInitScript(() => {
    const labels = new Set<string>();
    Object.assign(window, { priceAxisLabels: labels });
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (/^104,000\.\d{2}$/.test(args[0])) labels.add(args[0]);
      return fillText.apply(this, args);
    };
  });
  await page.goto('/trade?market=BTC');
  const plot = page.getByRole('slider', { name: 'BTC 1D USD price chart' });
  await expect(plot).toBeVisible();
  // The last-price badge alone would supply one precise label even if the axis rounded.
  await expect.poll(() => page.evaluate(() => (window as Window & { priceAxisLabels?: Set<string> }).priceAxisLabels?.size ?? 0)).toBeGreaterThan(2);
});

test('compact Trade keeps the BTC pair and price clear of both controls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 686 });
  await page.goto('/trade?market=BTC');
  const market = page.getByRole('region', { name: 'BTC market chart' });
  const pair = market.getByRole('heading', { name: 'BTC / USD' });
  const price = market.locator('.market-chart-header .text-display');
  await expect(price).toHaveText(/\$[\d,]+\.\d{2}/);
  await page.evaluate(() => document.fonts.ready);

  for (const width of [320, 430, 519, 520, 768]) {
    await page.setViewportSize({ width, height: 686 });
    await expect(pair).toBeVisible();
    expect(await pair.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const markets = await market.getByRole('radiogroup', { name: 'Market' }).boundingBox();
    const toggle = await market.getByRole('button', { name: 'Show chart' }).boundingBox();
    const quote = await price.boundingBox();
    expect(quote!.x, `market switch at ${width}px`).toBeGreaterThanOrEqual(markets!.x + markets!.width);
    expect(quote!.x + quote!.width, `chart toggle at ${width}px`).toBeLessThanOrEqual(toggle!.x);
  }
});

test('short targets start at 1× and show the exact slider selection', async ({ page }) => {
  await page.setViewportSize({ width: 591, height: 686 });
  await page.goto('/trade', { waitUntil: 'domcontentloaded' });
  await page.getByRole('radio', { name: 'Short', exact: true }).click();
  const ticket = page.locator('.trade-ticket');
  await ticket.getByRole('button', { name: '1×', exact: true }).click();
  const slider = ticket.getByRole('slider', { name: 'Target leverage slider' });
  await expect(slider).toHaveValue('1');
  await expect(slider).toHaveAttribute('min', '1');
  await expect(ticket.getByText(/short exposure$/)).toHaveCount(0);
  await ticket.getByRole('textbox', { name: /^Amount in/ }).fill('1');
  await expect(ticket.getByRole('textbox', { name: 'Target leverage' })).toHaveCount(0);
  await slider.press('ArrowRight');
  await expect(slider).toHaveValue('1.1');
  await expect(ticket.getByText('1.1×', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'Long', exact: true }).click();
  await expect(ticket.getByText(/short exposure$/)).toHaveCount(0);
});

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

for (const width of [319, 320, 362, 390, 768, 899, 900, 1280]) {
  test(`Trade chart, ticket and support hierarchy at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/trade');
    const panel = page.getByRole('region', { name: 'ETH market chart' });
    const toggle = panel.getByRole('button', { name: /^(Show|Hide) chart$/ });
    await expect(toggle).toBeEnabled();
    const workspace = await page.locator('[data-trade-workspace]').boundingBox();
    const sideBySide = width >= 900 && workspace!.width >= 384 + 20 + 360;
    await expect(toggle).toHaveAttribute('aria-expanded', String(sideBySide));
    const measure = async () => page.evaluate(() => {
      const selectors = { layout: '[data-trade-layout]', chart: '.market-chart-panel', header: '.market-chart-header', markets: '.market-chart-market-switch', plot: '.market-chart-frame', toolbar: '.market-chart-footer', ticket: '.trade-ticket', side: '[aria-label="Position side"]', amount: '.amount-control', slider: 'input[aria-label="Target leverage slider"]', presets: '[aria-label="Leverage presets"]', conditions: '[aria-labelledby="trade-conditions-title"]', protection: 'details:has(summary svg.lucide-shield-check)' };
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
    if (!sideBySide) {
      const columnWidth = Math.min(workspace!.width, 568);
      const heading = await page.locator('.trade-page-heading').boundingBox();
      expect(initial.layout[2]).toBe(Math.round(columnWidth));
      expect(initial.layout[0]).toBe(Math.round(workspace!.x + (workspace!.width - columnWidth) / 2));
      expect(Math.round(heading!.x)).toBe(initial.layout[0]);
      expect(Math.round(heading!.width)).toBe(initial.layout[2]);
      await toggle.click();
    }
    const chart = panel.getByRole('slider');
    await expect(chart).toBeVisible();
    await expect(chart).toHaveAttribute('data-chart-style', 'line');
    await expect(chart.locator('canvas').first()).toBeVisible();
    const attribution = chart.getByTitle('Charting by TradingView');
    await expect(attribution).toBeVisible();
    await expect(attribution).toHaveAttribute('href', /^https:\/\/www\.tradingview\.com\//);
    await expect(chart).toHaveAccessibleDescription(/Use arrow keys to inspect prices/);
    await expect(panel).not.toContainText(/Latest bar|Coinbase|CoinGecko|(?:min|hr) (?:candles|closes)/i);
    const expanded = await measure();
    await info.attach('geometry', { body: JSON.stringify({ initial, expanded }), contentType: 'application/json' });
    expect(expanded.plot[3]).toBe(width <= 640 ? 168 : width < 840 ? 220 : 240);
    expect(initial.conditions[1]).toBeGreaterThan(initial.chart[1]);
    expect(initial.protection[1]).toBeGreaterThan(initial.conditions[1]);
    const ticketGap = width <= 760 ? 10 : 14;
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
    const footer = panel.locator('.market-chart-footer');
    const frames = await footer.locator('button:visible').evaluateAll(buttons => buttons.map(button => {
      const { x, y, right, width, height } = button.getBoundingClientRect();
      return { x, y, right, width, height };
    }));
    await expect(footer.getByRole('button', { name: 'Download chart', exact: true })).toBeVisible();
    for (const [index, box] of frames.entries()) {
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(Math.abs(box.y - frames[0].y)).toBeLessThan(1);
      expect(box.x).toBeGreaterThanOrEqual(index ? frames[index - 1].right - 0.5 : 0);
      expect(box.right).toBeLessThanOrEqual(width);
    }
    if (await lines.isVisible()) {
      await lines.press('ArrowRight');
      await expect(candles).toBeFocused();
      await expect(candles).toBeChecked();
    } else {
      const view = footer.getByRole('button', { name: 'Candlestick chart', exact: true });
      await view.press('Space');
      await expect(view).toHaveAttribute('aria-pressed', 'true');
    }
    await expect(chart).toHaveAttribute('data-chart-style', 'candles');
    await expect(attribution).toBeVisible();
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
    const summary = page.locator('summary', { hasText: 'How protection works' });
    await expect(summary.locator('..')).not.toHaveAttribute('open', '');
    await summary.click();
    await expect(page.getByRole('link', { name: 'How rebalancing works' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
