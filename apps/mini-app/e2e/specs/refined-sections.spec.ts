import { test, expect } from '../fixtures/test';
import type { Locator } from '@playwright/test';

test.use({ telegram: false, marketPrices: true });

async function expectDetailLayout(width: number, summary: Locator, editor: Locator, tabs: Locator, content: Locator, product: 'earn' | 'borrow') {
  for (const region of [summary, editor, tabs, content]) await expect(region).toBeVisible();
  const [overview, action, navigation, panel] = await Promise.all(
    [summary, editor, tabs, content].map(region => region.boundingBox())
  );
  if (!overview || !action || !navigation || !panel) throw new Error('Missing workspace section');

  expect(panel.y).toBeGreaterThanOrEqual(navigation.y + navigation.height - 1);
  expect(Math.abs(panel.x - navigation.x)).toBeLessThanOrEqual(2);
  if (width >= 840) {
    if (product === 'earn') {
      expect(Math.abs(action.x - overview.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(action.y - navigation.y)).toBeLessThanOrEqual(2);
      expect(action.y).toBeGreaterThanOrEqual(overview.y + overview.height - 1);
    } else {
      expect(Math.abs(action.y - overview.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(navigation.x - overview.x)).toBeLessThanOrEqual(2);
    }
    const gap = navigation.y - (overview.y + overview.height);
    expect(gap).toBeGreaterThanOrEqual(-1);
    expect(gap).toBeLessThanOrEqual(36);
    expect(panel.x + panel.width).toBeLessThanOrEqual(action.x);
  } else {
    expect(action.y).toBeGreaterThanOrEqual(overview.y + overview.height - 1);
    expect(navigation.y).toBeGreaterThanOrEqual(action.y + action.height - 1);
  }
}

for (const width of [320, 390, 1280]) {
  test(`Borrow support sections stay readable at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/borrow');
    const funding = page.getByRole('region', { name: 'ETH borrow funding history' });
    await expect(funding).toContainText('Avg Funding Cost (1Y)');
    const tabs = page.getByRole('group', { name: 'Borrow details', exact: true });
    const overview = page.getByRole('region', { name: 'fxUSD borrowing overview' });
    const editor = page.getByTestId('borrow-workspace-card');
    await expect(tabs.getByRole('button', { name: 'Market', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expectDetailLayout(width, overview, editor, tabs, funding, 'borrow');
    expect(await funding.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await funding.screenshot({ path: info.outputPath('borrow-funding.png') });
    await tabs.getByRole('button', { name: 'Risk', exact: true }).click();
    await expect(funding).toBeHidden();
    const terms = page.getByRole('region', { name: 'Borrowing details', exact: true });
    await expect(page.getByRole('region', { name: 'Collateral sensitivity' })).toHaveCount(0);
    await expect(terms.getByRole('heading', { name: 'Market & Risk' })).toBeVisible();
    await expect(terms.getByRole('link', { name: 'Rebalancing guide', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
  test(`Earn performance follows the primary decision at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/earn');
    const performance = page.getByRole('region', { name: 'fxSAVE performance', exact: true });
    const tabs = page.getByRole('group', { name: 'Earn details', exact: true });
    const editor = page.locator('[data-result-container]').filter({ has: page.getByRole('textbox', { name: 'Amount in fxUSD' }) });
    await expect(tabs.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-pressed', 'true');
    await expectDetailLayout(width, page.getByRole('region', { name: 'fxSAVE vault overview' }), editor, tabs, performance, 'earn');
    await tabs.getByRole('button', { name: 'Configuration' }).click();
    await expect(performance).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Vault Configuration' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
  test(`Move centers the bridge ticket and quotes the chosen direction at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/move');
    const send = page.getByRole('region', { name: 'Send assets' });
    const receive = page.getByRole('region', { name: 'Receive assets' });
    await expect(send).toContainText('Ethereum');
    await expect(receive).toContainText('Base');
    await expect(page.getByText('Route and delivery', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Via LayerZero OFT', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Wallet balances by network' })).toHaveCount(0);
    const quote = page.getByRole('region', { name: 'Bridge quote' });
    await expect(quote).toHaveCount(0);
    const box = await send.boundingBox();
    const main = await page.locator('main:visible').boundingBox();
    expect(Math.abs(box!.x + box!.width / 2 - main!.x - main!.width / 2)).toBeLessThanOrEqual(2);
    const verticalOffset = () => page.locator('[data-flow-stage="input"]').evaluate(ticket => {
      const port = ticket.closest('main')!;
      const style = getComputedStyle(port);
      const frame = port.getBoundingClientRect();
      const rect = ticket.getBoundingClientRect();
      const top = rect.top - frame.top - parseFloat(style.paddingTop);
      const bottom = frame.bottom - rect.bottom - parseFloat(style.paddingBottom);
      return Math.abs(top - bottom);
    });
    await expect.poll(verticalOffset).toBeLessThanOrEqual(2);
    await page.screenshot({ path: info.outputPath('move-empty.png') });
    await page.getByRole('button', { name: 'Reverse route to Ethereum', exact: true }).click();
    await expect(send).toContainText('Base');
    await expect(receive).toContainText('Ethereum');
    await send.getByRole('textbox').fill('1');
    await expect(quote).toContainText('Minimum received');
    await expect(quote).toContainText('Bridge fee');
    await expect.poll(verticalOffset).toBeLessThanOrEqual(2);
    await page.screenshot({ path: info.outputPath('move-amount.png') });
    await expect(page.getByRole('button', { name: /Refresh quote/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
