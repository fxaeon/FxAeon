import { test, expect } from '../fixtures/test';
import type { Locator } from '@playwright/test';

test.use({ telegram: false, marketPrices: true });

async function expectDetailLayout(width: number, summary: Locator, editor: Locator, tabs: Locator, content: Locator) {
  for (const region of [summary, editor, tabs, content]) await expect(region).toBeVisible();
  const [overview, action, navigation, panel] = await Promise.all(
    [summary, editor, tabs, content].map(region => region.boundingBox())
  );
  if (!overview || !action || !navigation || !panel) throw new Error('Missing workspace section');

  expect(panel.y).toBeGreaterThanOrEqual(navigation.y + navigation.height - 1);
  expect(Math.abs(panel.x - navigation.x)).toBeLessThanOrEqual(2);
  if (width >= 840) {
    expect(Math.abs(action.y - overview.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(navigation.x - overview.x)).toBeLessThanOrEqual(2);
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
    await expect(funding).toContainText('Funding & costs');
    const tabs = page.getByRole('group', { name: 'Borrow details', exact: true });
    const overview = page.getByRole('region', { name: 'fxUSD borrowing overview' });
    const editor = page.getByTestId('borrow-workspace-card');
    await expect(tabs.getByRole('button', { name: 'Rate history' })).toHaveAttribute('aria-pressed', 'true');
    await expectDetailLayout(width, overview, editor, tabs, funding);
    expect(await funding.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await funding.screenshot({ path: info.outputPath('borrow-funding.png') });
    await tabs.getByRole('button', { name: 'Risk & terms' }).click();
    await expect(funding).toBeHidden();
    const terms = page.getByRole('region', { name: 'Borrowing details', exact: true });
    await expect(page.getByRole('region', { name: 'Collateral sensitivity' })).toHaveCount(0);
    await terms.getByText('Borrowing terms & risk', { exact: true }).click();
    await expect(terms.getByRole('link', { name: 'Borrowing details', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
  test(`Earn performance follows the primary decision at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/earn');
    const performance = page.getByRole('region', { name: 'fxSAVE performance', exact: true });
    const tabs = page.getByRole('group', { name: 'Earn details', exact: true });
    const editor = page.locator('[data-result-container]').filter({ has: page.getByRole('textbox', { name: 'Amount in fxUSD' }) });
    await expect(tabs.getByRole('button', { name: 'Yield history' })).toHaveAttribute('aria-pressed', 'true');
    await expectDetailLayout(width, page.getByRole('region', { name: 'Your fxSAVE earnings' }), editor, tabs, performance);
    await tabs.getByRole('button', { name: 'Vault terms' }).click();
    await expect(performance).toBeHidden();
    await expect(page.getByRole('region', { name: 'fxSAVE details' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
  test(`Move route and delivery reflects the selected direction at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/move');
    const disclosure = page.locator('details').filter({ has: page.locator('summary', { hasText: 'Route and delivery' }) });
    await disclosure.locator('summary').click();
    const summary = disclosure.locator('summary');
    expect(await summary.evaluate(element => element.matches(':focus-visible'))).toBe(false);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(summary).toBeFocused();
    const focus = await summary.evaluate(element => {
      const style = getComputedStyle(element);
      return { visible: element.matches(':focus-visible'),
        inset: Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth) };
    });
    expect(focus.visible).toBe(true);
    expect(focus.inset).toBeLessThanOrEqual(0);
    await expect(disclosure).toContainText('Ethereum');
    await expect(disclosure).toContainText('Base');
    await expect(disclosure.getByRole('link', { name: /LayerZero Scan/ })).toHaveAttribute('href', 'https://layerzeroscan.com/');
    await expect(disclosure).not.toContainText('After review');
    await expect(disclosure).toContainText('bridge from Ethereum to Base using LayerZero');
    await page.getByRole('button', { name: 'Reverse route to Ethereum', exact: true }).click();
    await expect(disclosure).toContainText('bridge from Base to Ethereum using LayerZero');
    await disclosure.screenshot({ path: info.outputPath('move-route.png') });
    expect(await disclosure.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
