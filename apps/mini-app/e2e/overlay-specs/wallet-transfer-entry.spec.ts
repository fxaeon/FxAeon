import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { buildLabGlobalCss } from '../harness/portfolio-states-build';
import { LAB_ORIGIN, serveAppShellLab } from '../harness/app-shell-build';
import { WALLET_READY_TIMEOUT_MS } from '../../src/lib/wallet/connectWatch';

const app = resolve(__dirname, '../..');
const appRequire = createRequire(resolve(app, 'package.json'));
const esbuild = createRequire(appRequire.resolve('tsx/package.json'))('esbuild');
const address = '0x930f0000000000000000000000000000000098b9';
const routes = [
  { path: '/send', title: 'Send', context: 'Choose an asset, amount, and recipient.' },
  { path: '/qr', title: 'Receive', context: 'Use your wallet address or QR code to receive assets.' },
] as const;

// Mount the two real pages inside their normal data providers. Supply wallet
// state at the adapter boundary so the CTA can transition without a signer.
const fixture = `
  import { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
  import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
  import { LocaleProvider } from '@/lib/i18n';
  import { FxWalletContext } from '@/lib/wallet/context';
  import WalletRouteProviders from '@/components/WalletRouteProviders';
  import Send from '@/app/send/page';
  import Receive from '@/app/qr/page';

  function Fixture() {
    const [stage, setStage] = useState(location.search.slice(1) || 'disconnected');
    const selectedWallet = stage === 'connected' ? { address: '${address}', chainId: 1 } : undefined;
    const wallet = { ready: stage !== 'loading', authenticated: !!selectedWallet || stage === 'choice',
      selectionRequired: stage === 'choice', selectedWallet, address: selectedWallet?.address,
      wallets: selectedWallet ? [selectedWallet] : [], chainId: 1, connectionVersion: selectedWallet ? 1 : 0,
      isEmbedded: false, connect: async () => setStage('connected') };
    return <PathnameContext.Provider value={location.pathname}>
      <AppRouterContext.Provider value={{ prefetch() {} }}>
        <LocaleProvider><FxWalletContext.Provider value={wallet}><WalletRouteProviders>
          {location.pathname === '/send' ? <Send /> : <Receive />}
        </WalletRouteProviders></FxWalletContext.Provider></LocaleProvider>
      </AppRouterContext.Provider>
    </PathnameContext.Provider>;
  }
  createRoot(document.getElementById('root')).render(<Fixture />);
`;

let lab: Parameters<typeof serveAppShellLab>[1];
test.beforeAll(async () => {
  const [bundle, globals] = await Promise.all([
    esbuild.build({ stdin: { contents: fixture, resolveDir: app, loader: 'tsx' }, absWorkingDir: app,
      outfile: 'transfer-entry.js', bundle: true, write: false, jsx: 'automatic', platform: 'browser',
      format: 'iife', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
      loader: { '.module.css': 'local-css' } }),
    buildLabGlobalCss(),
  ]);
  const files = bundle.outputFiles as { path: string; text: string }[];
  lab = {
    script: files.find(file => file.path.endsWith('.js'))!.text,
    css: globals + files.find(file => file.path.endsWith('.css'))!.text,
    html: '<!doctype html><html lang="en" data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/lab.css"><body style="font-family:var(--font-sans)"><div id="root"></div><script src="/lab.js"></script></body></html>',
  };
});

async function open(page: Page, path: string) {
  await page.route('**/*', route => route.abort());
  await page.routeWebSocket('**/*', socket => socket.close());
  await serveAppShellLab(page, lab);
  await page.goto(LAB_ORIGIN + path);
  return page.getByRole('main');
}

