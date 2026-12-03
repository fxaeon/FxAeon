import { expect, test, assertNoBackendRequests } from '../fixtures/test';

test.use({ telegram: false, marketPrices: true });

for (const width of [320, 390, 1280]) {
  test(`Trade protocol conditions follow the selected side at ${width}px`, async ({ page, requests }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/trade', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('radiogroup', { name: 'Position side' })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Market change' })).toHaveCount(0);
    const side = page.getByRole('radiogroup', { name: 'Position side' });
    const conditions = page.getByRole('region', { name: 'Protocol conditions' });
    await expect(conditions).toContainText('Gross funding charge');
    await expect(conditions.getByRole('status', { name: 'Long pool gross funding charge', exact: true })).toBeAttached();
    await side.getByRole('radio', { name: 'Long' }).press('ArrowRight');
    await expect(side.getByRole('radio', { name: 'Short' })).toBeChecked();
    await expect(side.getByRole('radio', { name: 'Short' })).toBeFocused();
    await expect(conditions).toContainText('Gross funding charge');
    await expect(conditions.getByRole('status', { name: 'Short pool gross funding charge', exact: true })).toBeAttached();
    await expect(conditions.getByRole('status', { name: 'Long pool gross funding charge', exact: true })).toHaveCount(0);
    await expect(conditions).toContainText('fxUSD reference');
    await expect(conditions).toContainText('Pool capacity');
    const summary = page.locator('summary', { hasText: 'How protection works' });
    await expect(summary.locator('..')).not.toHaveAttribute('open', '');
    await summary.press('Enter');
    const docs = page.getByRole('link', { name: 'How rebalancing works', exact: true });
    await expect(docs).toHaveAttribute('href', '/docs/guide/trade');
    await expect(docs).toBeVisible();
    expect(await conditions.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    assertNoBackendRequests(requests);
  });
}
