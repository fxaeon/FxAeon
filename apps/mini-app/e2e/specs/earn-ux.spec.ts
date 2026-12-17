import { test, expect, assertNoBackendRequests } from '../fixtures/test';
import { earnGalleryMarketResponse } from '../fixtures/earn-market';
import { trackFormLandmarks } from '../harness/form-metric-geometry';
import { FX_SAVE_APY_ENDPOINT, FX_SAVE_TOKEN_ADDRESS } from '../../src/lib/fxSaveApy';

test.describe('Earn entry and honest unavailable state', () => {
  test.use({ telegram: false });

  for (const width of [320, 393, 1280]) {
    test(`APY HTTP failure and retry keep Earn controls anchored at ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      const pending: import('@playwright/test').Route[] = [];
      await page.route(FX_SAVE_APY_ENDPOINT, route => { pending.push(route); });
      await page.goto('/earn', { waitUntil: 'domcontentloaded' });
      const overview = page.getByRole('region', { name: 'fxSAVE vault overview' });
      const amount = page.getByRole('textbox', { name: 'Amount in fxUSD' });
      const submit = page.locator('[data-result-container]').getByRole('button', { name: 'Connect wallet' });
      const chart = page.getByRole('region', { name: 'fxSAVE performance' });
      const record = trackFormLandmarks(page, info, {
        amount, submit, chartHeader: chart.locator('header'),
        metric: chart.getByRole('group', { name: 'Performance metric' }),
        range: chart.getByRole('group', { name: 'Performance range' }),
      });
      await expect.poll(() => pending.length).toBe(1);
      await amount.fill('12.50');
      await page.evaluate(() => document.fonts.ready);
      await expect(overview.getByRole('status', { name: 'Loading fxSAVE APY' }).locator('.missing-value-bar')).toBeVisible();
      await record('loading');
      const check = async (phase: 'failed' | 'retry' | 'recovered') => {
        await record(phase);
        await expect(amount).toHaveValue('12.50');
        await expect(submit).toBeEnabled();
      };
      await pending[0].fulfill({ status: 503, json: { code: 503, data: null } });
      await expect(overview.getByRole('status', { name: 'fxSAVE APY unavailable' }).locator('.missing-value-bar')).toBeVisible();
      await expect(overview).not.toContainText(/reading|loading|unavailable/i);
      await check('failed');
      await page.getByRole('button', { name: 'Retry fxSAVE data' }).press('Enter');
      await expect.poll(() => pending.length).toBe(2);
      await expect(overview.getByRole('status', { name: 'Loading fxSAVE APY' })).toBeVisible();
      await check('retry');
      await pending[1].fulfill({ json: earnGalleryMarketResponse() });
      await expect(overview.getByText('8.40%', { exact: true })).toBeVisible();
      await expect(overview.getByText('$12.5M', { exact: true })).toBeVisible();
      await check('recovered');
    });
  }

  test('keeps performance ahead of the editor and makes the amount immediately reachable on a normal phone', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.goto('/earn', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'fxSAVE', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'fxSAVE vault overview' }).getByRole('button', { name: 'View yield history' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Deposit', exact: true })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Withdraw', exact: true })).toBeVisible();
    const amount = page.getByLabel('Amount in fxUSD', { exact: true });
    await expect(amount).toBeVisible();
    const nav = page.locator('nav.mobile-tabbar[aria-label="Primary navigation"]');
    await expect(nav).toBeVisible();
    const geometry = await page.evaluate(() => {
      const amount = document.querySelector<HTMLElement>('[aria-label="Amount in fxUSD"]');
      const history = document.querySelector<HTMLElement>('[aria-label="fxSAVE performance"]');
      const panel = document.querySelector<HTMLElement>('[data-result-container]');
      const navigation = document.querySelector<HTMLElement>('nav.mobile-tabbar[aria-label="Primary navigation"]');
      if (!amount || !history || !panel || !navigation) throw new Error('Earn details, amount, and navigation must be mounted');
      return { amountTop: amount.getBoundingClientRect().top, navTop: navigation.getBoundingClientRect().top,
        historyTop: history.getBoundingClientRect().top, panelBottom: panel.getBoundingClientRect().bottom };
    });
    expect(geometry.historyTop, 'Performance details follow the editor').toBeGreaterThanOrEqual(geometry.panelBottom - 1);
    expect(geometry.amountTop, 'The deposit amount remains in the first phone viewport').toBeLessThanOrEqual(geometry.navTop + 1);
  });

  test('switching Earn modes keeps the switcher and amount anchored', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/earn');
    const withdraw = page.getByRole('radio', { name: 'Withdraw', exact: true });
    const deposit = page.getByRole('radio', { name: 'Deposit', exact: true });
    const amount = page.locator('main [data-amount-field] input:visible').first();
    await expect(amount).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);
    const identity = page.locator('main header').filter({ hasText: 'Stability Pool' });
    const overview = page.getByRole('region', { name: 'fxSAVE vault overview' });
    const landmarks = async () => {
      const [header, summary, switcher, field, scroll] = await Promise.all([
        identity.boundingBox(), overview.boundingBox(), withdraw.boundingBox(), amount.boundingBox(),
        page.getByRole('main').evaluate(el => el.scrollTop),
      ]);
      if (!header || !summary || !switcher || !field) throw new Error('Incomplete Earn form');
      if (page.viewportSize()!.width < 840) {
        expect(header.y + header.height, 'Vault metadata precedes the summary').toBeLessThanOrEqual(summary.y + 1);
      }
      expect(header.y + header.height, 'Vault metadata precedes both editors').toBeLessThanOrEqual(switcher.y + 1);
      expect(summary.y + summary.height, 'Vault figures precede both editors').toBeLessThanOrEqual(switcher.y + 1);
      return [switcher.y, field.y, scroll];
    };
    for (const [width, height] of [[320, 640], [430, 694], [375, 750], [390, 799], [393, 844], [840, 768], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      const initial = await landmarks();
      for (const tab of [withdraw, deposit]) {
        await tab.click();
        await expect(tab).toHaveAttribute('aria-checked', 'true');
        await expect.poll(landmarks, { message: `Earn anchors at ${width}×${height}` }).toEqual(initial);
      }
    }
  });

  test('keeps the narrow Earn form within 320px while allowing natural vertical scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/earn', { waitUntil: 'domcontentloaded' });
    const main = page.getByRole('main');
    await expect(main).toBeVisible();
    const widths = await main.evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }));
    expect(widths.scroll - widths.client).toBeLessThanOrEqual(1);
    const primary = page.getByRole('button', { name: 'Connect wallet', exact: true }).last();
    await primary.scrollIntoViewIfNeeded();
    await expect(primary).toBeInViewport();
  });

  test('disconnected users can edit the earn form and enter through its review action', async ({ page, requests }) => {
    await page.goto('/earn', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Earn', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Borrow fxUSD', exact: true })).toHaveCount(0);
    const amount = page.getByLabel('Amount in fxUSD', { exact: true });
    await expect(amount).toBeVisible();
    await expect(amount).toBeEnabled();
    await amount.fill('112');
    await expect(amount).toHaveValue('112');
    await expect(page.getByRole('button', { name: 'Connect wallet', exact: true }).last()).toBeVisible();
    await expect(page.getByRole('region', { name: 'Earn review' })).toHaveCount(0);
    await expect(page.getByText('fxSAVE balance unavailable', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'Claim', exact: true })).toHaveCount(0);
    await expect(page.getByText(/claim success|claimed successfully/i)).toHaveCount(0);
    assertNoBackendRequests(requests);
  });

  test('mobile withdrawal exposes all three methods without compressing the form', async ({ page, requests }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto('/earn', { waitUntil: 'domcontentloaded' });
    const withdraw = page.getByRole('radio', { name: 'Withdraw', exact: true });
    await withdraw.click();
    await expect(withdraw).toHaveAttribute('aria-checked', 'true');
    const methods = page.getByRole('group', { name: 'Withdrawal method' });
    await expect(methods).toBeVisible();
    const cooldown = methods.getByRole('radio', { name: /After cooldown/ });
    const instant = methods.getByRole('radio', { name: /Instant/ });
    await expect(cooldown).toBeVisible();
    await expect(instant).toBeVisible();
    await cooldown.click();
    await expect(cooldown).toBeChecked();
    await expect(page.getByRole('region', { name: 'Withdrawal outcome' })).toContainText('Claim assets');
    await expect(page.getByRole('region', { name: 'Withdrawal outcome' })).toContainText('fxUSD / USDC');
    const amount = page.getByLabel('Amount in fxSAVE');
    await expect(amount).toBeVisible();
    await expect(amount).toBeEnabled();
    await amount.fill('1.25');
    await expect(amount).toHaveValue('1.25');
    const overflow = await page.getByRole('main').evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    assertNoBackendRequests(requests);
  });

  test('claim deep links remain available without a permanent empty tab', async ({ page, requests }) => {
    await page.goto('/earn?mode=claim', { waitUntil: 'domcontentloaded' });
    const claimDetails = page.getByRole('dialog', { name: 'Withdrawal details', exact: true });
    await expect(claimDetails.getByRole('heading', { name: 'Withdrawal details', exact: true })).toBeVisible();
    await expect(claimDetails.getByText('Connect the requesting wallet to view its withdrawal.')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Claim', exact: true })).toHaveCount(0);
    await claimDetails.getByRole('button', { name: 'Close transaction review', exact: true }).click();
    await expect(claimDetails).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'Withdraw', exact: true })).toHaveAttribute('aria-checked', 'true');
    assertNoBackendRequests(requests);
  });
});

test.describe('connected Earn summary at normal phone width', () => {
  test.use({
    telegram: false,
    browserWallet: { address: '0x930f0000000000000000000000000000000098b9', initiallyConnected: true },
  });

  test('keeps the honest fxSAVE balance and APY row above bottom navigation', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.route(FX_SAVE_APY_ENDPOINT, route => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ code: 200, data: { fxSave: { address: FX_SAVE_TOKEN_ADDRESS, apy: '6.96' } } }),
    }));
    await page.goto('/earn', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Open wallet profile', exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/^(?:Your fxSAVE value|Last verified fxSAVE value)$/)).toHaveCount(0);
    await expect(page.getByText('Last verified position value', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Retry fxSAVE data' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('region', { name: 'fxSAVE vault overview' }).getByRole('button', { name: 'View yield history' })).toBeVisible();
    // MetricLabel nests the label with its help trigger. The nearest div is
    // the complete rate group, including the independently rendered value.
    const apyRow = page.getByRole('region', { name: 'fxSAVE vault overview' }).getByRole('button', { name: 'View yield history' }).locator('xpath=ancestor::div[1]');
    await expect(apyRow.getByText('6.96%', { exact: true })).toBeVisible();
    const geometry = await page.evaluate(() => {
      const summary = document.querySelector<HTMLElement>('[class*="balanceTop"]');
      const navigation = document.querySelector<HTMLElement>('nav.mobile-tabbar[aria-label="Primary navigation"]');
      if (!summary || !navigation) throw new Error('Earn balance summary and bottom navigation must be mounted');
      return { summaryBottom: summary.getBoundingClientRect().bottom, navTop: navigation.getBoundingClientRect().top };
    });
    expect(geometry.summaryBottom, 'Earn balance and APY should remain visible above navigation').toBeLessThanOrEqual(geometry.navTop + 1);
  });
});
