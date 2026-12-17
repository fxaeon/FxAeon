import { expect, test } from '../fixtures/test';
import { installRefinementGalleryFixtures } from '../fixtures/refinement-gallery';

test.use({ browserWallet: { initiallyConnected: true } });

test('Borrow retries unsigned preparation with both amounts intact and clears the failure on edit', async ({ page }) => {
  await installRefinementGalleryFixtures(page, 'unavailable');
  await page.goto('/borrow');
  await expect(page.getByRole('button', { name: 'Open wallet profile', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry borrowing limit' })).toBeVisible({ timeout: 20_000 });

  const collateral = page.getByRole('textbox', { name: 'Collateral in ETH' });
  const debt = page.getByRole('textbox', { name: 'fxUSD to borrow in fxUSD' });
  await collateral.fill('0.625');
  await debt.fill('456.75');

  // An unavailable limit preview still allows the first explicit preparation.
  const review = page.getByRole('button', { name: 'Review borrowing', exact: true });
  const retry = page.getByRole('button', { name: 'Retry check', exact: true });
  const failure = page.getByRole('alert').filter({ hasText: 'No transaction was sent.' });
  for (const action of [review, retry]) {
    await expect(action).toBeEnabled();
    await action.press('Enter');
    await expect(failure).toBeVisible();
    await expect(retry).toBeEnabled();
    await expect(collateral).toHaveValue('0.625');
    await expect(debt).toHaveValue('456.75');
    await expect(page.locator('[data-review-actions]')).toHaveCount(0);
  }

  await debt.fill('450');
  await expect(failure).toHaveCount(0);
  await expect(review).toBeEnabled();
  const methods = await page.evaluate(() => {
    const wallet = (window as unknown as { __wallet: { requests: { method: string }[] } }).__wallet;
    return wallet.requests.map(request => request.method);
  });
  expect(methods).not.toContain('eth_sendTransaction');
});
