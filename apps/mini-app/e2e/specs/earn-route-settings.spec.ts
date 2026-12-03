import { test, expect, assertNoBackendRequests } from '../fixtures/test';

test.describe('Earn route-specific settings', () => {
  test.use({ telegram: false });

  test('existing vault holdings show validated USD value without adding another TVL tile', async ({ page, requests }, testInfo) => {
    await page.route('https://api.aladdin.club/api1/concentrator_aToken_tvl_apy', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ code: 200, data: { fxSave: { address: '0x7743e50F534a7f9F1791DdE7dCD89F7783Eefc39', apy: '6.25', tvl: '12500000' } } }),
    }));
    await page.goto('/earn', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Total Deposits', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('heading', { name: '$12.5M', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'fxSAVE vault overview' }).getByText('6.25%', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Transaction settings, .*slippage$/ }).click();
    const settings = page.getByRole('dialog', { name: 'Transaction settings', exact: true });
    await expect(settings.getByRole('textbox', { name: 'Slippage tolerance percentage' })).toBeVisible();
    await expect(settings).toContainText('Reverts if price moves beyond the displayed slippage limit before confirmation.');
    await testInfo.attach('existing-vault-holdings-usd-fixture', { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    assertNoBackendRequests(requests);
  });

  for (const width of [320, 393]) {
    test(`stable deposits and instant stable withdrawals offer slippage at ${width}px`, async ({ page, requests }, testInfo) => {
      await page.setViewportSize({ width, height: 852 });
      await page.goto('/earn', { waitUntil: 'domcontentloaded' });
      const settings = page.getByRole('button', { name: /^Transaction settings,/ });
      const checkSettings = async (hasSlippage: boolean) => {
        if (!hasSlippage) { await expect(settings).toHaveCount(0); return; }
        await settings.click();
        const dialog = page.getByRole('dialog', { name: 'Transaction settings', exact: true });
        await expect(dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' })).toHaveCount(hasSlippage ? 1 : 0);
        await expect(dialog).toContainText('Reverts if price moves beyond the displayed slippage limit before confirmation.');
        await expect(dialog.getByRole('radiogroup', { name: 'Network speed' })).toHaveCount(0);
        await expect(dialog.getByText('Confirm the network fee in your wallet before signing.')).toHaveCount(0);
        const box = await dialog.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        await page.screenshot({ path: testInfo.outputPath(`settings-${hasSlippage ? 'slippage' : 'gas-only'}-${width}.png`), fullPage: true, animations: 'disabled' });
        await page.keyboard.press('Escape');
        await expect(page.locator('[role="dialog"][aria-label="Transaction settings"]')).toHaveCount(0);
        await expect(settings).toBeFocused();
      };
      for (const token of ['fxUSD', 'usdc', 'fxUSDBasePool']) {
        await page.goto(`/earn?token=${token}`, { waitUntil: 'domcontentloaded' });
        await checkSettings(token !== 'fxUSDBasePool');
        // The deposit view stays compact: limits belong to the review, not to helper copy here.
        await expect(page.getByText(/slippage/i)).toHaveCount(0);
        if (token === 'fxUSDBasePool') {
          await page.screenshot({ path: testInfo.outputPath(`base-pool-deposit-${width}.png`), fullPage: true, animations: 'disabled' });
        }
        await expect(page.getByRole('button', { name: 'Connect wallet', exact: true }).last()).toBeVisible();
      }
      for (const token of ['fxUSD', 'usdc']) {
        await page.goto(`/earn?mode=withdraw&token=${token}`, { waitUntil: 'domcontentloaded' });
        const methods = page.getByRole('group', { name: 'Withdrawal method' });
        // Queued withdrawal is the default. Slippage applies only after the
        // user explicitly selects the instant conversion route.
        await expect(methods.getByRole('radio', { name: /After cooldown/ })).toBeChecked();
        await checkSettings(false);
        await methods.getByRole('radio', { name: /^Instant/ }).locator('..').click();
        await expect(methods.getByRole('radio', { name: /^Instant/ })).toBeChecked();
        await checkSettings(true);
        await methods.getByRole('radio', { name: /After cooldown/ }).locator('..').click();
        await expect(methods.getByRole('radio', { name: /After cooldown/ })).toBeChecked();
        await expect(page.getByRole('region', { name: 'Withdrawal outcome' })).toContainText('Claim assets');
        await expect(page.getByRole('region', { name: 'Withdrawal outcome' })).toContainText('fxUSD / USDC');
        await checkSettings(false);
        await page.locator('.sticky-action-sentinel').scrollIntoViewIfNeeded();
        await expect(page.locator('.sticky-action')).not.toHaveAttribute('data-riding', 'true');
        await page.screenshot({ path: testInfo.outputPath(`queued-${token}-${width}.png`), fullPage: true, animations: 'disabled' });
        await methods.getByRole('radio', { name: /^Instant/ }).locator('..').click();
        await checkSettings(true);
        await expect(page.getByLabel('Amount in fxSAVE')).toBeEnabled();
      }
      await page.goto('/earn?mode=withdraw&token=fxUSDBasePool', { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('radio', { name: /^fxSP/ })).toBeChecked();
      await expect(page.getByRole('region', { name: 'Withdrawal outcome' }).getByText('No cooldown or claim', { exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Withdrawal outcome' })).not.toContainText('Claim assets');
      await checkSettings(false);
      await page.screenshot({ path: testInfo.outputPath(`direct-base-pool-${width}.png`), fullPage: true, animations: 'disabled' });
      expect(await page.getByRole('main').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      await page.goto('/earn?mode=claim', { waitUntil: 'domcontentloaded' });
      await expect(settings).toHaveCount(0);
      await expect(page.getByText('Connect the requesting wallet to view its withdrawal.')).toBeVisible();
      assertNoBackendRequests(requests);
    });
  }
});

test.describe('Earn unavailable reads', () => {
  test.use({ telegram: false, browserWallet: { address: '0x930f0000000000000000000000000000000098b9', initiallyConnected: true } });

  test('connected Earn keeps vault holdings beside the balance overview', async ({ page, requests }, testInfo) => {
    await page.route('https://api.aladdin.club/api1/concentrator_aToken_tvl_apy', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ code: 200, data: { fxSave: { address: '0x7743e50F534a7f9F1791DdE7dCD89F7783Eefc39', apy: '6.25', tvl: '12500000' } } }),
    }));
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(viewport);
      await page.goto('/earn', { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('button', { name: 'Open wallet profile', exact: true })).toBeVisible();
      const holdings = page.getByText('Total Deposits', { exact: true });
      await expect(holdings).toHaveCount(1);
      const holdingsRow = page.locator('[class*="balanceCopy"]').filter({ has: holdings });
      await expect(holdingsRow.locator('h2')).toHaveText('$12.5M');
      await expect(holdingsRow.locator('h2')).toBeVisible();
      await expect(page.getByText('Total fxSAVE vault value', { exact: true })).toHaveCount(0);
      await expect(page.locator('details').getByText('Total Deposits', { exact: true })).toHaveCount(0);
      // The larger product heading changes the summary height; the holdings
      // row must still be readable in the first viewport without scrolling.
      await expect(holdingsRow).toBeInViewport({ ratio: 1 });
      await testInfo.attach(`connected-earn-${viewport.width}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    }
    assertNoBackendRequests(requests);
  });

  test('route settings cannot bypass unavailable balance or vault reads', async ({ page, requests }) => {
    for (const mode of ['deposit', 'withdraw']) {
      await page.goto(`/earn?mode=${mode}&token=fxUSDBasePool`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('button', { name: 'Open wallet profile', exact: true })).toBeVisible();
      await page.getByRole('textbox', { name: mode === 'deposit' ? 'Amount in fxSP' : 'Amount in fxSAVE', exact: true }).fill('1');
      const retry = page.getByRole('button', { name: 'Retry check', exact: true });
      await expect(retry).toBeEnabled({ timeout: 30_000 });
      await retry.click();
      await expect(page.getByRole('textbox', { name: mode === 'deposit' ? 'Amount in fxSP' : 'Amount in fxSAVE', exact: true })).toHaveValue('1');
      await expect(page.getByRole('button', { name: /^Transaction settings,/ })).toHaveCount(0);
      await expect(page.locator('[data-review-actions]')).toHaveCount(0);
    }
    assertNoBackendRequests(requests);
  });
});
