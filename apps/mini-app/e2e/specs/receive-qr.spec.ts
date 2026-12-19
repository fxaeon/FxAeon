import { expect, test } from '../fixtures/test';

const address = '0x930f0000000000000000000000000000000098b9';
test.use({ browserWallet: { address, initiallyConnected: true } });

test('Receive keeps a four-module quiet zone around the selected wallet QR', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/qr');
  const main = page.getByRole('main');
  await expect(main.getByRole('button', { name: 'Copy address' })).toBeVisible();
  await expect(main.getByText(address, { exact: true })).toBeVisible();

  const code = main.locator('svg').filter({ has: page.locator('title', { hasText: 'Your wallet address for Ethereum or Base' }) });
  const quietZone = await code.evaluate((element: SVGSVGElement) => {
    // qrcode.react uses one viewBox unit per module; the last path draws the dark modules.
    const ink = element.querySelector<SVGPathElement>('path:last-of-type')!.getBBox();
    const box = element.viewBox.baseVal;
    return Math.min(ink.x, ink.y, box.width - ink.x - ink.width, box.height - ink.y - ink.height);
  });
  expect(quietZone).toBeGreaterThanOrEqual(4);
  const notice = main.getByRole('note');
  const dock = page.locator('nav.mobile-tabbar');
  await expect(dock).toBeVisible();
  await expect(notice).toBeVisible();
  await expect.poll(async () => {
    const noticeBox = await notice.boundingBox();
    const dockBox = await dock.boundingBox();
    return noticeBox && dockBox && noticeBox.y + noticeBox.height <= dockBox.y;
  }).toBe(true);
});
