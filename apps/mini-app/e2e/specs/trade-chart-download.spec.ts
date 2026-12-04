import { test, expect } from '../fixtures/test';
import { downloadChart } from '../fixtures/chart-download';

test('Trade downloads the selected line or candles directly with just the market title', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const start = Math.floor(Date.now() / 1800000) * 1800 - 10800;
  const candles = [[start, 91, 110, 99, 103], [start + 300, 90, 115, 103, 111], [start + 3600, 88, 112, 111, 95]];
  let recovered = false;
  await page.route('https://api.exchange.coinbase.com/products/*/candles?**', route => {
    const daily = new URL(route.request().url()).searchParams.get('granularity') === '300';
    return daily || recovered ? route.fulfill({ json: candles }) : route.fulfill({ json: [], status: 503 });
  });
  await page.goto('/trade', { waitUntil: 'domcontentloaded' });
  const region = page.getByRole('region', { name: 'ETH market chart' });
  await region.getByRole('button', { name: 'Show chart' }).click();
  const styleToggle = region.getByRole('button', { name: 'Candlestick chart' });
  if (await styleToggle.getAttribute('aria-pressed') === 'true') await styleToggle.click();
  const trigger = region.getByRole('button', { name: 'Download chart' });
  await expect(trigger).toBeEnabled();
  const printed = await page.evaluateHandle(() => {
    const labels: string[] = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (this.canvas.width === 1440 && this.canvas.height === 810) labels.push(args[0]);
      return original.apply(this, args);
    };
    return labels;
  });
  const line = await downloadChart(region);
  const date = new Date((start + 3600) * 1000).toISOString().slice(0, 10);
  expect(line.name).toBe(`fxaeon-trade-eth-usd-line-1d-${date}.png`);
  await styleToggle.click();
  await expect(styleToggle).toHaveAttribute('aria-pressed', 'true');
  const bars = await downloadChart(region);
  expect(bars.name).toBe(line.name.replace('line', 'candles'));
  expect(bars.bytes.equals(line.bytes)).toBe(false);
  const labels = await printed.jsonValue();
  for (const text of ['FxAeon', 'ETH / USD', '$95.00', '1D', 'USD', 'fxaeon.com']) {
    expect(labels.filter(label => label === text)).toHaveLength(2);
  }
  expect(labels.join(' ')).not.toMatch(/coinbase|closing price/i);
  const beforeFailure = await region.locator('.market-chart-footer').boundingBox();
  await region.getByRole('radio', { name: '7D' }).click();
  const missing = region.getByRole('status', { name: 'Market chart unavailable' });
  await expect(missing).toBeVisible();
  await expect(missing).toHaveCSS('animation-name', 'none');
  await expect(region.getByRole('button', { name: 'Retry market chart' })).toBeEnabled();
  const afterFailure = await region.locator('.market-chart-footer').boundingBox();
  expect(Math.abs(afterFailure!.y - beforeFailure!.y)).toBeLessThanOrEqual(1);
  await expect(trigger).toBeDisabled();
  recovered = true;
  await region.getByRole('button', { name: 'Retry market chart' }).click();
  await expect(region.getByRole('slider', { name: 'ETH 7D USD price chart' })).toBeVisible();
  await expect(trigger).toBeEnabled();
  const afterRetry = await region.locator('.market-chart-footer').boundingBox();
  expect(Math.abs(afterRetry!.y - beforeFailure!.y)).toBeLessThanOrEqual(1);
});
