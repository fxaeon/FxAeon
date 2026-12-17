import { expect, test, type Page } from '@playwright/test';
import { buildAppShellLab, LAB_ORIGIN, serveAppShellLab } from '../harness/app-shell-build';

type Lab = Awaited<ReturnType<typeof buildAppShellLab>>;
type WalletPatch = { ready?: boolean; authenticated?: boolean; address?: string; chainId?: number; ensName?: string };

const ADDRESS = '0x1d34A0000000000000000000000000000000AF81';
const WIDTHS = [320, 344, 360, 375, 390, 412, 430, 480];
const STATES: Array<[string, WalletPatch]> = [
  ['loading', { ready: false, authenticated: false, address: undefined, chainId: undefined }],
  ['disconnected', { ready: true, authenticated: false, address: undefined, chainId: undefined }],
  ['connected', { ready: true, authenticated: true, address: ADDRESS, chainId: 1 }],
];

let lab: Lab;
test.beforeAll(async () => { lab = await buildAppShellLab(); });

async function open(page: Page, { width = 390, height = 844, initScript = '' } = {}) {
  await page.setViewportSize({ width, height });
  await serveAppShellLab(page, lab, initScript);
  await page.goto(`${LAB_ORIGIN}/`);
  await expect(page.locator('html[data-harness-ready="true"]')).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
}

