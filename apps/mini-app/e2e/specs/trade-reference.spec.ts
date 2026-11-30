import { expect, test } from '../fixtures/test';

test.use({ telegram: false, marketPrices: true });

test('Workspace Search can select ETH and BTC on the mounted Trade route', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/trade?market=BTC');
  await expect(page.getByRole('radio', { name: 'BTC', exact: true })).toBeChecked();
  for (const market of ['ETH', 'BTC'] as const) {
    await page.getByRole('textbox', { name: /^Amount in/ }).fill('0.25');
    await page.getByRole('button', { name: 'Search workspace' }).click();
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
    const initial = await measure();
    if (width < 900) await toggle.click();
    const chart = panel.getByRole('slider');
    await expect(chart).toBeVisible();
    await expect(chart.locator('g rect').first()).toBeVisible();
    const expanded = await measure();
    await info.attach('geometry', { body: JSON.stringify({ initial, expanded }), contentType: 'application/json' });
    expect(expanded.plot[3]).toBe(width < 900 ? 190 : 243);
    expect(initial.conditions[1]).toBeGreaterThan(initial.chart[1]);
    expect(initial.protection[1]).toBeGreaterThan(initial.conditions[1]);
    expect(initial.ticket[1]).toBe(width < 900 ? initial.chart[1] + initial.chart[3] + 14 : initial.chart[1]);
    if (width >= 900) expect(initial.ticket[2]).toBe(400);
    await panel.screenshot({ path: info.outputPath('candles.png') });
    await chart.focus();
    await chart.press('Home');
    await expect(chart).toHaveAttribute('aria-valuenow', '0');
    await expect(panel.locator('[data-scrub-time]')).toContainText('UTC');
    await chart.press('Escape');
    await expect(panel.locator('[data-scrub-time]')).toHaveCount(0);
    await panel.getByRole('radio', { name: 'Line chart' }).click();
    await expect(chart.locator('polyline')).toBeVisible();
    for (const range of ['1H', '7D', '30D', '1D']) {
      await panel.getByRole('radio', { name: range }).click();
      await expect(chart).toHaveAccessibleName('ETH ' + range + ' USD price chart');
    }
    await panel.screenshot({ path: info.outputPath('line.png') });
    await toggle.click();
    await expect(chart).toHaveCount(0);
    await page.getByRole('radio', { name: 'Short', exact: true }).click();
    await page.getByRole('button', { name: '3×', exact: true }).click();
    const scenario = page.getByRole('region', { name: 'What if ETH moves?' });
    await scenario.locator('summary').click();
    await scenario.getByRole('slider').fill('10');
    await expect(scenario).toContainText('-30.0%');
    await expect(page.getByRole('link', { name: 'How rebalancing works' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
