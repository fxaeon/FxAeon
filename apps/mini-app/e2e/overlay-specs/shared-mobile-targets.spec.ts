import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { buildAppShellLab, LAB_ORIGIN, serveAppShellLab } from '../harness/app-shell-build';
import { buildPortfolioStatesLab } from '../harness/portfolio-states-build';

let shell: Awaited<ReturnType<typeof buildAppShellLab>>;
let portfolio: Awaited<ReturnType<typeof buildPortfolioStatesLab>>;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  shell = await buildAppShellLab();
  portfolio = await buildPortfolioStatesLab();
});

async function expectFullTarget(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const geometry = await control.evaluate(element => {
    const box = element.getBoundingClientRect();
    return {
      width: box.width, height: box.height,
      edgesHit: [box.top + 1, box.bottom - 1].every(y => {
        const hit = document.elementFromPoint(box.left + box.width / 2, y);
        return hit === element || (hit !== null && element.contains(hit));
      }),
    };
  });
  expect(geometry.width).toBeGreaterThanOrEqual(44);
  expect(geometry.height).toBeGreaterThanOrEqual(44);
  expect(geometry.edgesHit).toBe(true);
}

for (const width of [320, 390]) {
  test(`Portfolio network filter fills its row with a full hit surface at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const publicRoot = resolve(__dirname, '../../public');
    await page.route('http://touch.lab/**', async route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/lab.css') return route.fulfill({ contentType: 'text/css', body: portfolio.css });
      if (pathname === '/lab.js') return route.fulfill({ contentType: 'text/javascript', body: portfolio.script });
      const asset = resolve(publicRoot, `.${pathname}`);
      if (pathname !== '/' && existsSync(asset)) return route.fulfill({ body: readFileSync(asset), contentType: pathname.endsWith('.svg') ? 'image/svg+xml' : 'image/png' });
      return route.fulfill({ contentType: 'text/html', body: '<html lang="en" data-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/lab.css"></head><body><div id="root"></div><script>window.__portfolioStates={stage:"loaded",route:"/portfolio",theme:"dark"}</script><script src="/lab.js"></script></body></html>' });
    });
    await page.goto('http://touch.lab/');
    const trigger = page.getByRole('button', { name: /^Portfolio network:/ });
    await expect(trigger).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expectFullTarget(trigger);
    const appearance = await trigger.evaluate(element => ({
      triggerHeight: element.getBoundingClientRect().height,
      iconHeight: element.querySelector('svg:last-child')!.getBoundingClientRect().height,
      rowHeight: element.parentElement!.getBoundingClientRect().height,
    }));
    expect(appearance.triggerHeight).toBe(44);
    expect(appearance.iconHeight).toBe(12);
    expect(appearance.rowHeight).toBe(appearance.triggerHeight);
    for (const y of [1, 43]) {
      await trigger.click({ position: { x: 20, y } });
      await expect(page.getByRole('menu', { name: 'Filter by network' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath(`portfolio-${width}.png`), animations: 'disabled' });
  });

  test(`More custom slippage input fills its existing 44px row at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await serveAppShellLab(page, shell);
    await page.goto(`${LAB_ORIGIN}/more`);
    await page.getByRole('button', { name: /^Transaction settings/ }).click();
    const panel = page.getByRole('dialog', { name: 'Transaction settings' });
    await expect(panel).toBeVisible();
    const input = panel.getByRole('textbox', { name: 'Slippage tolerance percentage', exact: true });
    await expectFullTarget(input);
    expect(await input.evaluate(element => element.closest('label')!.getBoundingClientRect().height)).toBe(44);
    for (const y of [1, 43]) {
      await input.click({ position: { x: 20, y } });
      await expect(input).toBeFocused();
      await input.evaluate(element => (element as HTMLInputElement).blur());
    }
    await input.fill('0.75');
    await input.press('Enter');
    await expect(input).toHaveValue('0.75');
    expect(await panel.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath(`settings-${width}.png`), animations: 'disabled' });
  });
}