test('Receive reserves the QR and copy action until the selected address is ready', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 740 });
  const main = await open(page, '/qr?loading');
  const action = main.getByRole('button', { name: 'Copy address', exact: true });
  const pending = main.getByRole('status', { name: 'Loading wallet QR code' });
  await expect(action).toBeDisabled();
  const tile = await pending.boundingBox();
  const measure = () => action.evaluate(button => {
    const box = button.getBoundingClientRect();
    return [button.offsetWidth, button.offsetHeight, box.top - button.closest('.ui-card')!.getBoundingClientRect().top];
  });
  const before = await measure();
  await page.goto(LAB_ORIGIN + '/qr?connected');
  await expect(action).toBeEnabled();
  await expect(main.getByText(address, { exact: true })).toBeVisible();
  const qr = main.locator('svg').filter({ has: page.locator('title', { hasText: 'Your wallet address for Ethereum or Base' }) });
  const loaded = await qr.boundingBox();
  expect(loaded!.width).toBeCloseTo(tile!.width, 1);
  expect(loaded!.height).toBeCloseTo(tile!.height, 1);
  expect(await measure()).toEqual(before);
});

for (const route of routes) {
  for (const width of [320, 390, 1440]) {
    test(`${route.title} contextual entry at ${width}px`, async ({ page }, testInfo) => {
      const height = width === 1440 ? 900 : width === 320 ? 568 : 844;
      await page.setViewportSize({ width, height });
      const main = await open(page, route.path);
      await expect(main.getByRole('heading', { name: route.title, level: 1, exact: true })).toBeVisible();
      await expect(main.getByRole('heading')).toHaveCount(1);
      const entry = main.locator('[data-transfer-entry]');
      const copy = entry.getByText(route.context, { exact: true });
      await expect(copy).toBeVisible();
      const button = entry.getByRole('button', { name: 'Connect wallet', exact: true });
      await expect(button).toBeVisible();
      await expect(entry.getByRole('button')).toHaveCount(1);
      await expect(main.getByText(/0x[0-9a-f]{40}/i)).toHaveCount(0);
      await expect(main.getByRole('button', { name: 'Copy address' })).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      const action = (await button.boundingBox())!;
      const body = (await copy.boundingBox())!;
      const heading = (await main.getByRole('heading', { level: 1 }).boundingBox())!;
      expect(body.y).toBeGreaterThanOrEqual(heading.y + heading.height);
      expect(body.y - (heading.y + heading.height)).toBeLessThanOrEqual(32);
      const sending = route.path === '/send';
      await expect(main.getByRole('link', { name: sending ? 'Receive' : 'Send', exact: true }))
        .toHaveAttribute('href', sending ? '/qr' : '/send');
      if (sending) await expect(entry.getByText('No wallet connected')).toBeVisible();
      else await expect(entry.getByRole('listitem')).toHaveText(['Ethereum', 'Base']);
      expect(body.y + body.height).toBeLessThanOrEqual(action.y);
      expect(action.y + action.height).toBeLessThanOrEqual(height);
      expect(action.height).toBeGreaterThanOrEqual(52);
      expect(action.x + action.width).toBeLessThanOrEqual(width);
      expect(await main.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`${width}-${route.path.slice(1)}.png`) });
      await button.click();
      if (route.path === '/send') await expect(main.getByLabel('Recipient address')).toBeVisible();
      else await expect(main.getByText(address, { exact: true })).toBeVisible();
      await expect(entry).toHaveCount(0);
    });
  }

  test(`${route.title} retains provider recovery and wallet choice`, async ({ page }) => {
    await page.clock.install();
    const main = await open(page, route.path + '?loading');
    const pending = main.getByRole('status', { name: route.path === '/qr' ? 'Loading wallet QR code' : 'Loading sending wallet' });
    await expect(pending).toBeVisible();
    await expect(pending).toHaveText('');
    if (route.path === '/qr') {
      await expect(main.getByRole('button', { name: 'Copy address' })).toBeDisabled();
      await expect(main.getByText(address, { exact: true })).toHaveCount(0);
    }
    await expect(main.getByRole('button', { name: 'Connect wallet' })).toHaveCount(0);
    await page.clock.fastForward(WALLET_READY_TIMEOUT_MS + 1);
    await expect(main.getByRole('button', { name: 'Reload page' })).toBeVisible();
    await expect(main.getByRole('alert')).toHaveCount(0);
    await page.goto(LAB_ORIGIN + route.path + '?choice');
    await expect(main.getByRole('link', { name: 'Choose wallet' })).toHaveAttribute('href', '/settings');
    await expect(main.getByText(route.context, { exact: true })).toHaveCount(0);
  });
}
