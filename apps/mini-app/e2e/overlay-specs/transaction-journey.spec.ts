import { expect, test } from '@playwright/test';
import { openHarness, metric, prepareReviewHarness } from '../harness/action-review-measurement-support';
import { FX_TOKENS } from '../../src/lib/fx/tokens';

// The live components render deterministic local receipts. No wallet or RPC
// is contacted; the amount deliberately differs from the accepted quote.
const scenarios = [
  { width: 320, height: 568, theme: 'dark', reduced: false, missingUsd: true },
  { width: 390, height: 844, theme: 'dark', reduced: false, missingUsd: false },
  { width: 390, height: 844, theme: 'dark', reduced: true, missingUsd: false },
  { width: 412, height: 818, theme: 'dark', reduced: false, missingUsd: false },
  { width: 480, height: 844, theme: 'dark', reduced: false, missingUsd: false },
  { width: 1280, height: 900, theme: 'dark', reduced: false, missingUsd: false },
] as const;

test.beforeAll(async () => {
  // Compile once per worker, outside the wallet and receipt timing budget.
  test.setTimeout(120_000);
  await prepareReviewHarness();
});

for (const scenario of scenarios) test(`amounts stay truthful through wallet and receipt at ${scenario.width}px ${scenario.theme}${scenario.reduced ? ' reduced motion' : ''}`, async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize(scenario);
  await page.emulateMedia({ reducedMotion: scenario.reduced ? 'reduce' : 'no-preference' });
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>');
  await openHarness(page, { presentationMode: true });
  await page.evaluate(({ theme, usdc, fxusd, missingUsd }) => {
    document.documentElement.dataset.theme = theme;
    const h = (globalThis as any).__actionReviewHarness;
    h.displayPrices = missingUsd ? undefined : { ETH: 2691.56, USDC: 1, fxUSD: 0.9998 };
    h.financialFacts = true;
    h.deferWalletResponse = true;
    h.deferReceipt = true;
    const wallet = h.wallet.address;
    const router = '0xB753366082466c4B5984312f0c4Bb97554be067E';
    const pool = '0x6Ecfa38FeE8a5277B91eFdA204c235814F0122E8';
    h.reviewRoute = {
      operation: 'depositAndMint', chainId: 1, walletAddress: wallet,
      transactions: [{ chainId: 1, from: wallet, to: router, data: '0x216d5108', value: 0n, kind: 'action', type: 'depositAndMint', operation: 'depositAndMint' }],
      policy: { walletAddress: wallet, chainId: 1, reviewedAction: { kind: 'deposit-and-mint', poolAddress: pool, positionId: 0, depositTokenAddress: usdc, depositAmount: 100000000n, mintAmount: 50000000000000000000n, nativeInput: false } },
      details: { colls: '40000000000000000', debts: '50000000000000000000', stEthPerWstEth: '1250000000000000000', effectiveLeverage: 2, protocolFeeQuote: { poolAddress: pool, routerAddress: router, ratios: ['0', '0', '5000000', '0'] }, liquidationQuote: { poolAddress: pool, liquidateRatio: '900000000000000000', rebalanceRatio: '800000000000000000', stEthPerWstEth: '1250000000000000000', readAt: Date.now() } },
    };
    const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
    const addressTopic = (address: string) => `0x${address.slice(2).padStart(64, '0')}`;
    h.receiptLogs = [
      { address: usdc, topics: [topic, addressTopic(wallet), addressTopic(router)], data: `0x${(100000000n).toString(16).padStart(64, '0')}` },
      { address: fxusd, topics: [topic, addressTopic(router), addressTopic(wallet)], data: `0x${(49741234567890123456n).toString(16).padStart(64, '0')}` },
    ];
    h.rerender();
  }, { theme: scenario.theme, usdc: FX_TOKENS.USDC.address, fxusd: FX_TOKENS.fxUSD.address, missingUsd: scenario.missingUsd });
  await page.getByRole('button', { name: 'Review position', exact: true }).click();
  const viewport = page.locator('[data-review-viewport]');
  const cta = viewport.locator('[data-review-actions] button');
  await expect(page.getByRole('heading', { name: 'Review deposit and mint', exact: true })).toBeVisible();
  await expect(cta).toHaveText('Deposit and mint fxUSD');
  await expect(cta).toBeInViewport({ ratio: 1 });
  await expect(viewport.locator('[data-review-fact="Estimated fxUSD received"]')).toContainText('49.75');
  if (scenario.missingUsd) {
    const leg = viewport.locator('[data-amount-provenance="review"] [data-review-fact]').first();
    const usd = leg.locator('[data-usd-state="unavailable"]');
    const network = leg.locator('[data-hero-caption]');
    await expect(usd).toHaveText('');
    await expect(usd.getByRole('status', { name: 'USD value unavailable' })).toBeAttached();
    await expect(network).toHaveText('Ethereum');
    await expect(viewport.locator('[data-amount-provenance="review"] [data-usd-state="unavailable"] .missing-value-bar')).toHaveCount(0);
    expect(await usd.evaluate(element => getComputedStyle(element.previousElementSibling!).display), 'no separator is left before a missing USD value').toBe('none');
  }
  const debt = viewport.getByRole('region', { name: 'Estimated position', exact: true }).locator('dl > div').filter({ hasText: 'Total debt' });
  await expect(debt).toContainText('50 fxUSD');
  await expect(viewport.locator('[data-review-fact="Liquidation price"]')).toContainText('$1,388.89');
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(image => image.decode().catch(() => undefined)));
  });
  expect(await page.evaluate(() => [...document.fonts].some(font => font.family === 'Geist' && font.status === 'loaded'))).toBe(true);
  expect(await page.locator('[data-review-viewport] img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await page.screenshot({ path: info.outputPath('review.png'), animations: 'disabled' });
  if (scenario.width === 390 && !scenario.reduced) {
    const borrowRateHelp = viewport.getByRole('button', { name: 'About Funding status', exact: true });
    const target = await borrowRateHelp.boundingBox();
    expect(target!.width).toBeGreaterThanOrEqual(24);
    expect(target!.height).toBeGreaterThanOrEqual(24);
    const hitTarget = await borrowRateHelp.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      const neighbors = [...document.querySelectorAll<HTMLElement>('[data-review-viewport] button, [data-review-viewport] summary, [data-review-viewport] a[href]')]
        .filter(other => other !== element && !other.contains(element) && !element.contains(other))
        .filter(other => { const box = other.getBoundingClientRect(); return box.width > 0 && box.height > 0
          && Math.min(box.right, rect.right) - Math.max(box.left, rect.left) > .5
          && Math.min(box.bottom, rect.bottom) - Math.max(box.top, rect.top) > .5; })
        .map(other => other.getAttribute('aria-label') ?? other.textContent?.trim());
      return { hit: hit === element || Boolean(hit && element.contains(hit)), neighbors };
    });
    expect(hitTarget.hit, 'The compact help target receives its center hit').toBe(true);
    expect(hitTarget.neighbors, 'Help controls must not overlap neighboring controls').toEqual([]);
    const before = await debt.boundingBox();
    await borrowRateHelp.click();
    const help = page.getByRole('dialog', { name: 'Funding status', exact: true });
    await expect(help).toContainText('borrowing cost on the whole collateral');
    await expect(help).toContainText('shown per eight hours');
    await expect(help).toContainText('The current rate could not be verified.');
    await expect(help.getByRole('link', { name: 'Verify on f(x) Protocol' })).toHaveAttribute('href', 'https://fx.aladdin.club/v2/fxmint');
    expect(await debt.boundingBox()).toEqual(before);
    await page.screenshot({ path: info.outputPath('funding-status-help.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(borrowRateHelp).toBeFocused();
    await expect(viewport.locator('details[aria-label="Advanced transaction details"]')).toHaveCount(0);
  }
  await cta.press('Enter');
  const pending = page.getByRole('region', { name: 'Transaction progress', exact: true });
  const status = pending.getByRole('status');
  await expect(status).toHaveText('Awaiting wallet confirmation');
  await expect(status).toBeFocused();
  await expect(status).toHaveAttribute('tabindex', '-1');
  await expect(status).toHaveAttribute('aria-live', 'polite');
  await expect(status).toHaveAttribute('aria-atomic', 'true');
  await expect(pending.getByRole('button')).toHaveCount(0);
  await expect(pending.getByRole('link')).toHaveCount(0);
  await status.press('Enter');
  expect(await metric(page, 'send')).toBe(1);
  await expect(page.getByRole('heading', { name: 'Deposit and mint fxUSD', exact: true })).toBeVisible();
  // The reviewed amounts stay where they were; only the action became progress.
  await expect(viewport.getByRole('region', { name: 'Reviewed transaction amounts' })).toBeVisible();
  await expect(viewport.locator('[data-review-actions]')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Confirmed transaction receipt', exact: true })).toHaveCount(0);
  if (scenario.reduced) expect(await pending.locator('svg').first().evaluate(node => getComputedStyle(node).animationName)).toBe('none');
  await page.screenshot({ path: info.outputPath('wallet-request.png'), animations: 'disabled' });
  await page.evaluate(() => (globalThis as any).__actionReviewHarness.walletResolvers.shift()());
  await expect(pending).toContainText('Submitted');
  await expect(status).toBeFocused();
  await expect(pending).toContainText('Do not resubmit');
  await expect(status.getByText(/\d+:\d\d elapsed/)).toHaveAttribute('aria-hidden', 'true');
  const explorer = pending.getByRole('link', { name: /^View on Etherscan/ });
  await expect(explorer).toHaveAttribute('href', /^https:\/\/etherscan\.io\/tx\/0x[0-9a-f]{64}$/i);
  if (scenario.reduced) await expect(pending.locator('[data-status-mark] svg')).toHaveCSS('animation-name', 'none');
  await expect(page.getByRole('region', { name: 'Confirmed transaction receipt', exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('submitted.png'), animations: 'disabled' });
  await page.keyboard.press('Tab');
  await expect(explorer).toBeFocused();
  await page.evaluate(() => (globalThis as any).__actionReviewHarness.receiptResolvers.shift()());
  const actual = page.getByRole('region', { name: 'Confirmed transaction amounts', exact: true });
  await expect(actual).toBeVisible();
  await expect(viewport.locator('[data-review-focus]')).toBeFocused();
  const received = actual.locator('[data-review-fact="Received"]');
  await expect(received).toContainText('≈ 49.74 fxUSD');
  if (scenario.missingUsd) {
    const usd = received.locator('[data-usd-state="unavailable"]');
    await expect(usd).toHaveText('');
    await expect(usd.getByRole('status', { name: 'USD value unavailable' })).toBeAttached();
    await expect(received.locator('[data-hero-caption]')).toHaveText('Ethereum');
    await expect(actual.locator('[data-usd-state="unavailable"] .missing-value-bar')).toHaveCount(0);
    const fee = viewport.locator('[data-fee-state="price-unavailable"]');
    await expect(fee).toHaveText('0.000021 ETH');
    await expect(fee.getByRole('status', { name: 'Fee value in USD unavailable' })).toBeAttached();
    await expect(fee.locator('.missing-value-bar')).toHaveCount(0);
  }
  const position = viewport.getByRole('region', { name: 'Latest position read' });
  await expect(position.getByRole('status', { name: 'Position values unavailable' })).toBeAttached();
  await expect(position.getByRole('heading', { name: 'Position', exact: true })).toBeVisible();
  const marks = position.locator('dd .missing-value-unavailable .missing-value-bar');
  await expect(marks).toHaveCount(3);
  const offsets = await marks.evaluateAll(bars => bars.map(bar => {
    const mark = bar.getBoundingClientRect();
    const label = bar.closest('dd')!.previousElementSibling!.getBoundingClientRect();
    return Math.abs(mark.y + mark.height / 2 - label.y - label.height / 2);
  }));
  expect(Math.max(...offsets), 'missing position values align with their labels').toBeLessThanOrEqual(2);
  await expect(actual).not.toContainText('49.75');
  await expect(page.getByRole('region', { name: 'Confirmed transaction receipt', exact: true })).toContainText('Network fee');
  await expect(cta).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath('confirmed.png'), animations: 'disabled' });
  await expect(actual.locator('details, summary')).toHaveCount(0);
  const receivedBounds = await received.boundingBox();
  await received.click();
  expect(await received.boundingBox()).toEqual(receivedBounds);
  await expect(actual).not.toContainText('Exact reviewed amount');
  await expect(cta).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('static-receipt.png'), animations: 'disabled' });
  expect(await metric(page, 'send')).toBe(1);
});

test('approval request names the token and step; rejection never shows completed amounts', async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>');
  await openHarness(page, { presentationMode: true });
  await page.evaluate(() => { const h = (globalThis as any).__actionReviewHarness; h.approvalRequired = true; h.deferWalletResponse = true; h.rerender(); });
  await page.getByRole('button', { name: 'Review position', exact: true }).click();
  await page.getByRole('button', { name: 'Approve fxUSD', exact: true }).press('Enter');
  const progress = page.getByRole('region', { name: 'Transaction progress', exact: true });
  await expect(progress).toContainText('Approve fxUSD · step 1 of 2');
  await expect(progress.getByRole('status')).toBeFocused();
  await page.screenshot({ path: info.outputPath('approval-request.png'), animations: 'disabled' });
  await page.evaluate(() => (globalThis as any).__actionReviewHarness.walletResolvers.shift()(true));
  await expect(page.getByRole('heading', { name: 'Wallet request declined', exact: true })).toBeFocused();
  await expect(page.getByRole('region', { name: 'Confirmed transaction amounts', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Confirmed transaction receipt', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('rejected.png'), animations: 'disabled' });
});