// The shell owns scrolling in .app-content-tabs; global CSS intentionally keeps
// body overflow hidden even without a dialog. Check the hook's inline override
// separately so a leaked modal lock cannot hide behind that stylesheet rule.
async function expectMenuDismissed(page: Page, originalBodyOverflow: string) {
  await expect(page.getByRole('dialog', { name: 'More menu', exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe(originalBodyOverflow);
  const content = page.locator('[data-shell-content]');
  await expect(content).toBeVisible();
  await expect(content).not.toHaveAttribute('inert');
  await expect(content).toHaveCSS('overflow-y', 'auto');
}

async function setLab(page: Page, patch: Record<string, unknown>) {
  await page.evaluate((value) => (globalThis as typeof globalThis & { __shellLab: { set: (patch: unknown) => void } }).__shellLab.set(value), patch);
}

const PRODUCT_LINKS = ['Portfolio', 'Trade', 'Earn', 'Borrow', 'Move', 'More'];
const PRODUCT_ROUTES = ['/', '/trade', '/earn', '/borrow', '/move', '/more'];

for (const width of [840, 902, 1440]) {
  test(`desktop sidebar, header controls and workspace fit at ${width}px`, async ({ page }, info) => {
    await open(page, { width: 839 });
    await setLab(page, { path: '/more', wallet: STATES[2][1] });
    const rail = page.locator('[data-desktop-sidebar]');
    const nav = rail.getByRole('navigation', { name: 'Primary navigation' });
    const toggle = rail.getByRole('button');
    const brand = rail.getByRole('link', { name: 'FxAeon portfolio' });
    const header = page.locator('header.app-topbar');
    const search = header.getByRole('button', { name: 'Search' });
    const dock = page.locator('nav.mobile-tabbar');
    await expect(rail).toBeHidden();
    await expect(search).toBeHidden();
    await expect(dock).toBeVisible();
    await page.setViewportSize({ width, height: 844 });
    await page.mouse.move(width - 1, 800);
    await expect(dock).toBeHidden();
    await expect(header.getByRole('button', { name: 'Open menu' })).toBeHidden();
    const defaultExpanded = width >= 1200;
    for (const expanded of [defaultExpanded, !defaultExpanded]) {
      const inset = expanded ? 224 : 72;
      await expect(toggle).toHaveAttribute('aria-expanded', String(expanded));
      await expect(toggle).toHaveAccessibleName(expanded ? 'Collapse navigation' : 'Expand navigation');
      await expect(nav).toHaveAttribute('id', (await toggle.getAttribute('aria-controls'))!);
      await expect(rail).toHaveCSS('width', inset + 'px');
      await expect(nav.getByRole('link')).toHaveText(PRODUCT_LINKS);
      expect(await nav.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href')))).toEqual(PRODUCT_ROUTES);
      for (const target of [toggle, brand, ...await nav.getByRole('link').all(), search, header.getByRole('button', { name: 'Open wallet profile' })]) {
        const box = (await target.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        expect(await target.evaluate(element => {
          const box = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        })).toBe(true);
      }
      const main = page.getByRole('main');
      const geometry = await main.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const directory = element.querySelector('[data-utility-directory]')!.getBoundingClientRect();
        return { left: rect.left, right: rect.right, leftGap: directory.left - rect.left, rightGap: rect.right - directory.right,
          mainOverflow: element.scrollWidth - element.clientWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth };
      });
      expect(geometry.left).toBe(inset);
      expect(geometry.right).toBe(width);
      expect(geometry.leftGap).toBeGreaterThanOrEqual(32);
      expect(geometry.leftGap).toBeCloseTo(geometry.rightGap, 0);
      expect((await header.boundingBox())!.x).toBe(inset);
      expect(geometry.mainOverflow).toBe(0);
      expect(geometry.pageOverflow).toBe(0);
      await page.screenshot({ path: info.outputPath(`sidebar-${width}-${inset}.png`), animations: 'disabled' });
      if (!expanded) {
        const before = await toggle.boundingBox();
        await toggle.hover();
        await expect(rail).toHaveCSS('width', '224px');
        expect(await toggle.boundingBox()).toEqual(before);
        expect((await main.boundingBox())!.x).toBe(inset);
        await expect(brand.locator('span')).toBeVisible();
      }
      if (expanded === defaultExpanded) {
        await toggle.click();
        await page.mouse.move(width - 1, 800);
      }
    }
    await page.setViewportSize({ width: 839, height: 844 });
    await expect(rail).toBeHidden();
    await expect(dock).toBeVisible();
  });
}

test('sidebar keyboard toggle, active routes, focus return and preference survive navigation', async ({ page }) => {
  await open(page, { width: 902 });
  const rail = page.locator('[data-desktop-sidebar]');
  const nav = rail.getByRole('navigation');
  const toggle = rail.getByRole('button');
  const current = nav.locator('[aria-current="page"]');
  const more = nav.getByRole('link', { name: 'More' });
  await expect(current).toHaveAccessibleName('Portfolio');
  await rail.getByRole('link', { name: 'FxAeon portfolio' }).focus();
  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  for (const name of PRODUCT_LINKS) {
    await page.keyboard.press('Tab');
    await expect(nav.getByRole('link', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Enter');
  const menu = page.getByRole('dialog', { name: 'More menu' });
  await expect(menu.getByRole('button', { name: 'Close menu' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(LAB_ORIGIN + '/move');
  await expect(current).toHaveAccessibleName('Move');
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  for (const [path, label] of [['/positions', 'Trade'], ['/borrow', 'Borrow'], ['/earn', 'Earn'], ['/more', 'More'], ['/settings', 'More'], ['/docs/guide', 'More']]) {
    await setLab(page, { path });
    await expect(current).toHaveAccessibleName(label);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  }
  await rail.getByRole('link', { name: 'FxAeon portfolio' }).press('Enter');
  await expect(page).toHaveURL(LAB_ORIGIN + '/');
  await expect(current).toHaveAccessibleName('Portfolio');
});

test('desktop fallback shows the active destination with inert links and prefetch disabled', async ({ page }) => {
  await open(page, {
    width: 840,
    initScript: "Object.defineProperty(navigator, 'connection', { value: { effectiveType: '4g', saveData: false } });",
  });
  await setLab(page, { path: '/positions', outline: true });
  const loading = page.getByRole('status', { name: 'Loading FxAeon', exact: true });
  const rail = loading.locator('[data-desktop-sidebar]');
  const nav = rail.locator('nav');
  const trade = nav.locator('a[href="/trade"]');
  await expect(loading.locator('.app-workspace')).toHaveAttribute('inert', '');
  await expect(rail).toHaveAttribute('inert', '');
  await expect(nav).toBeVisible();
  await expect(nav.locator('a')).toHaveText(PRODUCT_LINKS);
  await expect(trade).toHaveAttribute('aria-current', 'page');
  await expect(rail.locator('a[data-lab-prefetch-disabled]')).toHaveCount(PRODUCT_LINKS.length + 1);
  await trade.focus();
  await expect(trade).not.toBeFocused();
  const box = (await trade.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page).toHaveURL(LAB_ORIGIN + '/');
  // Enter the hydrated link from outside the inert sidebar.
  await page.mouse.move(800, 30);
  await setLab(page, { outline: false });
  const liveTrade = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Trade' });
  await expect(liveTrade).toHaveAttribute('aria-current', 'page');
  await expect(liveTrade).toHaveAttribute('data-lab-prefetch-disabled');
  const prefetches = () => page.evaluate(() => {
    const lab = (window as unknown as { __shellLab: { prefetches?: string[] } }).__shellLab;
    return lab.prefetches ?? [];
  });
  expect(await prefetches()).toEqual([]);
  await liveTrade.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, button: 0 });
  expect(await prefetches()).toEqual(['/trade']);
  await liveTrade.dispatchEvent('pointercancel', { pointerType: 'touch', isPrimary: true });
  await liveTrade.hover();
  expect(await prefetches()).toEqual(['/trade']);
  await page.evaluate(() => (window as unknown as { __shellLab: { invalidate(): void } }).__shellLab.invalidate());
  await liveTrade.dispatchEvent('pointerdown', { pointerType: 'mouse', isPrimary: true, button: 0 });
  expect(await prefetches()).toEqual(['/trade', '/trade']);
  await expect(liveTrade).toHaveAttribute('data-lab-prefetch-disabled');
});

test('phone menu search returns to the menu or navigates to a product', async ({ page }) => {
  await open(page, { width: 320, height: 640 });
  const menu = page.getByRole('button', { name: 'Open menu', exact: true });
  await menu.click();
  const trigger = page.getByRole('button', { name: 'Search', exact: true });
  await trigger.click();
  const search = page.getByRole('dialog', { name: 'Search', exact: true });
  await expect(search.getByRole('combobox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await search.getByRole('combobox').fill('savings');
  await search.getByRole('option', { name: 'Earn fxSAVE vault', exact: true }).click();
  await expect(page).toHaveURL(/\/earn$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Ctrl+K focuses workspace search and Escape closes it', async ({ page }) => {
  await open(page, { width: 1280 });
  const header = page.locator('header.app-topbar');
  const trigger = header.locator('.app-topbar-actions').getByRole('button', { name: 'Search', exact: true });
  const brand = page.getByRole('link', { name: 'FxAeon portfolio', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Search', exact: true });
  await expect(trigger).toBeVisible();
  await brand.press('Control+k');
  const search = dialog.getByRole('combobox', { name: 'Search', exact: true });
  await expect(search).toBeFocused();
  await search.fill('leverage');
  const trade = dialog.getByRole('option', { name: 'Trade BTC Leveraged market', exact: true });
  await expect(trade).toBeVisible();
  await expect(trade).toHaveAttribute('href', '/trade?market=BTC');
  await expect(dialog.getByRole('option')).toHaveCount(2);
  await search.press('ArrowDown');
  await expect(search).toBeFocused();
  await expect(trade).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(brand).toBeFocused();
});

test('search reaches wallet actions and positions by name', async ({ page }) => {
  await open(page, { width: 390 });
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.getByRole('dialog', { name: 'More menu' }).getByRole('button', { name: 'Search' }).click();
  const search = page.getByRole('combobox', { name: 'Search' });
  for (const [query, href] of [['history', '/history'], ['ETH deposit', '/borrow?collateral=ETH'], ['account settings', '/settings'], ['positions', '/positions'], ['send', '/send'], ['qr code', '/qr']]) {
    await search.fill(query);
    const result = page.getByRole('option', { selected: true });
    await expect(result).toHaveAttribute('href', href);
  }
  await search.press('Enter');
  await expect(page).toHaveURL(LAB_ORIGIN + '/qr');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('search opens transaction settings without another menu tap', async ({ page }) => {
  await open(page, { width: 1280 });
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const search = page.getByRole('combobox', { name: 'Search' });
  await search.fill('slippage');
  await search.press('Enter');
  const settings = page.getByRole('dialog', { name: 'Transaction settings', exact: true });
  await expect(settings).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(page).toHaveURL(LAB_ORIGIN + '/more');
});

test('phone sheet keeps Search and Close visible while the directory scrolls', async ({ page }) => {
  await open(page, { width: 320 });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('button', { name: 'Open menu', exact: true }).click();
    const menu = page.getByRole('dialog', { name: 'More menu', exact: true });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('heading', { name: 'More', exact: true })).toHaveCount(0);
    expect(await menu.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width, height: 340 });
    const feedback = menu.getByRole('link', { name: /Feedback/ });
    await feedback.focus();
    await expect(feedback).toBeInViewport();
    await expect(menu.getByRole('button', { name: 'Search', exact: true })).toBeInViewport();
    await expect(menu.getByRole('button', { name: 'Close menu' })).toBeInViewport();
    await menu.getByRole('button', { name: 'Close menu', exact: true }).click();
    await expect(menu).toHaveCount(0);
  }
});

test('More groups and navigation stay usable at phone and desktop widths', async ({ page }, info) => {
  await open(page, { width: 320 });
  await setLab(page, { wallet: STATES[2][1] });
  for (const [width, height] of [[320, 844], [361, 844], [390, 844], [575, 686], [1280, 844]]) {
    await page.setViewportSize({ width, height });
    if (width < 840) {
      await page.getByRole('button', { name: 'Open menu', exact: true }).click();
    } else {
      await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'More', exact: true }).click();
    }
    const menu = page.getByRole('dialog', { name: 'More menu', exact: true });
    await expect(menu).toBeVisible();
    // The sheet translates on entry. Its bottom inset is a settled-layout measurement.
    await menu.evaluate(async element => { await Promise.all(element.getAnimations().map(animation => animation.finished)); });
    const directory = menu.locator('[data-utility-directory]');
    for (const name of ['Account', 'Resources']) await expect(directory.getByRole('heading', { name, exact: true })).toBeVisible();
    for (const row of await directory.locator('a, button').all()) {
      const box = await row.boundingBox();
      expect(box).not.toBeNull();
      const label = await row.getAttribute('aria-label') ?? await row.innerText();
      expect(box!.height, `${label} touch target at ${width}px`).toBeGreaterThanOrEqual(44);
      expect(box!.height, `${label} row height at ${width}px`).toBeLessThanOrEqual(48);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const sheet = (await menu.boundingBox())!;
    const last = (await menu.getByRole('link', { name: /Feedback/ }).boundingBox())!;
    expect(sheet.y + sheet.height - last.y - last.height).toBeGreaterThanOrEqual(24);
    if (width === 575) {
      expect(sheet.width).toBe(440);
      expect(sheet.x).toBe((width - sheet.width) / 2);
      expect(height - sheet.y - sheet.height).toBeGreaterThanOrEqual(20);
    }
    await page.screenshot({ path: info.outputPath(`more-${width}.png`), animations: 'disabled' });
    const close = menu.getByRole('button', { name: 'Close menu', exact: true });
    await expect(close).toBeFocused();
    for (const control of await directory.locator('a, button').all()) {
      await page.keyboard.press('Tab');
      await expect(control).toBeFocused();
      await expect(control).toHaveCSS('outline-style', 'solid');
      await expect(control).toHaveCSS('outline-width', '2px');
    }
    await close.click();
  }
});

test('More settings title and slippage stay readable at double text size on a phone', async ({ page }) => {
  await open(page, { width: 320 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  const settings = page.getByRole('button', { name: 'Transaction settings, 0.5% slippage', exact: true });
  const labels = ['Transaction settings', '0.5% slippage'].map(label => settings.getByText(label, { exact: true }));
  const fontSize = (element: Element) => parseFloat(getComputedStyle(element).fontSize);
  const originalSizes = await Promise.all(labels.map(label => label.evaluate(fontSize)));
  await page.addStyleTag({ content: ':root { font-size: 200%; }' });
  for (const [index, label] of labels.entries()) {
    expect(await label.evaluate(fontSize)).toBe(originalSizes[index] * 2);
    const fits = await label.evaluate(element => {
      const row = element.closest('button')!.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(element);
      const bounds = text.getBoundingClientRect();
      return bounds.left >= row.left && bounds.right <= row.right && bounds.top >= row.top && bounds.bottom <= row.bottom;
    });
    expect(fits, `${await label.innerText()} fits inside the settings button`).toBe(true);
  }
  await settings.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Transaction settings', exact: true })).toBeVisible();
});

test('network and wallet have separate surfaces and stay within the dark topbar', async ({ page }) => {
  await open(page);
  await setLab(page, { wallet: STATES[2][1] });
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ['dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const geometry = await page.locator('[data-header-wallet-control]').evaluate(element => {
        const network = element.querySelector('.network-selector')!;
        const wallet = element.querySelector('[aria-label="Open wallet profile"]')!;
        const n = network.getBoundingClientRect(); const w = wallet.getBoundingClientRect();
        const groupStyle = getComputedStyle(element);
        return { gap: w.left - n.right, networkWidth: n.width, walletWidth: w.width,
          networkBackground: getComputedStyle(network).backgroundColor,
          walletBackground: getComputedStyle(wallet).backgroundColor,
          groupBackground: groupStyle.backgroundColor,
          overflow: document.documentElement.scrollWidth - innerWidth };
      });
      expect(geometry.gap).toBeGreaterThanOrEqual(6);
      expect(geometry.networkWidth).toBeGreaterThanOrEqual(44);
      expect(geometry.walletWidth).toBeGreaterThanOrEqual(44);
      expect(geometry.groupBackground).toBe('rgba(0, 0, 0, 0)');
      expect(geometry.networkBackground).not.toBe('rgba(0, 0, 0, 0)');
      expect(geometry.walletBackground).not.toBe('rgba(0, 0, 0, 0)');
      expect(geometry.overflow).toBeLessThanOrEqual(1);
    }
  }
});

async function headerGeometry(page: Page) {
  return page.locator('header.app-topbar').evaluate((topbar) => {
    const group = topbar.querySelector('[data-header-wallet-control]')!.getBoundingClientRect();
    const name = topbar.querySelector<HTMLElement>('[data-wallet-identity-name]');
    const controls = [...topbar.querySelectorAll<HTMLElement>('.app-topbar-actions :is(button, a)')]
      .map((control) => control.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
    return {
      height: topbar.getBoundingClientRect().height,
      overflow: topbar.scrollWidth - topbar.clientWidth,
      groupLeft: group.left,
      groupRight: group.right,
      nameClipped: name ? name.scrollWidth > name.clientWidth : false,
      smallestControl: Math.min(...controls.map((rect) => Math.min(rect.width, rect.height))),
      viewport: window.innerWidth,
    };
  });
}

test('the header stays one row while the wallet settles, at every phone width', async ({ page }) => {
  await open(page);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const lefts: number[] = [];
    for (const [state, wallet] of STATES) {
      await setLab(page, { wallet });
      const geometry = await headerGeometry(page);
      expect(geometry.height, `${state} header is one compact row at ${width}px`).toBeLessThanOrEqual(56);
      expect(geometry.overflow, `${state} header overflows at ${width}px`).toBeLessThanOrEqual(0);
      expect(geometry.groupRight, `${state} controls stay on screen at ${width}px`).toBeLessThanOrEqual(geometry.viewport);
      expect(geometry.smallestControl, `${state} controls keep 44px targets at ${width}px`).toBeGreaterThanOrEqual(44);
      expect(geometry.nameClipped, `the compact address is shown whole at ${width}px`).toBe(false);
      if (state !== 'connected') lefts.push(geometry.groupLeft);
      await expect(page.locator('.network-selector')).toHaveCount(state === 'connected' ? 1 : 0);
    }
    // Loading and the disconnected entry share a compact footprint.
    if (width <= 430) expect(Math.max(...lefts) - Math.min(...lefts), `wallet controls jump at ${width}px`).toBeLessThanOrEqual(1);
  }
});

test('an ENS-length name never breaks the header into two rows', async ({ page }) => {
  await open(page);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    await setLab(page, { wallet: { ready: true, authenticated: true, address: ADDRESS, chainId: 1, ensName: 'dextrader-2024.eth' } });
    const geometry = await headerGeometry(page);
    expect(geometry.height, `header is one row at ${width}px`).toBeLessThanOrEqual(56);
    expect(geometry.overflow, `header overflows at ${width}px`).toBeLessThanOrEqual(0);
    expect(geometry.smallestControl).toBeGreaterThanOrEqual(44);
  }
});

test('loading shows placeholders, not a globe or an empty pill, and they settle after a timeout', async ({ page }) => {
  await open(page);
  // Restart the provider wait with a short timeout (the real one is 12s).
  await setLab(page, { readyTimeoutMs: 400, wallet: STATES[2][1] });
  await setLab(page, { wallet: STATES[0][1] });
  const group = page.getByRole('group', { name: 'Wallet and network controls' });
  await expect(group.locator('.network-selector')).toHaveCount(0);
  await expect(group.locator('img')).toHaveCount(0);
  const placeholder = group.getByRole('status');
  await expect(placeholder).toHaveText('Loading wallet');
  expect(await placeholder.locator('[aria-hidden="true"]').first().evaluate((element) => getComputedStyle(element).animationName)).not.toBe('none');

  await expect(placeholder).toHaveAttribute('data-settled', 'true');
  await expect(placeholder).toHaveText('Wallet unavailable');
  expect(await placeholder.locator('[aria-hidden="true"]').first().evaluate((element) => getComputedStyle(element).animationName)).toBe('none');

  await setLab(page, { wallet: STATES[1][1] });
  await expect(group.getByRole('button', { name: 'Connect wallet' })).toBeVisible();
  await expect(group.locator('.network-selector')).toHaveCount(0);

  await setLab(page, { wallet: STATES[2][1] });
  await expect(group.getByRole('button', { name: 'Open wallet profile' })).toContainText('0x1d34…AF81');
  await expect(group.locator('.network-selector img')).toHaveCount(1);
  await expect(group.locator('.network-selector')).toHaveAttribute('aria-label', 'Change network, current Ethereum');
});

test('dark is the sole appearance and earlier light preferences migrate before hydration', async ({ page }) => {
  for (const saved of ['official', 'light', 'dark']) {
    await open(page, { initScript: `localStorage.setItem('fxaeon_theme_id_v2','${saved}')` });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe('dark');
    expect(await page.evaluate(() => localStorage.getItem('fxaeon_theme_id_v2'))).toBe('dark');
    await expect(page.locator('.theme-toggle')).toHaveCount(0);
    await setLab(page, { path: '/more' });
    await expect(page.getByRole('link', { name: /Appearance/ })).toHaveCount(0);
    await setLab(page, { path: '/settings' });
    await expect(page.getByRole('radiogroup', { name: 'Appearance theme' })).toHaveCount(0);
  }
});

/** How blue the heading's ink is: the largest blue-over-green excess among
 * bright pixels. The plain-ink threshold comes from the active text and page
 * colors so a sharper theme can change the score without changing the test. */
async function headingTint(page: Page, heading: ReturnType<Page['locator']>) {
  const shot = (await heading.screenshot()).toString('base64');
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let blueExcess = 0;
    for (let index = 0; index < data.length; index += 4) {
      const [red, green, blue] = [data[index], data[index + 1], data[index + 2]];
      if (red + green + blue > 360) blueExcess = Math.max(blueExcess, blue - green);
    }
    return blueExcess;
  }, shot);
}

async function plainHeadingTint(page: Page, heading: ReturnType<Page['locator']>) {
  return heading.evaluate((element) => {
    const channels = (color: string) => color.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [];
    const text = channels(getComputedStyle(element).color);
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'var(--bg)';
    document.body.append(probe);
    const background = channels(getComputedStyle(probe).backgroundColor);
    probe.remove();
    const textSum = text.reduce((sum, value) => sum + value, 0);
    const backgroundSum = background.reduce((sum, value) => sum + value, 0);
    let alpha = 1;
    if (textSum <= 360 && backgroundSum > 360) alpha = (backgroundSum - 360) / (backgroundSum - textSum);
    const base = background[2] - background[1];
    return base + alpha * ((text[2] - text[1]) - base);
  });
}

async function sweep(heading: ReturnType<Page['locator']>, at: number | 'finish') {
  await heading.evaluate((element, time) => {
    const animation = element.getAnimations().find((item) => (item as CSSAnimation).animationName === 'heading-light')!;
    animation.pause();
    if (time === 'finish') animation.finish();
    else animation.currentTime = time;
  }, at);
}

test('the Trade heading arrives lit, and its first and last frames are plain text', async ({ page }) => {
  // Hold the sweep at its start from the first paint, so a slow run cannot let
  // it finish (and mark the session lit) before its frames are inspected.
  await open(page, { initScript: "document.head.append(Object.assign(document.createElement('style'),{textContent:'h1{animation-play-state:paused!important}'}))" });
  await setLab(page, { path: '/trade' });
  const heading = page.locator('.trade-page-heading h1');
  await expect(heading).toHaveText('Trade');
  await expect(heading).toBeVisible();
  const plainInk = await plainHeadingTint(page, heading);
  await sweep(heading, 0);
  expect(await headingTint(page, heading), 'first frame matches the current plain text color').toBeLessThanOrEqual(plainInk + 2);
  // The eased band reaches the middle of the word about 250ms into the sweep.
  await sweep(heading, 120 + 250);
  expect(await headingTint(page, heading), 'the blue band crosses the plain text color').toBeGreaterThanOrEqual(plainInk + 12);
  await sweep(heading, 120 + 1499);
  expect(await headingTint(page, heading), 'last frame matches the current plain text color').toBeLessThanOrEqual(plainInk + 2);
  await sweep(heading, 'finish');
  await expect(page.locator('html')).toHaveAttribute('data-heading-lit', '');
  await expect.poll(() => heading.evaluate((element) => getComputedStyle(element).webkitTextFillColor === getComputedStyle(element).color)).toBe(true);
});

test('after the Trade sweep, other page titles stay unanimated and Trade stays plain', async ({ page }) => {
  await open(page);
  await setLab(page, { path: '/trade' });
  await sweep(page.locator('.trade-page-heading h1'), 'finish');
  await expect(page.locator('html')).toHaveAttribute('data-heading-lit', '');
  for (const path of ['/more', '/history', '/trade']) {
    await setLab(page, { path });
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toBeAttached();
    if (path === '/trade') {
      await expect(heading).toBeVisible();
      await expect(heading).not.toHaveClass(/\bsr-only\b/);
      const ink = await heading.evaluate((element) => {
        const style = getComputedStyle(element);
        return { color: style.color, fill: style.webkitTextFillColor, background: style.backgroundImage };
      });
      expect(ink.fill).toBe(ink.color);
      expect(ink.background).toBe('none');
    } else {
      await expect(heading).toBeVisible();
      await expect(heading).not.toHaveClass(/\bsr-only\b/);
    }
    expect(await heading.evaluate((element) => element.getAnimations().length), `${path} heading is still`).toBe(0);
  }
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-heading-lit', '');
  await setLab(page, { path: '/trade' });
  expect(await page.locator('.trade-page-heading h1').evaluate((element) => element.getAnimations().length)).toBe(0);
});

test('a route heading is never inside the route fade; heading-less content still fades in', async ({ page }) => {
  await open(page);
  const fadingAncestors = (selector: string) => page.locator(selector).evaluate((element) => {
    const names: string[] = [];
    for (let node: Element | null = element; node && !node.classList.contains('app-content'); node = node.parentElement) {
      for (const animation of node.getAnimations()) names.push((animation as CSSAnimation).animationName);
    }
    return names.filter((name) => name === 'route-in');
  });
  expect(await fadingAncestors('[data-route="/portfolio"] h1.sr-only')).toEqual([]);
  await setLab(page, { path: '/trade' });
  expect(await fadingAncestors('.trade-page-heading h1')).toEqual([]);
  await setLab(page, { path: '/history' });
  expect(await fadingAncestors('#main-content [data-page-heading]')).toEqual([]);
  // History's feed, below its heading, still arrives with the route fade.
  expect(await page.locator('#main-content [data-history-route-content]').evaluate((element) => element.getAnimations().map((animation) => (animation as CSSAnimation).animationName))).toContain('route-in');
});

test('reduced motion shows plain headings with no sweep and a still canvas', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await setLab(page, { path: '/trade' });
  const heading = page.locator('.trade-page-heading h1');
  await expect(heading).toBeVisible();
  expect(await heading.evaluate((element) => element.getAnimations().length)).toBe(0);
  expect(await heading.evaluate((element) => getComputedStyle(element).webkitTextFillColor === getComputedStyle(element).color)).toBe(true);
  expect(await page.evaluate(() => document.getAnimations().filter((animation) => /^canvas-drift-/.test((animation as CSSAnimation).animationName)).length)).toBe(0);
});

/** Play states of the two drifting canvas lights (body::before/::after). */
async function canvasStates(page: Page) {
  return page.evaluate(() => document.getAnimations()
    .filter((animation) => /^canvas-drift-/.test((animation as CSSAnimation).animationName))
    .map((animation) => animation.playState));
}

test('the decorative canvas remains absent while overlays and visibility change', async ({ page }) => {
  await open(page);
  const pseudoContent = await page.evaluate(() => ['::before', '::after'].map((pseudo) => getComputedStyle(document.body, pseudo).content));
  expect(pseudoContent).toEqual(['none', 'none']);
  expect(await canvasStates(page)).toEqual([]);
  for (const overlay of ['dialog', 'review'] as const) {
    await setLab(page, { overlay });
    expect(await canvasStates(page), `${overlay} leaves no canvas animation`).toEqual([]);
    await setLab(page, { overlay: 'none' });
    expect(await canvasStates(page), `${overlay} closed leaves no canvas animation`).toEqual([]);
  }
  const setVisibility = (state: 'hidden' | 'visible') => page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  await setVisibility('hidden');
  expect(await canvasStates(page)).toEqual([]);
  await setVisibility('visible');
  expect(await canvasStates(page)).toEqual([]);
});

test('data saver needs no canvas marker for an absent background', async ({ page }) => {
  await open(page, { initScript: "Object.defineProperty(navigator,'connection',{configurable:true,value:{saveData:true,addEventListener(){}}})" });
  await expect(page.locator('html')).not.toHaveAttribute('data-save-data', '');
  expect(await canvasStates(page)).toEqual([]);
});

test('More lists History beside Wallet & account and marks only external links', async ({ page }) => {
  await open(page);
  await setLab(page, { path: '/more', wallet: STATES[2][1] });
  const directory = page.locator('[data-utility-directory]');
  const links = directory.getByRole('link');
  await expect(links).toHaveCount(5);
  const hrefs = await links.evaluateAll((rows) => rows.map((row) => (row as HTMLAnchorElement).getAttribute('href')));
  expect(hrefs).toEqual(['/settings', '/history', '/docs', 'https://fxprotocol.gitbook.io/fx-docs', 'mailto:support@fxaeon.com']);
  const historyHeight = (await directory.getByRole('link', { name: /^History/ }).boundingBox())!.height;
  const accountHeight = (await directory.getByRole('link', { name: /^Wallet & account/ }).boundingBox())!.height;
  expect(historyHeight).toBeGreaterThanOrEqual(44);
  expect(Math.abs(historyHeight - accountHeight)).toBeLessThanOrEqual(1);
  expect(await links.evaluateAll((rows) => rows.filter((row) => row.getAttribute('target') === '_blank').length)).toBe(1);
  for (const link of await links.all()) {
    await expect(link).toHaveAccessibleName(/\S/);
  }
  await expect(directory.getByRole('link', { name: /Protocol docs.*opens in a new tab/ })).toHaveAttribute('target', '_blank');
  await expect(directory.getByRole('link', { name: /^FxAeon docs/ })).toHaveAttribute('href', '/docs');
  await expect(directory.getByRole('button', { name: /^Transaction settings,/ })).toBeVisible();
});

test('More keeps destinations available while disconnected; Wallet & account preserves its loading shape', async ({ page }) => {
  await open(page);
  await setLab(page, { path: '/more', wallet: STATES[0][1] });
  await expect(page.getByRole('status', { name: 'Loading account' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Receive', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^History/ })).toHaveAttribute('href', '/history');
  await setLab(page, { wallet: STATES[1][1] });
  await expect(page.getByRole('link', { name: /^History/ })).toHaveAttribute('href', '/history');
  await setLab(page, { wallet: STATES[2][1] });
  await expect(page.getByRole('button', { name: 'View connected account' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Receive', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^History/ })).toHaveAttribute('href', '/history');

  await setLab(page, { path: '/settings', wallet: STATES[0][1] });
  const loading = page.getByRole('status', { name: 'Loading account' });
  await expect(loading).toBeVisible();
  const avatarRadius = await loading.locator('.skeleton').first().evaluate((element) => {
    const style = getComputedStyle(element);
    return { radius: style.borderRadius, width: element.getBoundingClientRect().width };
  });
  expect(avatarRadius).toEqual({ radius: '50%', width: 40 });
  const loadingHeight = (await loading.boundingBox())!.height;
  await setLab(page, { wallet: STATES[2][1] });
  const card = page.getByRole('button', { name: 'View connected account' });
  await expect(card).toBeVisible();
  expect(Math.abs((await card.boundingBox())!.height - loadingHeight), 'Settings account card keeps its height').toBeLessThanOrEqual(1);
});

test('docs search results stay in the app with an arrow; only links that leave carry the leave mark', async ({ page }) => {
  await open(page);
  await setLab(page, { path: '/docs' });
  const nav = page.getByRole('navigation', { name: 'Pages', exact: true });
  await page.getByRole('button', { name: 'Search documentation', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search docs' });
  await search.fill('wallet');
  await expect(nav.locator('p[role="status"]')).toHaveText(/^\d+ documentation results? found$/);
  const results = nav.getByRole('link');
  await expect(results.first()).toBeVisible();
  const resultArrow = results.first().locator('[aria-hidden="true"]');
  await expect(resultArrow).toHaveCount(1);
  const resultArrowMask = await resultArrow.evaluate((icon) => getComputedStyle(icon).maskImage);
  expect(resultArrowMask).not.toBe('none');
  expect(await results.evaluateAll((links) => links.every((link) => !link.getAttribute('target')))).toBe(true);
  await page.getByRole('button', { name: 'More documentation options', exact: true }).click();
  const options = page.getByRole('navigation', { name: 'Documentation options', exact: true });
  await expect(options).toBeVisible();
  const leaving = options.locator('a[target="_blank"]');
  expect(await leaving.count()).toBeGreaterThan(0);
  for (const link of await leaving.all()) {
    const externalMark = link.locator(':scope > [aria-hidden="true"]');
    await expect(externalMark).toHaveCount(1);
    const externalMarkMask = await externalMark.evaluate((icon) => getComputedStyle(icon).maskImage);
    expect(externalMarkMask).not.toBe('none');
    expect(externalMarkMask).not.toBe(resultArrowMask);
    await expect(link).toContainText('(opens in a new tab)');
  }
  await expect(options.getByRole('link', { name: 'Open app', exact: true })).toHaveAttribute('href', '/');
  await expect(options.getByRole('link', { name: 'Open app', exact: true })).not.toHaveAttribute('target', '_blank');
});

test('sign-in, not-found and error screens scroll from their top when they do not fit, and lead back to Portfolio', async ({ page }) => {
  await open(page, { width: 568, height: 320 });
  const stages = [['/missing', 'link', 'Back to Portfolio'], ['/error', 'button', 'Try again'], ['/login', 'button', 'Connect wallet']] as const;
  for (const [path, role, action] of stages) {
    await setLab(page, { path, wallet: STATES[1][1] });
    const stage = page.locator('main.utility-stage');
    await expect(stage).toBeVisible();
    const geometry = await stage.evaluate((element) => ({
      firstTop: element.firstElementChild!.getBoundingClientRect().top,
      stageTop: element.getBoundingClientRect().top,
      overflowY: getComputedStyle(element).overflowY,
      zIndex: getComputedStyle(element).zIndex,
    }));
    expect(geometry.firstTop, `${path} is not cut off above`).toBeGreaterThanOrEqual(geometry.stageTop);
    expect(geometry.overflowY).toBe('auto');
    expect(geometry.zIndex, `${path} paints above the canvas lights`).toBe('1');
    const target = page.getByRole(role, { name: action });
    await target.scrollIntoViewIfNeeded();
    await expect(target).toBeInViewport();
    if (path !== '/missing') await expect(page.getByRole('link', { name: 'Back to Portfolio' })).toHaveAttribute('href', '/');
  }
});

/** WCAG contrast of each element's text against what is painted behind it,
 * compositing translucent backgrounds and the element's own opacity. */
async function contrasts(page: Page, selector: string) {
  return page.locator(selector).evaluateAll((elements) => {
    const parse = (value: string): number[] => {
      const srgb = value.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/);
      if (srgb) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255, srgb[4] === undefined ? 1 : Number(srgb[4])];
      const parts = value.match(/[\d.]+/g)!.map(Number);
      return [parts[0], parts[1], parts[2], parts[3] ?? 1];
    };
    const over = (top: number[], bottom: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);
    const backdrop = (element: Element | null): number[] => {
      const layers: number[][] = [];
      for (let node = element; node; node = node.parentElement) {
        const color = parse(getComputedStyle(node).backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] >= 1) break;
      }
      return layers.reverse().reduce((base, layer) => over(layer, base), parse(getComputedStyle(document.body).backgroundColor));
    };
    const luminance = (color: number[]) => {
      const [r, g, b] = color.slice(0, 3).map((channel) => {
        const value = channel / 255;
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return elements.map((element) => {
      let opacity = 1;
      for (let node: Element | null = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
      const behind = backdrop(element.parentElement?.closest('*') ?? null);
      const own = backdrop(element);
      const text = over(parse(getComputedStyle(element).color), own);
      const [paintedText, paintedBg] = [over([...text.slice(0, 3), opacity], behind), over([...own.slice(0, 3), opacity], behind)];
      const [light, dark] = [luminance(paintedText), luminance(paintedBg)].sort((a, b) => b - a);
      return { text: element.textContent?.trim().slice(0, 40), ratio: Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100, opacity };
    });
  });
}

/** Wait out the route fade and theme transitions (finite animations only). */
async function settle(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
    .map((animation) => animation.finished.catch(() => undefined))));
}

test('disabled and busy actions stay readable (AA) and look unavailable in dark mode', async ({ page }) => {
  await open(page);
  await setLab(page, { path: '/controls', wallet: STATES[1][1] });
  await expect(page.getByRole('button', { name: 'Not enough ETH for network fees' })).toBeDisabled();
  for (const theme of ['dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await settle(page);
    const results = await contrasts(page, 'main .button, main button:disabled strong, main label[data-disabled] strong, main label[data-disabled] small');
    expect(results.length).toBeGreaterThanOrEqual(8);
    for (const result of results) expect(result.ratio, `${result.text} in ${theme}`).toBeGreaterThanOrEqual(4.5);
    const unavailable = await page.getByRole('button', { name: 'Not enough ETH for network fees' }).evaluate((element) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--mint)';
      element.parentElement!.append(probe);
      const mint = getComputedStyle(probe).color;
      probe.remove();
      const style = getComputedStyle(element);
      return { opacity: style.opacity, background: style.backgroundColor, mint, cursor: style.cursor };
    });
    expect(unavailable.opacity).toBe('1');
    expect(unavailable.background, 'a disabled primary action does not look like an accent one').not.toBe(unavailable.mint);
    expect(unavailable.cursor).toBe('not-allowed');
  }
  // The selector is visible only for a connected wallet, so both options are enabled.
  await setLab(page, { path: '/portfolio', wallet: STATES[2][1] });
  await page.locator('.network-selector').click();
  await expect(page.locator('.network-selector-menu')).toBeVisible();
  await settle(page);
  const options = await contrasts(page, '.network-selector-menu button[data-network-option]');
  expect(options).toHaveLength(2);
  for (const option of options) expect(option.ratio, `${option.text} option`).toBeGreaterThanOrEqual(4.5);
  await expect(page.locator('.network-selector-menu button[data-network-option]')).toHaveCount(2);
  await expect(page.locator('.network-selector-menu button[data-network-option]:disabled')).toHaveCount(0);
  await setLab(page, { wallet: STATES[1][1] });
  await expect(page.locator('.network-selector')).toHaveCount(0);
});

test('keyboard focus shows one accent ring on the header, dock, rows and choices, and fields use the accent caret', async ({ page }) => {
  await open(page);
  await setLab(page, { path: '/more', wallet: STATES[2][1] });
  await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
  const targets = ['.network-selector', '[aria-label="Open wallet profile"]', '[data-mobile-more][data-active]', 'main a[href="/history"]'];
  for (const theme of ['dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await settle(page);
    for (const selector of targets) {
      // Focus by keyboard, so :focus-visible applies as it does for a keyboard user.
      await page.locator(selector).first().evaluate((element) => (element as HTMLElement).blur());
      await page.locator(selector).first().focus();
      const ring = await page.locator(selector).first().evaluate((element) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--focus-ring)';
        element.append(probe);
        const expected = getComputedStyle(probe).color;
        probe.remove();
        const style = getComputedStyle(element);
        return { color: style.outlineColor, style: style.outlineStyle, width: style.outlineWidth, expected, visible: element.matches(':focus-visible') };
      });
      expect(ring.visible, `${selector} takes keyboard focus`).toBe(true);
      expect({ color: ring.color, style: ring.style, width: ring.width }, `${selector} ring in ${theme}`).toEqual({ color: ring.expected, style: 'solid', width: '2px' });
    }
  }
  // A choice card rings for keyboard focus on its radio, not for a tap.
  await setLab(page, { path: '/controls' });
  const instant = page.getByRole('radio', { name: 'Instant' });
  await instant.focus();
  const choiceRing = await instant.evaluate((input) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--focus-ring)';
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    const style = getComputedStyle(input.closest('label')!);
    return { color: style.outlineColor, style: style.outlineStyle, expected };
  });
  expect(choiceRing).toEqual({ color: choiceRing.expected, style: 'solid', expected: choiceRing.expected });
  await page.getByText('Queued', { exact: true }).click({ force: true });
  await page.mouse.click(5, 5);
  await page.getByText('Instant', { exact: true }).click();
  expect(await instant.evaluate((input) => getComputedStyle(input.closest('label')!).outlineStyle), 'a tap shows no focus ring').toBe('none');

  await setLab(page, { path: '/docs' });
  await page.getByRole('button', { name: 'Search documentation', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search docs' });
  await expect(search).toBeEnabled();
  const caret = await search.evaluate((element) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--mint)';
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return { caret: getComputedStyle(element).caretColor, expected };
  });
  expect(caret.caret).toBe(caret.expected);
});

test('History first loads in its own feed layout, and offers a reload during a slow wallet startup', async ({ page }) => {
  await open(page);
  await setLab(page, { readyTimeoutMs: 800, path: '/history', wallet: STATES[0][1] });
  const feed = page.getByRole('region', { name: 'Transaction history' });
  await expect(feed).toBeVisible();
  await expect(feed).toHaveAttribute('aria-busy', 'true');
  // The waiting filters keep their place but take no focus or taps.
  expect(await feed.locator('select, input, button').evaluateAll((controls) => controls.length > 0 && controls.every((control) => control.closest('[inert]')))).toBe(true);
  await expect(page.locator('main .animate-pulse')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reload page' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(feed).toHaveCount(0);
  await setLab(page, { wallet: STATES[1][1] });
  await expect(page.locator('main').getByRole('button', { name: 'Connect wallet' })).toBeVisible();
});

test('the wallet notice offers Retry as a full 44px target without growing past its text', async ({ page }) => {
  await open(page);
  await setLab(page, { path: '/controls', wallet: STATES[1][1] });
  const notice = page.getByRole('status').filter({ hasText: 'Still waiting for the wallet provider.' });
  const retry = notice.getByRole('button', { name: 'Retry wallet provider' });
  await expect(retry).toBeVisible();
  const [button, toast] = [(await retry.boundingBox())!, (await notice.boundingBox())!];
  expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
  expect(button.y).toBeGreaterThanOrEqual(toast.y);
  expect(button.y + button.height).toBeLessThanOrEqual(toast.y + toast.height);
  expect(toast.height, 'one line of notice stays compact').toBeLessThanOrEqual(52);
});

/** The shell parts both the first-paint outline and the live shell draw. */
async function shellLayout(page: Page) {
  return page.evaluate(() => {
    const rect = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return [box.left, box.top, box.width, box.height].map((value) => Math.round(value));
    };
    const control = '.app-topbar-actions > span:not(.desktop-utility)';
    return {
      brand: rect('.app-topbar > a'),
      control: rect(control),
      network: rect(`${control} .network-selector`),
      identity: rect(`${control} > :last-child`),
      // The identity placeholder's shapes: an avatar and an address bar.
      shapes: [...document.querySelectorAll(`${control} > :last-child .skeleton`)].map((shape) => {
        const box = shape.getBoundingClientRect();
        return [box.left, box.top, box.width, box.height].map((value) => Math.round(value));
      }),
      more: rect('[data-mobile-more]'),
      dock: [...document.querySelectorAll('.tabbar .nav-item-mobile')].map((item) => `${item.textContent}${item.classList.contains('nav-item-active') ? '*' : ''}`),
      // Screen-reader-only Portfolio headings have no visible layout to match;
      // the public first paint and the lab's account body intentionally differ.
      // Visible History headings must still hand over at exactly the same rect.
      heading: (() => { const box = rect('.app-content h1'); return box && box[2] > 1 && box[3] > 1 ? box : null; })(),
    };
  });
}

for (const width of [320, 390, 840, 1440]) {
  test(`provider first paint matches the route layout at ${width}px`, async ({ page }) => {
    await open(page, { width });
    const content = page.locator('.app-workspace[inert] > .app-content');
    for (const [path, firstArea] of [['/trade', 'market'], ['/earn', 'summary'], ['/borrow', 'overview']]) {
      await setLab(page, { path, outline: true });
      const grid = await content.evaluate((root, area) => {
        const boxes = [...root.querySelectorAll('div')];
        const first = boxes.find(node => getComputedStyle(node).gridArea.split(' / ')[0] === area)!;
        const action = [...first.parentElement!.children].find(node => ['order', 'action'].includes(getComputedStyle(node).gridArea.split(' / ')[0]))!;
        const a = first.getBoundingClientRect(), b = action.getBoundingClientRect();
        return { sideBySide: b.left >= a.right, stacked: b.top >= a.bottom && Math.abs(b.left - a.left) <= 1, overflow: root.scrollWidth - root.clientWidth };
      }, firstArea);
      // Earn keeps the summary directly above the form even in its two-column layout.
      const split = path !== '/earn' && width >= (path === '/trade' ? 900 : 840);
      expect(grid, path).toEqual({ sideBySide: split, stacked: !split, overflow: 0 });
      if (path === '/trade') await expect(content.locator('.market-chart-content')).toBeVisible({ visible: width >= 900 });
    }
    await setLab(page, { path: '/move', outline: true });
    const move = await content.evaluate(root => {
      const pair = [...root.querySelectorAll('div')].find(node => node.children.length === 3 &&
        getComputedStyle(node).display === 'grid' && getComputedStyle(node).gridTemplateRows.split(' ').length === 3)!;
      const [source, , destination] = Array.from(pair.children, node => node.getBoundingClientRect());
      const css = getComputedStyle(root);
      const available = root.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      return { width: source.width, available, height: source.height, sameBounds: source.x === destination.x &&
        source.width === destination.width && source.height === destination.height, stacked: destination.y > source.bottom };
    });
    expect(move.sameBounds).toBe(true);
    expect(move.stacked).toBe(true);
    expect(move.width).toBe(Math.min(move.available, width >= 900 ? 494 : 440));
    expect(move.height).toBeGreaterThan(90);
    for (const path of ['/more', '/settings']) {
      await setLab(page, { path, outline: true });
      const initial = await content.locator('section').first().boundingBox();
      await setLab(page, { outline: false });
      await expect(page.locator('header.app-topbar')).toBeVisible();
      expect(await page.locator('main.app-content section').first().boundingBox(), path).toEqual(initial);
    }
    for (const [path, mode] of [['/send', 'send'], ['/qr', 'receive']]) {
      await setLab(page, { path, outline: true });
      const transfer = content.locator(`[data-transfer-workspace="${mode}"]`);
      await expect(transfer).toBeVisible();
      if (mode === 'receive') {
        const qr = await transfer.locator('[data-pending]').boundingBox();
        expect(qr!.height).toBe(qr!.width);
        expect(qr!.width).toBeLessThanOrEqual(236);
      }
    }
  });
}

test('the first-paint outline hands over to the live shell in place, at every phone width', async ({ page }) => {
  await open(page);
  for (const path of ['/portfolio', '/history']) {
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await setLab(page, { path, outline: true, wallet: STATES[0][1] });
      await expect(page.getByRole('status', { name: 'Loading FxAeon' })).toBeVisible();
      const outline = await shellLayout(page);
      await setLab(page, { outline: false });
      await expect(page.locator('header.app-topbar')).toBeVisible();
      const live = await shellLayout(page);
      expect(live, `${path} at ${width}px`).toEqual(outline);
      expect(live.shapes, 'the entry placeholder draws a compact label').toHaveLength(1);
    }
  }
  // History's feed was already drawn by the outline, so it takes its place without fading in again.
  await setLab(page, { path: '/history', outline: true });
  await setLab(page, { outline: false });
  const feed = page.locator('.app-content > :not(.page-header)').first();
  expect(await feed.evaluate((element) => element.getAnimations().map((animation) => (animation as CSSAnimation).animationName))).not.toContain('route-in');
});

test('Borrow has its own tab and More stays reachable through the full mobile navigation range', async ({ page }) => {
  await open(page);
  const dock = page.locator('nav.mobile-tabbar');
  const more = page.locator('[data-mobile-more]');
  for (const width of [320, 390, 640, 768, 839]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(dock).toBeVisible();
    await expect(more).toBeVisible();
    await expect(more).toHaveAttribute('type', 'button');
    await expect(more).toHaveAccessibleName('Open menu');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    const box = (await more.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  for (const [path, active] of [['/portfolio', 'Portfolio'], ['/positions', 'Trade'], ['/earn', 'Earn'], ['/borrow', 'Borrow'], ['/move', 'Move']] as const) {
    await setLab(page, { path });
    await expect(dock.locator('[aria-current="page"]')).toHaveText(active);
    await expect(more).not.toHaveAttribute('data-active');
  }
  // Docs uses its own reader chrome; these destinations use AppShell.
  for (const path of ['/more', '/settings', '/history', '/qr', '/send']) {
    await setLab(page, { path });
    await expect(more).toHaveAttribute('data-active', 'true');
    await expect(dock.locator('[aria-current="page"]')).toHaveCount(0);
  }
});

test('the dock names Portfolio and keeps compact 44px targets at 320px and 390px', async ({ page }) => {
  await open(page, { width: 320, height: 700 });
  await setLab(page, { wallet: STATES[2][1] });
  const nav = page.locator('nav.mobile-tabbar');
  await expect(nav.getByRole('link', { name: 'Portfolio', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1, name: 'Portfolio' })).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(nav).toBeVisible();
    const geometry = await nav.locator('.tabbar').evaluate((dock) => {
      const rect = dock.getBoundingClientRect();
      return { height: rect.height, links: [...dock.querySelectorAll<HTMLElement>('.nav-item-mobile')].map((item) => {
        const box = item.getBoundingClientRect();
        return { label: item.querySelector<HTMLElement>('.nav-label')?.textContent, width: box.width, height: box.height };
      }) };
    });
    expect(geometry.height, `dock is compact at ${width}px`).toBeLessThanOrEqual(60);
    expect(geometry.links).toHaveLength(5);
    expect(geometry.links.map(item => item.label)).toEqual(['Portfolio', 'Trade', 'Earn', 'Borrow', 'Move']);
    for (const item of geometry.links) {
      expect(Math.min(item.width, item.height), `${item.label} keeps a 44px touch target at ${width}px`).toBeGreaterThanOrEqual(44);
    }
  }
  for (const theme of ['dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    const fits = await nav.locator('.nav-item-mobile').evaluateAll((items) => items.map((item) => {
      const label = item.querySelector<HTMLElement>('.nav-label')!;
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      const box = item.getBoundingClientRect();
      return { label: label.textContent, spare: box.width - text.width, lines: range.getClientRects().length };
    }));
    for (const item of fits) {
      expect(item.spare, `${item.label} needs breathing room in the ${theme} dock`).toBeGreaterThanOrEqual(8);
      expect(item.lines, `${item.label} stays on one line`).toBe(1);
    }
  }
});


test('mobile menu toggles in place and preserves the live form, URL, history state and scroll', async ({ page }) => {
  await open(page);
  await page.goto(`${LAB_ORIGIN}/trade?market=ETH#ticket`);
  const input = page.getByRole('textbox', { name: 'Trade amount' });
  await input.fill('123.456');
  const originalInput = await input.elementHandle();
  const originalUrl = page.url();
  const originalBodyOverflow = await page.evaluate(() => document.body.style.overflow);
  await page.evaluate(() => {
    window.history.replaceState({ ...window.history.state, draftMarker: 'keep-me' }, '', window.location.href);
    document.querySelector<HTMLElement>('[data-shell-content]')!.scrollTop = 180;
  });
  const initialHistoryState = await page.evaluate(() => window.history.state);
  const initialScroll = await page.locator('[data-shell-content]').evaluate(element => element.scrollTop);
  expect(initialScroll).toBeGreaterThan(0);
  for (let repetition = 0; repetition < 3; repetition++) {
    await page.getByRole('button', { name: 'Open menu', exact: true }).click();
    const menu = page.getByRole('dialog', { name: 'More menu', exact: true });
    await expect(menu).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
    await expect(menu.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
    const close = menu.getByRole('button', { name: 'Close menu', exact: true });
    await expect(page.locator('.app-shell')).toHaveAttribute('inert');
    await expect(input).toBeHidden();
    await expect(page).toHaveURL(originalUrl);
    await close.click();
    await expectMenuDismissed(page, originalBodyOverflow);
    await expect(input).toHaveValue('123.456');
    expect(await originalInput!.evaluate(element => element.isConnected)).toBe(true);
    await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toBeFocused();
    await expect.poll(() => page.locator('[data-shell-content]').evaluate(element => element.scrollTop)).toBe(initialScroll);
    await expect.poll(() => page.evaluate(() => window.history.state)).toEqual(initialHistoryState);
  }
});

test('Escape, browser Back, quick reopening and Forward never discard the draft or strand a menu', async ({ page }) => {
  await open(page);
  await page.goto(`${LAB_ORIGIN}/trade?market=ETH#ticket`);
  const input = page.getByRole('textbox', { name: 'Trade amount' });
  await input.fill('42');
  const initialUrl = page.url();
  const originalBodyOverflow = await page.evaluate(() => document.body.style.overflow);
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.keyboard.press('Escape');
  await expectMenuDismissed(page, originalBodyOverflow);
  await expect(input).toHaveValue('42');

  // Close and reopen in one task while the previous Back cleanup is pending.
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.evaluate(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="Close menu"]')!.click();
    await Promise.resolve();
    document.querySelector<HTMLButtonElement>('[data-mobile-more]')!.click();
  });
  await expect(page.getByRole('dialog', { name: 'More menu', exact: true })).toBeVisible();
  await page.goBack();
  await expectMenuDismissed(page, originalBodyOverflow);
  await expect(input).toHaveValue('42');
  await expect(page).toHaveURL(initialUrl);
  await page.goForward();
  await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(input).toHaveValue('42');
  await expectMenuDismissed(page, originalBodyOverflow);
});

test('menu navigation removes its temporary Back stop and never overwrites a newer route', async ({ page }) => {
  await open(page);
  const originalBodyOverflow = await page.evaluate(() => document.body.style.overflow);
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.getByRole('dialog', { name: 'More menu', exact: true }).getByRole('link', { name: /^History\b/ }).click();
  await expect(page).toHaveURL(`${LAB_ORIGIN}/history`);
  await expect(page.getByRole('heading', { name: 'History', exact: true, level: 1 })).toBeVisible();
  await expectMenuDismissed(page, originalBodyOverflow);
  await page.goBack();
  await expect(page).toHaveURL(`${LAB_ORIGIN}/`);
  await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toHaveAttribute('aria-expanded', 'false');
});

test('menu keyboard focus stays in visible controls and nested settings dismiss first', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'More menu', exact: true });
  await expect(menu.getByRole('button', { name: 'Close menu', exact: true })).toBeFocused();
  const initialUrl = page.url();
  const close = menu.getByRole('button', { name: 'Close menu', exact: true });
  const search = menu.getByRole('button', { name: 'Search', exact: true });
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('link', { name: /Wallet & account/ })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(search).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  const support = menu.getByRole('link', { name: 'Feedback & reports Email FxAeon support' });
  await expect(support).toBeFocused();
  await expect(support).toHaveAttribute('href', 'mailto:support@fxaeon.com');
  await page.keyboard.press('Tab');
  await expect(search).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await expect(page).toHaveURL(initialUrl);
  await menu.getByRole('button', { name: /^Transaction settings,/ }).click();
  const settings = page.getByRole('dialog', { name: 'Transaction settings', exact: true });
  await expect(settings).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toBeFocused();
});

test('workspace menu stays usable across resize and respects reduced motion', async ({ page }) => {
  await open(page, { width: 320, height: 700 });
  const originalBodyOverflow = await page.evaluate(() => document.body.style.overflow);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await expect(page.locator('#mobile-more-menu')).toHaveCSS('animation-name', 'none');
  expect(await page.locator('#mobile-more-menu').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Close menu', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'More menu', exact: true })).toHaveCount(0);
  const desktopMore = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'More' });
  await expect(desktopMore).toBeFocused();
  await desktopMore.press('Enter');
  await expect(page.getByRole('dialog', { name: 'More menu' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 700 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
  await expectMenuDismissed(page, originalBodyOverflow);
});

for (const [path, readableWidth, childWidth] of [['/trade', 1120, 1120], ['/more', 800, 800], ['/send', 560, 560]] as const) {
  test(`desktop ${readableWidth}px content gutters scroll the same main at 1920px`, async ({ page }) => {
    // Keep even the compact More directory scrollable in this gutter interaction test.
    await open(page, {width: 1920, height: path === '/more' ? 360 : 480});
    await setLab(page, {path, wallet: STATES[2][1]});
    const main = page.locator('[data-shell-content]');
    const header = page.locator('header.app-topbar');
    await expect(main.locator(path === '/more' ? '[data-utility-directory]' : path === '/trade' ? '.trade-workspace' : ':scope > div')).toBeVisible();
    await expect.poll(() => main.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
    const geometry = await main.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const left = rect.left + parseFloat(style.paddingLeft);
      const right = rect.right - parseFloat(style.paddingRight);
      const child = element.querySelector('.trade-workspace, [data-product-layout="account"], :scope > div')!.getBoundingClientRect();
      return {left, right, mainLeft: rect.left, mainRight: rect.right,
        y: rect.top + 100, viewport: innerWidth, width: right - left,
        childWidth: child.width,
        childCenter: child.x + child.width / 2};
    });
    expect(geometry.width).toBe(readableWidth);
    expect(geometry.childWidth).toBe(childWidth);
    const railRight = (await page.locator('[data-desktop-sidebar]').boundingBox())!.width;
    expect(geometry.childCenter).toBe((railRight + geometry.viewport) / 2);
    expect(geometry.mainLeft).toBe(railRight);
    expect(geometry.mainRight).toBe(geometry.viewport);
    expect((geometry.left + geometry.right) / 2).toBe((railRight + geometry.viewport) / 2);
    for (const x of [(geometry.mainLeft + geometry.left) / 2, (geometry.right + geometry.mainRight) / 2]) {
      await main.evaluate(element => { element.scrollTop = 0; });
      await page.mouse.click(x, geometry.y);
      await page.mouse.wheel(0, 240);
      await expect.poll(() => main.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      await page.waitForTimeout(250);
      await main.evaluate(element => { element.scrollTop = 0; });
      await page.mouse.click(x, geometry.y);
      await page.keyboard.press('PageDown');
      await expect.poll(() => main.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      await page.waitForTimeout(250);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }
    await main.evaluate(element => { element.scrollTop = 0; });
    const headerBox = (await header.boundingBox())!;
    await page.mouse.move(headerBox.x + headerBox.width / 2, headerBox.y + headerBox.height / 2);
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(250);
    expect(await main.evaluate(element => element.scrollTop)).toBe(0);
    await page.locator('[data-desktop-sidebar]').getByRole('link', {name: 'Trade', exact: true}).focus();
    await page.keyboard.press('PageDown');
    await page.waitForTimeout(200);
    expect(await main.evaluate(element => element.scrollTop)).toBe(0);
    const settledWidth = await main.evaluate(element => {
      const style = getComputedStyle(element);
      return element.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    });
    expect(settledWidth).toBe(readableWidth);
    if (path === '/more') {
      await page.getByRole('button', {name: /^Transaction settings,/}).click();
      const dialog = page.getByRole('dialog', {name: 'Transaction settings', exact: true});
      await expect(dialog).toBeVisible();
      const previousScroll = await main.evaluate(element => element.scrollTop);
      await page.mouse.move((geometry.mainLeft + geometry.left) / 2, geometry.y);
      await page.mouse.wheel(0, 240);
      await dialog.getByRole('button', {name: 'Close transaction settings', exact: true}).focus();
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(200);
      expect(await main.evaluate(element => element.scrollTop)).toBe(previousScroll);
    }
  });
}
