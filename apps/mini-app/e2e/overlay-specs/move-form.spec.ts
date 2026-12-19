import { createRequire } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { enlargeFormText, trackFormLandmarks } from '../harness/form-metric-geometry';

const app = resolve(__dirname, '../..');
const req = createRequire(resolve(app, 'package.json'));
const esbuild = createRequire(req.resolve('tsx/package.json'))('esbuild');
const postcss = req('postcss');
const tailwind = req('@tailwindcss/postcss');

// Real Move form, amount entry, asset picker, settings, CSS and local marks.
// Wallet/market data and the review boundary are fixtures; nothing is sent.
const mocks: Record<string, string> = {
  '@/components/AccountControls': `export const useVerifiedWalletName = address => address ? globalThis.__moveForm.verifiedWalletName ?? null : null;`,
  'next/link': `export default ({href,children,prefetch,...props}) => <a href={href} {...props}>{children}</a>;`,
  'next/navigation': `export const useRouter = () => ({push:()=>{},replace:()=>{},back:()=>{}});export const usePathname=()=>'/move';import {useSyncExternalStore} from 'react'; const subscribe=f=>{window.addEventListener('popstate',f);return ()=>window.removeEventListener('popstate',f)};export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(subscribe,()=>location.search));`,
  '@/components/ui': `export const AppShell=({children})=><main className="move-fixture-shell">{children}</main>;export const Card=({children,className,...props})=><section className={'ui-card '+className} {...props}>{children}</section>;`,
  '@/components/PriceProvider': `export {useUsdPrices} from '@/components/PriceContext';`,
  '@/components/WalletDataProvider': `
    const refresh = async () => {};
    export function useMoveBalances({chainId}) {
      const status = globalThis.__moveForm.balanceStatus;
      if (status) return {status, refresh};
      return {status:'ready', data:{balances:{
        fxUSD:{status:'ready',amount:chainId===1?(globalThis.__moveForm.usdBalance??'1000'):'3.5'},
        fxSAVE:{status:'ready',amount:chainId===1?(globalThis.__moveForm.shareBalance??'200'):'0.0125'},
      }}, refresh};
    }
    export const useWalletBalances = useMoveBalances;`,
  '@/lib/wallet': `export const usePrivyWallet=()=>({...globalThis.__moveForm.wallet,sendTransaction:()=>{throw new Error('No transactions in this fixture');}});`,
  '@/lib/telegram': `export const haptic=()=>{};export const openExternalLink=()=>false;`,
  '@/lib/fx/gasFeePolicy': `export const fetchGasTierQuotes=async()=>({tiers:{standard:{gasPriceWei:1n},fast:{gasPriceWei:2n},rapid:{gasPriceWei:3n}}});`,
  '@/components/ActionReview': `
    export function ActionReview({editor, renderEditorFeedback, blocker, label, triggerLabel, disabled, planBuilder}) {
      const wallet = globalThis.__moveForm.wallet;
      const connected = wallet.authenticated && wallet.address;
      const actionLabel = connected && !blocker && !disabled && planBuilder && wallet.ready ? triggerLabel : undefined;
      return <>{editor}{renderEditorFeedback?.(globalThis.__moveForm.reviewError ?? null)}<div className="reviewTrigger"><button className="button button-primary"
        disabled={disabled || (connected && (Boolean(blocker) || !planBuilder || !wallet.ready))}>
        {connected ? blocker || actionLabel || label : 'Connect wallet'}
      </button></div></>;
    }`,
  '@/lib/fx': `export const asFxSdkRpcTransport=v=>v;export const assertAddress=v=>v;export const assertBridgeActionTarget=()=>{};export const advancedBridgePolicy=()=>({});export const assertChecksummedAddress=v=>v;export const assertPublicClientChain=()=>{};export const bridgeDeliveryLowerBound=()=>0n;export const getBridgeApprovalAllowance=async()=>0n;export const getFxReadFacade=()=>({});export const withReadDeadline=v=>v;export const getPublicClient=()=>({readContract:async()=>0n});export const planBridgeRoute=async()=>({});export const resolveBridgeApprovalTokenAddress=()=> '0x0000000000000000000000000000000000000001';export const resolveBridgeTokenAddress=resolveBridgeApprovalTokenAddress;export const requireRpcUrl=()=> 'http://localhost';export const restoreSignatureRequiredDraftFromSearch=()=>undefined;export const validateAdvancedBridgeContracts=async()=>({});`,
  '@/lib/fx/bridgePreview': `export const BRIDGE_PREVIEW_TTL=30000;export const fetchBridgePreview=async({amount,token,sourceChainId})=>{(globalThis.__moveForm.quotes??=[]).push({amount:String(amount),token,sourceChainId});if(globalThis.__moveForm.fundedFetch)return globalThis.__moveForm.fundedFetch(amount);if(globalThis.__moveForm.failQuote)throw new Error('Quote unavailable');return {readAt:Date.now(),nativeFee:1234567890123456n,minimumReceived:amount-10000000000000000n,estimatedReceived:amount-123456789012345n,nativeBalance:10n**18n,sourceGas:2n*10n**15n};};export const fetchCanonicalBridgeEstimate=async({amount})=>{if(globalThis.__moveForm.canonicalFetch)return globalThis.__moveForm.canonicalFetch(amount);if(globalThis.__moveForm.failQuote)throw new Error('Quote unavailable');return {readAt:Date.now(),nativeFee:1234567890123456n,minimumReceived:amount-10000000000000000n,estimatedReceived:amount-123456789012345n};};export const isFreshBridgePreview=(p)=>Boolean(p&&Date.now()-p.readAt<30000);export const readBridgeReceiptEstimate=async()=>undefined;`,
};
let bundle: { script: string; css: string };
test.beforeAll(async () => {
  const result = await esbuild.build({
    stdin: { contents: `
      import React, {useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {PriceContext} from '@/components/PriceContext';
      import MovePage from './src/app/move/page';
      const disconnected = new URLSearchParams(location.search).has('disconnected');
      globalThis.__moveForm = {wallet:{ready:true,authenticated:!disconnected,address:disconnected?undefined:'0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',chainId:1,connectionVersion:1}};
      function Fixture() {
        const [quote, setQuote] = useState({status:'ready',prices:{fxUSD:1,fxSAVE:1.04,ETH:2500},updatedAt:Date.now()});
        globalThis.__moveForm.setQuote = setQuote;
        return <PriceContext.Provider value={{...quote,refresh:async()=>{}}}><MovePage/></PriceContext.Provider>;
      }
      createRoot(document.getElementById('root')).render(<Fixture/>);`, loader: 'tsx', resolveDir: app },
    bundle: true, write: false, outdir: 'move-form-fixture', format: 'iife', platform: 'browser', target: 'es2022', jsx: 'automatic', loader: { '.module.css': 'local-css' },
    plugins: [{ name: 'move-fixtures', setup(build: any) {
      build.onResolve({ filter: /^(@\/|next\/)/ }, ({ path }: { path: string }) => {
        if (mocks[path]) return { path, namespace: 'fixture' };
        const base = resolve(app, 'src', path.slice(2));
        return { path: [base, `${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')].find(file => existsSync(file) && statSync(file).isFile()) ?? base };
      });
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }: { path: string }) => ({ contents: mocks[path], loader: 'tsx', resolveDir: app }));
    } }],
  });
  const globals = await postcss([tailwind()]).process(readFileSync(resolve(app, 'src/app/globals.css'), 'utf8'), { from: resolve(app, 'src/app/globals.css') });
  bundle = { script: result.outputFiles.find((file: { path: string }) => file.path.endsWith('.js')).text,
    css: `${globals.css}\n${readFileSync(resolve(app, 'src/app/product-shell.css'), 'utf8')}\n${result.outputFiles.find((file: { path: string }) => file.path.endsWith('.css')).text}\n@font-face{font-family:MoveInter;src:url('/fixture-font.woff2');font-weight:100 900}:root{--font-sans:MoveInter}body{font-family:MoveInter,system-ui,sans-serif}.reviewTrigger{margin-top:12px}.reviewTrigger button{width:100%}` };
});
async function mount(page: Page, width: number, { disconnected = false, height = 900, shellStyle = 'padding-block:24px 80px' } = {}) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width, height });
  await page.route('http://move.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/move') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html data-theme="dark"><head></head><body><div id="root"></div></body></html>' });
    if (path === '/fixture-font.woff2') {
      const font = process.env.FXAEON_REVIEW_INTER_FONT || resolve(app, 'src/app/fonts/inter-latin.woff2');
      return route.fulfill({ path: font, contentType: 'font/woff2' });
    }
    const asset = resolve(app, 'public', `.${path}`);
    return /^\/(token-icons|chain-icons|fonts)\/[\w.-]+$/.test(path) && existsSync(asset) ? route.fulfill({ path: asset }) : route.abort();
  });
  await page.goto(`http://move.test/move${disconnected ? '?disconnected' : ''}`);
  // The Move shell uses 14px phone gutters, with a 10px override in globals.css below 360px.
  await page.addStyleTag({ content: `${bundle.css}
    .move-fixture-shell { padding-inline: var(--shell-inline-padding); }
    @media (max-width: 760px) { .move-fixture-shell { padding-inline: 14px; } }
    @media (max-width: 359px) { .move-fixture-shell { padding-inline: 10px; } }
    .move-fixture-shell { ${shellStyle} }` });
  await page.addScriptTag({ content: bundle.script });
  await expect(page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true })).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('650 11px MoveInter', 'Ethereum'))).toBe(true);
  expect(errors).toEqual([]);
}
async function chooseBridgeAsset(page: Page, asset: 'fxSAVE' | 'fxUSD') {
  const trigger = page.getByRole('button', { name: 'Bridge asset' });
  await trigger.click();
  const picker = page.getByRole('dialog', { name: 'Bridge asset' });
  await expect(picker.getByRole('option')).toHaveCount(2);
  await picker.getByRole('option', { name: new RegExp('^' + asset + ' ') }).click();
  await expect(picker).toBeHidden();
  await expect(trigger).toContainText(asset);
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}

async function expectTouchTarget(control: Locator) {
  const { width, height, renderedWidth, renderedHeight } = await control.evaluate(element => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return { width: parseFloat(style.width), height: parseFloat(style.height), renderedWidth: rect.width, renderedHeight: rect.height };
  });
  expect(width).toBeGreaterThanOrEqual(44);
  expect(height).toBeGreaterThanOrEqual(44);
  // A fractional translation of the card can report a 44px layout box as 43.999985px.
  expect(renderedWidth).toBeGreaterThanOrEqual(44 - 0.001);
  expect(renderedHeight).toBeGreaterThanOrEqual(44 - 0.001);
}

for (const width of [320, 393, 768, 1440]) test(`Move form keeps amount, quote precision and route changes coherent at ${width}px`, async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mount(page, width);
  const received = page.getByRole('region', { name: 'Receive assets' });
  await expect(received.getByText('—', { exact: true })).toHaveCount(0);
  await expect(received.getByText('0.00', { exact: true })).toBeVisible();
  await expect(received.getByRole('button')).toHaveCount(0);
  await expect(received).not.toContainText('$');
  const source = page.getByRole('region', { name: 'Send assets' });
  await expect(source.locator('label')).toHaveText(/Send\s*Ethereum/);
  await expect(received).toContainText(/Receive\s*Base/);
  await expect(page.getByRole('region', { name: 'Wallet balances by network' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Bridge quote' })).toHaveCount(0);
  const [sendBox, receiveBox] = await Promise.all([source.boundingBox(), received.boundingBox()]);
  const mobile = width <= 640;
  expect(sendBox!.height).toBeCloseTo(122, 0);
  await expect(source).toHaveCSS('padding-bottom', '12px');
  await expect(received).toHaveCSS('padding-bottom', '12px');
  expect(receiveBox!.height).toBeCloseTo(sendBox!.height, 1);
  await expect(source).toHaveCSS('border-radius', '16px');
  await expect(received).toHaveCSS('border-radius', '16px');
  const gap = receiveBox!.y - (sendBox!.y + sendBox!.height);
  expect(gap).toBeCloseTo(mobile ? 12 : 14, 0);
  const recipient = (await page.getByRole('region', { name: 'Transfer recipient' }).boundingBox())!;
  expect(recipient.height).toBeCloseTo(mobile ? 46 : 48, 0);
  const cta = (await page.locator('.reviewTrigger button').boundingBox())!;
  expect(cta.height).toBeCloseTo(52, 0);
  expect(cta.width).toBeCloseTo(sendBox!.width, 0);
  if (mobile) {
    expect(sendBox!.x).toBeCloseTo(width < 360 ? 10 : 14, 0);
    expect(recipient.y - receiveBox!.y - receiveBox!.height).toBeCloseTo(20, 0);
    expect(cta.y - recipient.y - recipient.height).toBeCloseTo(12, 0);
  }
  const reverse = page.getByRole('button', { name: /Reverse route/ });
  const reverseButton = await reverse.boundingBox();
  const reverseFace = reverse.locator('span');
  await expect(reverseFace).toHaveCSS('border-radius', '11px');
  const reverseFaceBox = (await reverseFace.boundingBox())!;
  expect(reverseFaceBox.y).toBeLessThan(sendBox!.y + sendBox!.height);
  expect(reverseFaceBox.y + reverseFaceBox.height).toBeGreaterThan(receiveBox!.y);
  const destinationLabel = await received.getByText('Base', { exact: true }).boundingBox();
  expect(destinationLabel!.y).toBeGreaterThanOrEqual(reverseButton!.y + reverseButton!.height);
  expect(Math.abs(sendBox!.x + sendBox!.width / 2 - width / 2)).toBeLessThanOrEqual(1);
  if (width >= 900) expect(sendBox!.width).toBeCloseTo(494, 0);
  if (width === 768) expect(sendBox!.width).toBe(440);
  await noOverflow(page);
  await page.screenshot({ path: info.outputPath('empty.png') });
  await page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true }).fill('100');
  const exactEstimate = received.locator('[data-receive-amount]');
  await expect(exactEstimate).toBeVisible();
  await expect(received.locator('details')).toHaveCount(0);
  const figure = exactEstimate;
  await expect(figure).toHaveText('100');
  await expect(figure).toHaveAccessibleName(/Estimated amount you receive: 99\.999876543210987655 fxUSD/);
  await expect(received).not.toContainText('est.');
  expect((await received.boundingBox())!.height).toBeCloseTo((await source.boundingBox())!.height, 1);
  await expect(page.locator('[data-flow-stage]')).not.toContainText('≈');
  expect(await figure.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(28);
  expect(await figure.evaluate(element => element.getBoundingClientRect().width <= element.parentElement!.getBoundingClientRect().width + 1)).toBe(true);
  expect(await figure.locator('span').evaluate(element => element.getBoundingClientRect().height < parseFloat(getComputedStyle(element).fontSize) * 1.5)).toBe(true);
  await expectTouchTarget(figure);
  const balance = await page.getByRole('region', { name: 'Send assets' }).getByRole('button', { name: /^Bal:/ }).boundingBox();
  expect(balance && reverseButton).toBeTruthy();
  expect(balance!.y + balance!.height <= reverseButton!.y || balance!.x >= reverseButton!.x + reverseButton!.width).toBe(true);
  await page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true }).press('Tab');
  await page.screenshot({ path: info.outputPath('quoted.png') });
  if (width === 320) {
    await page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true }).fill('123456789012345678901234567890');
    await expect(exactEstimate).toBeVisible();
    await expect(source.getByRole('alert')).toContainText('Amount exceeds');
    expect((await received.boundingBox())!.height).toBeCloseTo((await source.boundingBox())!.height, 1);
    await expect(received.locator('details')).toHaveCount(0);
    await expect(received).not.toContainText('123456789012345678901234567889.999876543210987655 fxUSD');
    expect(await figure.evaluate(element => element.getBoundingClientRect().width <= element.parentElement!.getBoundingClientRect().width + 1)).toBe(true);
    await noOverflow(page);
  }
  await page.getByRole('button', { name: /Reverse route to Ethereum/ }).click();
  await expect(page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true })).toHaveValue('');
  await expect(source.locator('label')).toHaveText(/Send\s*Base/);
  await expect(received).toContainText(/Receive\s*Ethereum/);
  await chooseBridgeAsset(page, 'fxSAVE');
  await expect(page.getByRole('textbox', { name: 'Amount in fxSAVE', exact: true })).toBeVisible();
  await expect(source.getByRole('button', { name: /^Bal:/ })).toContainText('0.0125 fxSAVE');
  await source.getByRole('button', { name: 'Use 100% of available balance' }).click();
  await expect(source.getByRole('textbox')).toHaveValue('0.0125');
  await noOverflow(page);
});

test('Move shows one keyboard focus indicator on the rounded amount card, including in forced colors', async ({ page }) => {
  await mount(page, 390);
  const send = page.getByRole('region', { name: 'Send assets' });
  const amount = send.getByRole('textbox');
  const max = send.getByRole('button', { name: 'Use 100% of available balance' });
  const asset = send.getByRole('button', { name: 'Bridge asset' });
  for (const forcedColors of ['none', 'active'] as const) {
    await page.emulateMedia({ forcedColors });
    await max.focus();
    await page.keyboard.press('Tab');
    await expect(amount).toBeFocused();
    await expect(amount).toHaveCSS('outline-style', 'none');
    await expect(amount).toHaveCSS('box-shadow', 'none');
    await expect(send).toHaveAttribute('data-focus-field');
    await expect(send).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Tab');
    await expect(asset).toBeFocused();
    await expect(asset).toHaveCSS('outline-style', 'solid');
    await expect(send).toHaveCSS('outline-style', 'none');
  }
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`Move keeps repeated keyboard reversals in sync with motion preference ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await mount(page, 393);
    // Hold each cue at its first frame so the next keystroke interrupts it deterministically.
    await page.addStyleTag({ content: '[class*="routePair"] * { animation-play-state: paused !important; }' });
    const pair = page.locator('[class*="routePair"]');
    const animatedTargets = () => pair.evaluate(node => node.getAnimations({ subtree: true }).map(animation => {
      const target = (animation.effect as KeyframeEffect).target!;
      return target.textContent?.trim() || target.tagName;
    }).sort());
    const send = page.getByRole('region', { name: 'Send assets' });
    const receive = page.getByRole('region', { name: 'Receive assets' });
    const reverse = page.getByRole('button', { name: /Reverse route to/ });
    const arrow = reverse.locator('svg');
    expect(await animatedTargets()).toEqual([]);
    await send.getByRole('textbox').fill('2');
    await reverse.focus();
    await page.keyboard.press('Enter');
    await expect(reverse).toHaveAccessibleName('Reverse route to Base');
    await expect(reverse).toBeFocused();
    await expect(send.locator('label')).toHaveText(/Send\s*Base/);
    await expect(receive).toContainText(/Receive\s*Ethereum/);
    await expect(send.getByRole('textbox')).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Enter an amount' })).toBeDisabled();
    const moving = reducedMotion === 'no-preference';
    if (!moving) {
      await expect(reverse).toHaveCSS('transition-property', 'none');
      await expect(reverse.locator('span')).toHaveCSS('transition-property', 'none');
      await expect(arrow).toHaveCSS('rotate', '180deg');
    }
    expect(await animatedTargets()).toEqual(moving ? ['Base', 'Ethereum', 'svg'] : []);
    const angle = await arrow.evaluate(svg => {
      const [turn] = svg.getAnimations();
      if (turn) turn.currentTime = Number(turn.effect!.getComputedTiming().duration) / 2;
      return getComputedStyle(svg).rotate;
    });
    if (moving) {
      expect(parseFloat(angle)).toBeGreaterThan(0);
      expect(parseFloat(angle)).toBeLessThan(180);
    }
    await page.keyboard.press('Space');
    await expect(reverse).toHaveAccessibleName('Reverse route to Ethereum');
    await expect(reverse).toBeFocused();
    await expect(send.locator('label')).toHaveText(/Send\s*Ethereum/);
    await expect(receive).toContainText(/Receive\s*Base/);
    await expect(arrow).toHaveCSS('rotate', moving ? angle : '0deg');
    expect(await animatedTargets()).toEqual(moving ? ['Base', 'Ethereum', 'svg'] : []);
    await chooseBridgeAsset(page, 'fxSAVE');
    expect(await animatedTargets()).toEqual([]);
  });
}

for (const [width, height] of [[320, 640], [393, 844], [1440, 960]]) {
  test(`Move centers the input ticket and restores its position after clearing at ${width}px`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mount(page, width, { height, shellStyle: 'height:100dvh; overflow-y:auto; padding-block:0' });
    const shell = page.locator('.move-fixture-shell');
    const heading = page.getByRole('heading', { name: 'Bridge', exact: true });
    const surface = page.getByRole('region', { name: 'Send assets' });
    const ticket = page.locator('[data-flow-stage="input"]');
    const [scrollport, card, ticketBox] = await Promise.all([shell.boundingBox(), surface.boundingBox(), ticket.boundingBox()]);
    const center = scrollport!.y + scrollport!.height / 2;
    expect(ticketBox!.y + ticketBox!.height / 2).toBeCloseTo(center, 0);
    expect(ticketBox!.y + ticketBox!.height).toBeLessThan(scrollport!.y + scrollport!.height);
    const amount = surface.getByRole('textbox');
    const emptyInput = await amount.boundingBox();
    await amount.fill('10');
    await expect(page.locator('[data-receive-amount]')).toBeVisible();
    const quotedBox = (await ticket.boundingBox())!;
    expect(quotedBox.y + quotedBox.height / 2).toBeCloseTo(center, 0);
    await amount.fill('');
    expect((await amount.boundingBox())!.y).toBeCloseTo(emptyInput!.y, 0);
    expect(card!.x + card!.width / 2).toBeCloseTo(width / 2, 0);
    const prefix = (await surface.getByText('Send', { exact: true }).boundingBox())!;
    const network = (await surface.getByText('Ethereum', { exact: true }).boundingBox())!;
    const shortcut = (await surface.getByRole('button', { name: '25%' }).boundingBox())!;
    const centerY = (rect: { y: number; height: number }) => rect.y + rect.height / 2;
    expect(prefix.x + prefix.width).toBeLessThanOrEqual(network.x);
    expect(network.x + network.width).toBeLessThanOrEqual(shortcut.x);
    expect(Math.abs(centerY(prefix) - centerY(network))).toBeLessThanOrEqual(1);
    expect(Math.abs(centerY(network) - centerY(shortcut))).toBeLessThanOrEqual(1);

    const recipient = page.getByRole('region', { name: 'Transfer recipient' });
    const trigger = recipient.getByRole('button', { name: 'Set recipient' });
    const [label, identity, edit] = await Promise.all([
      recipient.getByText('Recipient', { exact: true }).boundingBox(),
      recipient.getByText('0xaaaa…aaaa', { exact: true }).boundingBox(),
      trigger.boundingBox(),
    ]);
    expect(Math.abs(centerY(label!) - centerY(identity!))).toBeLessThanOrEqual(1);
    expect(Math.abs(centerY(label!) - centerY(edit!))).toBeLessThanOrEqual(1);
    expect(identity!.x + identity!.width).toBeLessThanOrEqual(edit!.x);
    await expect(heading).toBeVisible();
    await page.screenshot({ path: info.outputPath('input.png'), animations: 'disabled' });
    await trigger.click();
    const address = recipient.getByRole('textbox', { name: 'Destination wallet' });
    await expect(trigger).toBeHidden();
    await expect(address).toBeFocused();
    await expect(address).toHaveAccessibleDescription('Base');
    await page.screenshot({ path: info.outputPath('editor.png'), animations: 'disabled' });
  });
}

test('Move tablet workspace does not add scroll beyond its available content viewport', async ({ page }, info) => {
  await mount(page, 768, { height: 1024, shellStyle: 'box-sizing:border-box;height:872px;min-height:0;overflow-y:auto;padding:0' });
  const metrics = await page.locator('.move-fixture-shell').evaluate(shell => {
    const workspace = shell.querySelector('[class*="moveWorkspace"]')!;
    return { clientHeight: shell.clientHeight, scrollHeight: shell.scrollHeight, workspaceHeight: workspace.getBoundingClientRect().height };
  });
  expect(metrics.clientHeight).toBe(872);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.workspaceHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
  await page.screenshot({ path: info.outputPath('tablet-scrollport.png'), fullPage: true, animations: 'disabled' });
});

test('Move keeps failed quotes and invalid recipients clear with enlarged text', async ({ page }, info) => {
  await mount(page, 320);
  await page.evaluate(() => { (globalThis as any).__moveForm.failQuote = true; document.documentElement.style.fontSize = '32px'; });
  await page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true }).fill('100');
  await expect(page.getByRole('status', { name: 'Receive amount unavailable', exact: true })).toHaveText('');
  const receive = page.getByRole('region', { name: 'Receive assets' });
  const notice = page.locator('[data-move-feedback]');
  await expect(notice).toHaveCount(0);
  await expect(receive).not.toContainText('quote unavailable', { ignoreCase: true });
  const card = page.locator('[data-flow-stage]');
  // Measure the form's layout independently of the entrance transform.
  const formLayout = () => card.evaluate((el: HTMLElement) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]);
  const before = await formLayout();
  const reviewError = 'Nothing was sent. The bridge fee check failed.';
  const setReviewError = (message: string | null) => page.evaluate(message => {
    const fixture = (globalThis as any).__moveForm;
    fixture.reviewError = message;
    fixture.setQuote((quote: object) => ({ ...quote }));
  }, message);
  await setReviewError(reviewError);
  await expect(notice).toHaveCSS('position', 'fixed');
  await expect(notice.getByRole('status')).toHaveText(reviewError);
  await expect(page.getByText('Bridge quote unavailable.', { exact: false })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Amount in fxUSD' })).toBeFocused();
  await notice.getByRole('button', { name: 'Dismiss bridge notice' }).click();
  await expect(notice).toHaveCount(0);
  expect(await formLayout()).toEqual(before);
  await setReviewError(null);
  await expect(page.getByRole('button', { name: 'Review bridge', exact: true })).toBeEnabled();
  const quote = page.getByRole('region', { name: 'Bridge quote' });
  await expect(quote.getByRole('status', { name: /^(Minimum received|Bridge fee) unavailable$/ })).toHaveCount(2);
  await expect(page.getByRole('button', { name: /Refresh/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Set recipient', exact: true }).click();
  await page.getByRole('textbox', { name: 'Destination wallet', exact: true }).fill('invalid');
  await expect(page.getByRole('alert')).toContainText('Enter a valid, non-zero destination address.');
  await expect(page.getByRole('button', { name: 'Enter a valid address', exact: true })).toBeDisabled();
  await noOverflow(page);
  await page.screenshot({ path: info.outputPath('failed-quote-recipient-zoom.png'), fullPage: true });
  const address = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  await page.getByRole('textbox', { name: 'Destination wallet' }).fill(address);
  await page.getByRole('button', { name: 'Save address' }).click();
  const edit = page.getByRole('button', { name: 'Set recipient', exact: true });
  await expect(edit).toHaveAccessibleDescription(address);
  await expect(quote.getByRole('status', { name: /^(Minimum received|Bridge fee) unavailable$/ })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Review bridge', exact: true })).toBeEnabled();
  await page.evaluate(() => { (globalThis as any).__moveForm.failQuote = false; });
  await edit.click();
  await page.getByRole('button', { name: 'Use your wallet' }).click();
  await expect(quote.locator('dd').first()).toContainText('99.99 fxUSD');
  await expect(receive).not.toContainText('Quote unavailable');
  await expect(page.getByRole('textbox', { name: 'Amount in fxUSD' })).toHaveValue('100');
});

test('Move quote rows stay compact and wrap at 320px with 200% text', async ({ page }) => {
  for (const width of [390, 320]) {
    await mount(page, width);
    await page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true }).fill('100');
    const quote = page.getByRole('region', { name: 'Bridge quote', exact: true });
    await expect(quote).toContainText('Minimum received');
    await expect(quote).toContainText('Bridge fee');
    await expect(quote.locator('dd').first()).toContainText('99.99 fxUSD');
    await page.evaluate(() => document.fonts.ready);
    const rows = quote.locator('dl > div');
    for (const enlarged of [false, true]) {
      if (enlarged) await enlargeFormText(page);
      for (const row of await rows.all()) {
        await row.scrollIntoViewIfNeeded();
        const geometry = await row.evaluate(element => {
          const label = element.querySelector('dt')!.getBoundingClientRect();
          const value = element.querySelector('dd')!.getBoundingClientRect();
          const targets = [...element.closest('dl')!.querySelectorAll('button')];
          const controls = [...element.querySelectorAll('button')].map(button => {
            const box = button.getBoundingClientRect();
            const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
            const overlap = targets.some(other => {
              if (other === button) return false;
              const b = other.getBoundingClientRect();
              return box.left < b.right && b.left < box.right && box.top < b.bottom && b.top < box.bottom;
            });
            return { width: box.width, height: box.height, centerHit: button.contains(hit), overlap };
          });
          return { height: element.getBoundingClientRect().height, separated: label.right <= value.left + 1 || label.bottom <= value.top + 1, controls };
        });
        if (width === 390 && !enlarged) expect(geometry.height).toBeCloseTo(28, 0);
        expect(geometry.separated).toBe(true);
        for (const control of geometry.controls) {
          expect(control.width).toBeGreaterThanOrEqual(24 - 0.001);
          expect(control.height).toBeGreaterThanOrEqual(24 - 0.001);
          expect(control.centerHit).toBe(true);
          expect(control.overlap).toBe(false);
        }
      }
    }
    await noOverflow(page);
  }
});

test('a valid positive Move amount places both quote facts between Recipient and Bridge', async ({ page }, info) => {
  await mount(page, 393, { height: 844, shellStyle: 'height:100dvh;overflow-y:auto;padding-block:0' });
  const source = page.getByRole('region', { name: 'Send assets' });
  const receive = page.getByRole('region', { name: 'Receive assets' });
  const recipient = page.getByRole('region', { name: 'Transfer recipient' });
  await expect(source.getByText('Send', { exact: true })).toBeVisible();
  await expect(source.getByText('Ethereum', { exact: true })).toBeVisible();
  await expect(source.getByRole('button', { name: 'Bal: 1,000 fxUSD', exact: true })).toBeVisible();
  await expect(receive.getByText('Receive', { exact: true })).toBeVisible();
  await expect(receive.getByText('Base', { exact: true })).toBeVisible();
  await expect(recipient.getByText(/Recipient\s*·\s*0xaaaa…aaaa/)).toBeVisible();
  await expect(recipient.getByRole('button', { name: 'Set recipient', exact: true })).toBeVisible();
  const quote = page.getByRole('region', { name: 'Bridge quote', exact: true });
  const amount = source.getByRole('textbox');
  for (const invalid of ['0', '0.0000000000000000001', '']) {
    await amount.fill(invalid);
    await expect(quote).toHaveCount(0);
  }
  await amount.fill('100');
  const cta = page.getByRole('button', { name: 'Review bridge', exact: true });
  await expect(cta).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Quote details', exact: true })).toHaveCount(0);
  await expect(quote.locator('dt')).toHaveText(['Minimum received', 'Bridge fee']);
  expect(await quote.evaluate(node => node.previousElementSibling?.getAttribute('aria-label'))).toBe('Transfer recipient');
  const [recipientBox, quoteBox, ctaBox] = await Promise.all([recipient.boundingBox(), quote.boundingBox(), cta.boundingBox()]);
  expect(quoteBox!.y).toBeGreaterThanOrEqual(recipientBox!.y + recipientBox!.height);
  expect(ctaBox!.y - quoteBox!.y - quoteBox!.height).toBeCloseTo(12, 0);
  await expect(receive.getByRole('button', { name: /Refresh/ })).toHaveCount(0);
  await page.mouse.click(0, 0);
  await page.screenshot({ path: info.outputPath('populated-move.png') });
  await amount.fill('');
  await expect(quote).toHaveCount(0);
});

for (const width of [320, 393, 1280]) test(`Bridge quote failure and recovery keep the editor anchored at ${width}px`, async ({ page }, info) => {
  // Compare quote states at the card's resting position.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mount(page, width, { disconnected: true });
  await page.evaluate(() => {
    const fixture = (globalThis as any).__moveForm;
    fixture.attempts = 0;
    fixture.canonicalFetch = (amount: bigint) => new Promise((resolve, reject) => {
      fixture.attempts++;
      fixture.rejectCanonicalQuote = () => reject(new Error('Background read failed'));
      fixture.resolveCanonicalQuote = () => resolve({ readAt: Date.now(), nativeFee: 10n ** 15n, minimumReceived: amount - 10n ** 16n, estimatedReceived: amount - 123456789012345n });
    });
  });
  await page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true }).fill('100');
  await expect.poll(() => page.evaluate(() => typeof (globalThis as any).__moveForm.resolveCanonicalQuote)).toBe('function');
  const receive = page.getByRole('region', { name: 'Receive assets', exact: true });
  const quote = page.getByRole('region', { name: 'Bridge quote', exact: true });
  const cta = page.getByRole('button', { name: 'Connect wallet', exact: true });
  await expect(receive.getByRole('button', { name: /Refresh/ })).toHaveCount(0);
  await expect(receive.getByRole('status', { name: 'Loading receive amount' })).toHaveCount(1);
  await expect(quote.getByRole('status', { name: 'Loading minimum received' })).toBeVisible();
  await expect(quote.getByRole('status', { name: 'Loading bridge fee' })).toBeVisible();
  const input = page.getByRole('textbox', { name: 'Amount in fxUSD' });
  const record = trackFormLandmarks(page, info, { input, receive, recipient: page.getByRole('region', { name: 'Transfer recipient' }), quote, cta });
  await page.evaluate(() => document.fonts.ready);
  await record('loading');
  await expect(cta).toBeVisible();
  await page.evaluate(() => (globalThis as any).__moveForm.rejectCanonicalQuote());
  await expect(quote.getByRole('status', { name: 'Bridge fee unavailable' })).toBeVisible();
  await expect(page.locator('[data-move-feedback]')).toHaveCount(0);
  await record('failed');
  await expect.poll(() => page.evaluate(() => (globalThis as any).__moveForm.attempts), { timeout: 12_000 }).toBe(2);
  await page.evaluate(() => (globalThis as any).__moveForm.resolveCanonicalQuote());
  await expect(receive.locator('[data-receive-amount]')).toBeVisible();
  await expect(quote.locator('dt').filter({ hasText: /^Minimum received$/ }).locator('xpath=following-sibling::dd')).toContainText('99.99 fxUSD');
  await expect(quote.locator('dt').filter({ hasText: /^Bridge fee$/ }).locator('xpath=following-sibling::dd')).toContainText('0.001 ETH');
  await record('recovered');
  await expect(input).toHaveValue('100');
  await expect(cta).toBeEnabled();
});

for (const width of [320, 393]) test(`Funded Move preserves the quote and action layout through failure and recovery at ${width}px`, async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mount(page, width);
  await page.clock.install();
  const send = page.getByRole('region', { name: 'Send assets' });
  const input = send.getByRole('textbox', { name: 'Amount in fxUSD' });
  const quote = page.getByRole('region', { name: 'Bridge quote', exact: true });
  const receive = page.getByRole('region', { name: 'Receive assets' });
  const recipient = page.getByRole('region', { name: 'Transfer recipient' });
  const submit = page.locator('.reviewTrigger button');
  const record = trackFormLandmarks(page, info, { send, input, receive, recipient, quote, submit });
  await input.fill('100');
  await expect(send).toContainText('1,000');
  await expect(quote.locator('dd').first()).toContainText('99.99 fxUSD');
  await expect(submit).toBeEnabled();
  await record('ready');

  // Expire a real displayed quote. Only the read service and time are controlled.
  await page.evaluate(() => { (globalThis as any).__moveForm.failQuote = true; });
  await page.clock.fastForward(30_001);
  await expect(quote.getByRole('status', { name: 'Bridge fee unavailable' })).toBeVisible();
  await expect(receive.getByRole('status', { name: 'Receive amount unavailable' })).toBeVisible();
  await expect(submit).toHaveText('Review bridge');
  await expect(submit).toBeEnabled();
  await record('failed');

  await page.evaluate(() => { (globalThis as any).__moveForm.failQuote = false; });
  await page.clock.fastForward(3_001);
  await expect(quote.locator('dd').first()).toContainText('99.99 fxUSD');
  await expect(receive.locator('[data-receive-amount]')).toBeVisible();
  await expect(input).toHaveValue('100');
  await expect(submit).toBeEnabled();
  await noOverflow(page);
  await record('recovered');
});

for (const [width, disconnected] of [[320, false], [320, true], [393, false], [1280, false]] as const) {
  test(`Long Move quote at ${width}px stays anchored with a ${disconnected ? 'disconnected' : 'funded'} wallet`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mount(page, width, { disconnected });
    await page.clock.install();
    await page.evaluate(() => {
      const fixture = (globalThis as any).__moveForm;
      fixture.usdBalance = '2000000';
      fixture.attempts = 0;
      fixture.canonicalFetch = fixture.fundedFetch = (amount: bigint) => new Promise((resolve, reject) => {
        fixture.attempts++;
        fixture.finish = (age: number) => resolve({
          readAt: Date.now() - age, nativeFee: 498765430000000000n, minimumReceived: amount - 10n ** 16n,
          estimatedReceived: amount, nativeBalance: 10n ** 18n, sourceGas: 2n * 10n ** 15n,
        });
        fixture.fail = () => reject(new Error('Quote unavailable'));
      });
    });
    const input = page.getByRole('textbox', { name: 'Amount in fxUSD' });
    const quote = page.getByRole('region', { name: 'Bridge quote', exact: true });
    const minimum = quote.locator('dl > div').first();
    const fee = quote.locator('dl > div').last();
    const submit = page.locator('.reviewTrigger button');
    const record = trackFormLandmarks(page, info, { input, minimum, fee, quote, submit });
    const readCount = () => page.evaluate(() => (globalThis as any).__moveForm.attempts);
    await input.fill('1234567.90123456');
    await expect.poll(readCount).toBe(1);
    await expect(quote.getByRole('status', { name: 'Loading minimum received' })).toBeVisible();
    if (!disconnected) await expect(page.getByRole('region', { name: 'Send assets' })).toContainText('2,000,000');
    await record('loading');
    // The first response spent 20s of its 30s TTL in transit.
    await page.evaluate(() => (globalThis as any).__moveForm.finish(20_000));
    await expect(minimum).toContainText('1,234,567.89 fxUSD');
    await expect(minimum).toContainText('$1,234,567.89');
    await expect(fee).toContainText('0.4988 ETH');
    await expect(fee.locator('[title="0.49876543 ETH"]')).toBeVisible();
    await expect(minimum.locator('[title="1234567.89123456 fxUSD"]')).toBeVisible();
    await expect(fee).toContainText('$1,246.91');
    expect((await minimum.boundingBox())!.height).toBeCloseTo(28, 0);
    expect((await fee.boundingBox())!.height).toBeCloseTo(28, 0);
    if (!disconnected) {
      const balance = page.getByRole('button', { name: /^Bal:/ });
      expect((await balance.boundingBox())!.height).toBeCloseTo(44, 0);
    }
    await record('ready');
    await page.clock.fastForward(10_001);
    await expect(quote.getByText(/Bridge quote expired/)).toBeAttached();
    await record('stale');
    await page.clock.fastForward(3_001);
    await expect.poll(readCount).toBe(2);
    await page.evaluate(() => (globalThis as any).__moveForm.fail());
    await expect(quote.getByText(/Bridge quote expired/)).toHaveCount(0);
    await expect(quote.getByRole('status', { name: 'Bridge fee unavailable' })).toBeVisible();
    await record('failed');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(readCount).toBe(3);
    await page.evaluate(() => (globalThis as any).__moveForm.finish(0));
    await expect(minimum).toContainText('1,234,567.89 fxUSD');
    await expect(minimum).toContainText('$1,234,567.89');
    await expect(submit).toBeEnabled();
    await noOverflow(page);
    await record('recovered');
    const units = minimum.locator('button[data-unit-swap]');
    const settled = await quote.boundingBox();
    await units.click();
    await expect(units).toContainText('1,234,567.89 fxUSD');
    expect((await quote.boundingBox())!.height).toBeCloseTo(settled!.height, 0);
    if (width === 320 && !disconnected) {
      await enlargeFormText(page);
      await noOverflow(page);
      const columns = await Promise.all([minimum.locator('dt').boundingBox(), minimum.locator('dd').boundingBox()]);
      const [label, value] = columns;
      expect(label!.x + label!.width <= value!.x + 1 || label!.y + label!.height <= value!.y + 1).toBe(true);
    }
  });
}

test('Move keeps Connect wallet available throughout a disconnected recipient edit', async ({ page }) => {
  await mount(page, 390, { disconnected: true });
  await page.getByRole('textbox', { name: 'Amount in fxUSD' }).fill('1');
  await page.getByRole('button', { name: 'Set recipient' }).click();
  const address = page.getByRole('textbox', { name: 'Destination wallet' });
  const connect = page.getByRole('button', { name: 'Connect wallet', exact: true });
  await expect(connect).toBeEnabled();
  await address.fill('0x123');
  await expect(connect).toBeEnabled();
  await address.fill('0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  await expect(connect).toBeEnabled();
});

test('Move commits a valid recipient, cancels edits and restores the connected wallet', async ({ page }, info) => {
  await mount(page, 390);
  const recipient = page.getByRole('region', { name: 'Transfer recipient' });
  const external = '0x0123456789abcdef0123456789abcdef01234567';
  const field = recipient.getByRole('textbox', { name: 'Destination wallet' });
  const save = recipient.getByRole('button', { name: 'Save address' });
  const edit = recipient.getByRole('button', { name: 'Set recipient' });
  await page.evaluate(() => { (globalThis as any).__moveForm.verifiedWalletName = 'sender.eth'; });
  await page.getByRole('textbox', { name: 'Amount in fxUSD' }).fill('1');
  await expect(recipient.getByText('sender.eth', { exact: true })).toBeVisible();
  await recipient.getByRole('button', { name: 'Set recipient' }).click();
  await expect(field).toBeFocused();
  await expect(save).toBeDisabled();
  await field.fill(external);
  await expect(page.getByRole('button', { name: 'Save recipient to review', exact: true })).toBeDisabled();
  await field.press('Enter');
  await expect(edit).toBeFocused();
  await expect(recipient.getByText('0x0123…4567', { exact: true })).toBeVisible();
  await expect(recipient.getByText('sender.eth', { exact: true })).toHaveCount(0);
  await expect(recipient.getByTitle(external)).toBeVisible();
  await expect(edit).toHaveAccessibleDescription(external);
  await expect(page.getByRole('button', { name: 'Review bridge', exact: true })).toBeEnabled();
  await expect(page.locator('[data-receive-amount]')).toBeVisible();
  await page.screenshot({ path: info.outputPath('saved-recipient.png') });
  await edit.click();
  await expect(field).toBeFocused();
  await expect(page.getByRole('button', { name: 'Save recipient to review', exact: true })).toBeDisabled();
  expect(await field.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd, el.scrollLeft]))
    .toEqual([0, external.length, 0]);
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await field.press('0');
  await field.press('x');
  await expect(field).toHaveValue('0x');
  await field.fill('0x0000000000000000000000000000000000000000');
  await expect(field).toHaveAccessibleDescription('Enter a valid, non-zero destination address. Base');
  await field.press('Enter');
  await expect(save).toBeDisabled();
  await field.press('Escape');
  await expect(edit).toBeFocused();
  await expect(edit).toHaveAccessibleDescription(external);
  await expect(page.getByRole('button', { name: 'Review bridge', exact: true })).toBeEnabled();
  await edit.click();
  await expect(field).toHaveValue(external);
  await page.screenshot({ path: info.outputPath('edit-recipient.png') });
  const self = recipient.getByRole('button', { name: 'Use your wallet' });
  await expectTouchTarget(self);
  await self.click();
  await expect(recipient.getByRole('button', { name: 'Set recipient' })).toBeFocused();
  await expect(recipient).toContainText('Your wallet');
  await expect(recipient.getByText('sender.eth', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Receive assets' })).toContainText('Receive');
});

test('Move current asset is a no-op and real asset changes retain recipient while resetting input units', async ({ page }) => {
  await mount(page, 390);
  const recipient = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  await page.getByRole('textbox', {name: 'Amount in fxUSD', exact: true}).fill('100');
  await page.getByRole('button', {name: 'Set recipient', exact: true}).click();
  await page.getByRole('textbox', {name: 'Destination wallet', exact: true}).fill(recipient);
  await chooseBridgeAsset(page, 'fxUSD');
  await expect(page.getByRole('textbox', {name: 'Amount in fxUSD', exact: true})).toHaveValue('100');
  await expect(page.getByRole('textbox', {name: 'Destination wallet', exact: true})).toHaveValue(recipient);
  await expect(page.getByRole('region', {name: 'Receive assets'})).toContainText('Recipient quote');
  await page.getByRole('button', {name: 'Save address', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Transfer recipient'}).getByTitle(recipient)).toBeVisible();
  await page.getByRole('button', {name: 'Set recipient', exact: true}).click();
  await expect(page.getByRole('button', { name: 'Bridge asset' })).toContainText('fxUSD');
  await chooseBridgeAsset(page, 'fxSAVE');
  await expect(page.getByRole('textbox', {name: 'Amount in fxSAVE', exact: true})).toHaveValue('');
  await expect(page.getByRole('textbox', {name: 'Destination wallet', exact: true})).toHaveValue(recipient);
  await expect(page.getByRole('region', {name: 'Receive assets'}).getByText('0.00', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: /Reverse route to Ethereum/}).click();
  await expect(page.getByRole('textbox', {name: 'Destination wallet', exact: true})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Set recipient', exact: true})).toBeVisible();
});

for (const width of [320, 390]) test(`Move shared shortcuts use selected token balances at ${width}px`, async ({ page }, info) => {
  await mount(page, width);
  const shortcuts = page.getByRole('group', { name: 'Amount shortcuts', exact: true });
  const input = page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true });
  for (const [preset, amount] of [['25%', '250'], ['50%', '500'], ['75%', '750']]) {
    await shortcuts.getByRole('button', { name: preset, exact: true }).click();
    await expect(input).toHaveValue(amount);
  }
  // Both bridge assets are ERC-20s: ETH for network fees must not be deducted
  // from their token balances by the shared Max control.
  await shortcuts.getByRole('button', { name: 'Use 100% of available balance', exact: true }).click();
  await expect(input).toHaveValue('1000');
  await chooseBridgeAsset(page, 'fxSAVE');
  const shares = page.getByRole('textbox', { name: 'Amount in fxSAVE', exact: true });
  await shortcuts.getByRole('button', { name: '25%', exact: true }).click();
  await expect(shares).toHaveValue('50');
  await shortcuts.getByRole('button', { name: 'Use 100% of available balance', exact: true }).click();
  await expect(shares).toHaveValue('200');
  // The selected shortcut must remain distinguishable on the raised flow surface,
  // including after the pointer leaves it; keyboard focus remains visible too.
  const max = shortcuts.getByRole('button', { name: 'Use 100% of available balance', exact: true });
  await page.mouse.move(0, 0);
  await expect(max).toHaveAttribute('aria-pressed', 'true');
  const selected = max.locator('span');
  const colors = await shortcuts.evaluate(group => {
    const sample = document.createElement('span');
    sample.style.cssText = 'background-color: var(--text); color: var(--on-selection)';
    group.append(sample);
    const { backgroundColor, color } = getComputedStyle(sample);
    sample.remove();
    return { backgroundColor, color };
  });
  await expect(selected).toHaveCSS('background-color', colors.backgroundColor);
  await expect(selected).toHaveCSS('color', colors.color);
  for (const pill of await shortcuts.locator('button[aria-pressed="false"] > span').all()) {
    await expect(pill).not.toHaveCSS('background-color', colors.backgroundColor);
  }
  await shortcuts.getByRole('button', { name: '75%', exact: true }).press('Tab');
  await expect(max).toBeFocused();
  await expect(selected).toHaveCSS('outline-style', 'solid');
  await expect(selected).toHaveCSS('outline-width', '2px');
  const quote = page.getByRole('region', { name: 'Bridge quote', exact: true });
  await expect(quote).toContainText('199.99 fxSAVE');
  for (const row of await quote.locator('dd').all()) {
    const boxes = await row.evaluate(node => [...node.children].map(child => child.getBoundingClientRect()));
    expect(boxes[0].bottom).toBeGreaterThan(boxes[1].top);
    expect(boxes[1].bottom).toBeGreaterThan(boxes[0].top);
  }
  await page.screenshot({ path: info.outputPath('selected-max.png') });
  await noOverflow(page);
  const fieldGeometry = await page.locator('[data-amount-field]').evaluate(field => ({
    width: field.clientWidth,
    scrollWidth: field.scrollWidth,
    surface: field.closest('section')!.getBoundingClientRect(),
    shortcuts: [...field.querySelectorAll<HTMLElement>('[role="group"] button')].map(button => {
      const rect = button.getBoundingClientRect();
      return { width: rect.width, height: rect.height, left: rect.left, right: rect.right };
    }),
  }));
  expect(fieldGeometry.scrollWidth, 'Move amount field must not create internal horizontal overflow').toBeLessThanOrEqual(fieldGeometry.width + 1);
  expect(fieldGeometry.shortcuts).toHaveLength(4);
  for (const target of fieldGeometry.shortcuts) {
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.left).toBeGreaterThanOrEqual(fieldGeometry.surface.left - 1);
    expect(target.right).toBeLessThanOrEqual(fieldGeometry.surface.right + 1);
  }
});

test('Move shows four disabled shortcuts and hides cached balances when disconnected', async ({ page }) => {
  await mount(page, 390, { disconnected: true });
  const shortcuts = page.getByRole('group', { name: 'Amount shortcuts', exact: true });
  await expect(shortcuts.getByRole('button', { disabled: true })).toHaveText(['25%', '50%', '75%', 'Max']);
  const send = page.getByRole('region', { name: 'Send assets' });
  await expect(send).not.toContainText(/Bal:|Loading balance|Balance unavailable/);
  await expect(page.getByRole('textbox', { name: 'Amount in fxUSD', exact: true })).toHaveValue('');
  await noOverflow(page);
});

test('Move reports connected balance reads until a funded balance is available', async ({ page }) => {
  await mount(page, 320);
  const send = page.getByRole('region', { name: 'Send assets' });
  const input = send.getByRole('textbox', { name: 'Amount in fxUSD' });
  const max = send.getByRole('button', { name: 'Use 100% of available balance' });
  const shortcuts = send.getByRole('group', { name: 'Amount shortcuts' });
  for (const [status, label, amount] of [['loading', 'Loading balance', '1'], ['unavailable', 'Balance unavailable', '2']]) {
    await page.evaluate(status => { (globalThis as any).__moveForm.balanceStatus = status; }, status);
    await input.fill(amount);
    await expect(send.getByRole('status', { name: label })).toHaveText('');
    await expect(shortcuts.getByRole('button', { disabled: true })).toHaveText(['25%', '50%', '75%', 'Max']);
    await expect(send.getByRole('button', { name: /^Bal:/ })).toHaveCount(0);
    await noOverflow(page);
  }
  await page.evaluate(() => { delete (globalThis as any).__moveForm.balanceStatus; });
  await input.fill('3');
  await expect(send.getByRole('status')).toHaveCount(0);
  await max.click();
  await expect(input).toHaveValue('1000');
});

test('Move enables only shortcuts worth at least one base unit, even in USD entry', async ({ page }) => {
  await mount(page, 320);
  const send = page.getByRole('region', { name: 'Send assets' });
  await chooseBridgeAsset(page, 'fxSAVE');
  const shortcuts = send.getByRole('group', { name: 'Amount shortcuts' });
  for (const [balance, disabled] of [
    ['0', ['25%', '50%', '75%', 'Max']],
    ['0.000000000000000001', ['25%', '50%', '75%']],
    ['0.000000000000000002', ['25%']],
  ] as const) {
    await page.evaluate(balance => {
      const fixture = (globalThis as any).__moveForm;
      fixture.shareBalance = balance;
      fixture.setQuote({ prices: { fxSAVE: 1 }, status: 'ready', updatedAt: Date.now() });
    }, balance);
    await expect(shortcuts.getByRole('button')).toHaveText(['25%', '50%', '75%', 'Max']);
    await expect(shortcuts.getByRole('button', { disabled: true })).toHaveText([...disabled]);
  }
  await shortcuts.getByRole('button', { name: '50%' }).click();
  await expect(send.getByRole('textbox')).toHaveValue('0.000000000000000001');
  await send.getByRole('button', { name: 'Enter amount in US dollars' }).click();
  await shortcuts.getByRole('button', { name: 'Use 100% of available balance' }).click();
  await expect(send.getByRole('textbox', { name: 'Amount in US dollars' })).toHaveValue('0');
  await expect.poll(() => page.evaluate(() => (globalThis as any).__moveForm.quotes?.at(-1)?.amount)).toBe('2');
  await send.getByRole('button', { name: 'Enter amount in fxSAVE' }).click();
  await expect(send.getByRole('textbox')).toHaveValue('0.000000000000000002');
});

for (const width of [320, 390]) test(`Move mobile controls expose the approved visible geometry and receive pointer input at ${width}px`, async ({ page }) => {
  await mount(page, width);
  const controls = [
    page.locator('button[class*="routeSwap"]'),
    page.getByRole('button', { name: 'Bridge asset' }),
    page.getByRole('button', { name: 'Enter amount in US dollars', exact: true }),
    page.getByRole('button', { name: /^Bal:/ }),
    page.getByRole('button', { name: 'Set recipient', exact: true }),
  ];
  for (const control of controls) {
    await expectTouchTarget(control);
    const receivesPointer = await control.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return hit === element || Boolean(hit && element.contains(hit));
    });
    expect(receivesPointer).toBe(true);
  }

  await page.getByRole('button', { name: 'Set recipient', exact: true }).click();
  const recipient = page.getByRole('region', { name: 'Transfer recipient' });
  const field = recipient.getByRole('textbox');
  const save = recipient.getByRole('button', { name: 'Save address' });
  const cancel = recipient.getByRole('button', { name: 'Cancel' });
  await expect(page.getByText('Enter a recipient to preview')).toHaveCount(0);
  await expect(save).toBeDisabled();
  const saved = '0x0123456789abcdef0123456789abcdef01234567';
  await field.fill(saved);
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const button of [save, cancel]) {
    await expectTouchTarget(button);
    expect((await button.locator('span').boundingBox())!.height).toBeLessThan((await button.boundingBox())!.height);
  }
  await save.click();
  const edit = recipient.getByRole('button', { name: 'Set recipient' });
  await edit.click();
  await field.fill('0xbad');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeDisabled();
  await cancel.click();
  await expect(edit).toBeFocused();
  await expect(edit).toHaveAccessibleDescription(saved);
  await edit.click();
  await expect(field).toHaveValue(saved);
});

test('fxSAVE dollar entry, the receive button and source balance use the selected units', async ({ page }) => {
  await mount(page, 390);
  const send = page.getByRole('region', { name: 'Send assets' });
  const receive = page.getByRole('region', { name: 'Receive assets' });
  await chooseBridgeAsset(page, 'fxSAVE');
  await send.getByRole('textbox', { name: 'Amount in fxSAVE' }).fill('1');
  await receive.getByRole('button', { name: /Show US dollar value/ }).click();
  const dollars = send.getByRole('textbox', { name: 'Amount in US dollars' });
  await expect(dollars).toHaveAttribute('inputmode', 'decimal');
  await dollars.fill('0.00');
  await expect(receive.getByText('0.00', { exact: true })).toBeVisible();
  await expect(receive.getByText('fxSAVE', { exact: true })).toBeVisible();
  await expect(receive.getByRole('button')).toHaveCount(0);
  await expect(receive).not.toContainText('$');
  await dollars.fill('52');
  await expect.poll(() => page.evaluate(() => (globalThis as any).__moveForm.quotes?.at(-1))).toEqual({
    amount: '50000000000000000000', token: 'fxSAVE', sourceChainId: 1,
  });
  const output = receive.locator('[data-receive-amount]');
  await expect(output).toHaveAccessibleName(/Show token amount/);
  await expect(output).toHaveAttribute('aria-pressed', 'true');
  await expect(output).toContainText('$52.00');
  await expect(receive.getByText('USD', { exact: true })).toBeVisible();
  await output.press('Enter');
  await expect(output).toBeFocused();
  await expect(output).toHaveAccessibleName(/Show US dollar value/);
  await expect(send.getByRole('textbox')).toHaveValue('50');
  const count = await page.evaluate(() => (globalThis as any).__moveForm.quotes.length);
  await send.getByRole('button', { name: 'Enter amount in US dollars' }).click();
  await expect(dollars).toBeFocused();
  await expect(dollars).toHaveValue('52');
  expect(await page.evaluate(() => (globalThis as any).__moveForm.quotes.length)).toBe(count);
  await send.getByRole('button', { name: 'Bal: 200 fxSAVE' }).click();
  await expect(dollars).toHaveValue('208');
  await expect(send.getByRole('button', { name: 'Use 100% of available balance' })).toHaveAttribute('aria-pressed', 'true');
  await send.getByRole('button', { name: 'Enter amount in fxSAVE' }).click();
  await expect(send.getByRole('textbox')).toHaveValue('200');
  await send.getByRole('textbox').fill('0.0000000000000000001');
  await expect(send.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Enter a valid amount' })).toBeDisabled();
  await expect(page.getByRole('status', { name: 'Receive amount unavailable' })).toBeVisible();
});

test('Move keeps the exact bridge quantity through unit switches and price changes', async ({ page }) => {
  await mount(page, 390);
  const send = page.getByRole('region', { name: 'Send assets' });
  await chooseBridgeAsset(page, 'fxSAVE');
  await send.getByRole('button', { name: 'Enter amount in US dollars' }).click();
  const dollars = send.getByRole('textbox', { name: 'Amount in US dollars' });
  await dollars.fill('1.00');
  await dollars.press('3');
  await expect(dollars).toHaveValue('1.00');
  const quotes = () => page.evaluate(() => (globalThis as any).__moveForm.quotes);
  const expected = [{ amount: '961530000000000000', token: 'fxSAVE', sourceChainId: 1 }];
  await expect.poll(quotes).toEqual(expected);
  await send.getByRole('button', { name: 'Enter amount in fxSAVE' }).click();
  await expect(send.getByRole('textbox')).toHaveValue('0.96153');
  await send.getByRole('button', { name: 'Enter amount in US dollars' }).click();
  await expect(dollars).toHaveValue('1.00');

  await page.evaluate(() => (globalThis as any).__moveForm.setQuote({ prices: { fxSAVE: 2 }, updatedAt: Date.now(), status: 'ready' }));
  await expect(dollars).toHaveValue('1.92');
  await page.evaluate(() => (globalThis as any).__moveForm.setQuote({
    prices: { fxSAVE: 2, fxUSD: 1 }, updatedAt: Date.now(), updatedAts: { fxSAVE: 1 }, status: 'partial',
  }));
  const tokens = send.getByRole('textbox', { name: 'Amount in fxSAVE' });
  await expect(tokens).toHaveValue('0.96153');
  await expect(send.locator('[data-unit-swap]')).toHaveCount(0);
  await expect(send.getByRole('status', { name: 'USD value unavailable' })).toBeVisible();
  expect(await quotes()).toEqual(expected);
  for (const zero of ['', '0', '.00']) {
    await tokens.fill(zero);
    await expect(send.getByText('$0.00', { exact: true })).toBeVisible();
  }
  await tokens.fill('.');
  await expect(send.getByRole('status', { name: 'USD value unavailable' })).toBeVisible();
  await tokens.fill('0.001');
  await page.evaluate(() => (globalThis as any).__moveForm.setQuote({ prices: { fxSAVE: 0 }, updatedAt: Date.now(), status: 'ready' }));
  await expect(tokens).toHaveValue('0.001');
  await expect(send.locator('[data-unit-swap]')).toHaveCount(0);
  await page.evaluate(() => (globalThis as any).__moveForm.setQuote({ prices: { fxSAVE: 1 }, updatedAt: Date.now(), status: 'ready' }));
  await expect(dollars).toHaveValue('0');
  await send.getByRole('button', { name: 'Enter amount in fxSAVE' }).click();
  const estimate = send.getByRole('button', { name: 'Enter amount in US dollars' });
  await expect(estimate).toHaveText('<$0.01');
  await tokens.fill('12.5');
  await expect(estimate).toHaveText('$12.50');
  await expect(estimate).toHaveAccessibleDescription('Estimated value $12.50');
});

test('Move price ticks preserve the exact entered token quantity in dollar view', async ({ page }) => {
  await mount(page, 390);
  const send = page.getByRole('region', { name: 'Send assets' });
  await chooseBridgeAsset(page, 'fxSAVE');
  const tokens = send.getByRole('textbox', { name: 'Amount in fxSAVE' });
  const amount = '1.573275025765343';
  await tokens.fill(amount);
  await tokens.blur();
  const preview = send.getByText('1.5732', { exact: true });
  await expect(preview).toBeVisible();
  await expect(tokens).toHaveValue(amount);
  await tokens.focus();
  await expect(preview).toBeHidden();
  await expect(tokens).toHaveValue(amount);
  const quotes = () => page.evaluate(() => (globalThis as any).__moveForm.quotes);
  const expected = [{ amount: '1573275025765343000', token: 'fxSAVE', sourceChainId: 1 }];
  await expect.poll(quotes).toEqual(expected);
  await send.getByRole('button', { name: 'Enter amount in US dollars' }).click();
  const dollars = send.getByRole('textbox', { name: 'Amount in US dollars' });
  await expect(dollars).toHaveValue('1.63');
  await page.evaluate(() => (globalThis as any).__moveForm.setQuote({ prices: { fxSAVE: 2 }, updatedAt: Date.now(), status: 'ready' }));
  await expect(dollars).toHaveValue('3.14');
  await send.getByRole('button', { name: 'Enter amount in fxSAVE' }).click();
  await expect(tokens).toHaveValue(amount);
  expect(await quotes()).toEqual(expected);
});

test('Move USD shortcuts floor the displayed cents and quote exact balance fractions', async ({ page }) => {
  await mount(page, 390);
  await page.evaluate(() => {
    const fixture = (globalThis as any).__moveForm;
    fixture.shareBalance = '1.999999999999999999';
    fixture.setQuote({ prices: { fxSAVE: 1 }, updatedAt: Date.now(), status: 'ready' });
  });
  const send = page.getByRole('region', { name: 'Send assets' });
  await chooseBridgeAsset(page, 'fxSAVE');
  await send.getByRole('button', { name: 'Enter amount in US dollars' }).click();
  const max = 'Use 100% of available balance';
  for (const [shortcut, usd, units] of [
    ['25%', '0.49', '499999999999999999'],
    ['50%', '0.99', '999999999999999999'],
    [max, '1.99', '1999999999999999999'],
    ['75%', '1.49', '1499999999999999999'],
    ['Bal: 1.9999 fxSAVE', '1.99', '1999999999999999999'],
  ]) {
    await send.getByRole('button', { name: shortcut, exact: true }).click();
    await expect(send.getByRole('textbox', { name: 'Amount in US dollars' })).toHaveValue(usd);
    await expect.poll(() => page.evaluate(() => (globalThis as any).__moveForm.quotes?.at(-1)?.amount)).toBe(units);
  }
  await expect(send.getByRole('button', { name: max })).toHaveAttribute('aria-pressed', 'true');
  await send.getByRole('button', { name: 'Enter amount in fxSAVE' }).click();
  await expect(send.getByRole('textbox')).toHaveValue('1.999999999999999999');
});

test('Move Enter activates only its enabled primary action and consumes the submit', async ({ page }) => {
  for (const disconnected of [false, true]) {
    await mount(page, 390, { disconnected });
    const input = page.getByRole('textbox', { name: 'Amount in fxUSD' });
    const primary = page.locator('.reviewTrigger button').first();
    await primary.evaluate(button => {
      const fixture = (globalThis as any).__moveForm;
      fixture.clicks = [];
      button.addEventListener('click', () => fixture.clicks.push(button.textContent));
      const cancel = document.createElement('button');
      cancel.textContent = 'Cancel';
      cancel.onclick = () => fixture.clicks.push('Cancel');
      button.after(cancel);
      document.addEventListener('keydown', event => { fixture.prevented = event.defaultPrevented; });
    });
    const clicks = () => page.evaluate(() => (globalThis as any).__moveForm.clicks);
    if (!disconnected) {
      await expect(primary).toBeDisabled();
      await input.press('Enter');
      expect(await clicks()).toEqual([]);
      await input.fill('1');
    }
    await expect(primary).toBeEnabled();
    if (!disconnected) await expect(primary).toHaveText('Review bridge');
    for (const key of ['Shift+Enter', 'Control+Enter', 'Alt+Enter', 'Meta+Enter']) await input.press(key);
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    expect(await clicks()).toEqual([]);
    await input.press('Enter');
    expect(await clicks()).toEqual([disconnected ? 'Connect wallet' : 'Review bridge']);
    expect(await page.evaluate(() => (globalThis as any).__moveForm.prevented)).toBe(true);
  }
});

test('Move applies search and holding links while the same editor is mounted', async ({ page }) => {
  await mount(page, 390);
  async function navigate(query: string) {
    await page.evaluate(search => {
      history.pushState(null, '', '/move?' + search);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, query);
  }
  const picker = page.getByRole('button', { name: 'Bridge asset' });
  const send = page.getByRole('region', { name: 'Send assets' });
  await send.getByRole('textbox').fill('8');
  await navigate('token=fxSAVE');
  await expect(picker).toContainText('fxSAVE');
  await expect(send.getByRole('textbox')).toHaveValue('');
  await chooseBridgeAsset(page, 'fxUSD');
  await page.evaluate(() => {
    const link = Object.assign(document.createElement('a'), { href: location.href, textContent: 'Bridge fxSAVE' });
    link.onclick = e => e.preventDefault();
    document.body.prepend(link);
  });
  await page.getByRole('link', { name: 'Bridge fxSAVE' }).click();
  await expect(picker).toContainText('fxSAVE');
  await send.getByRole('textbox').fill('7');
  await page.getByRole('link', { name: 'Bridge fxSAVE' }).click();
  await expect(send.getByRole('textbox')).toHaveValue('7');
  await page.getByRole('button', { name: 'Set recipient' }).click();
  await page.getByRole('textbox', { name: 'Destination wallet' }).fill('0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  await navigate('token=fxSAVE&from=Base');
  await expect(send).toContainText('Base');
  await expect(send.getByRole('textbox')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Set recipient' })).toBeVisible();
  await expect(send.getByRole('button', { name: 'Bal: 0.0125 fxSAVE' })).toBeVisible();
  // A holding link includes the network, so replaying it on render would
  // clear both the amount and the open recipient editor.
  await send.getByRole('textbox').fill('0.01');
  await page.getByRole('button', { name: 'Set recipient' }).click();
  const address = page.getByRole('textbox', { name: 'Destination wallet' });
  await address.fill('0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  await expect(page.getByRole('region', { name: 'Receive assets' })).toContainText('Recipient quote');
  await expect(address).toBeFocused();
  await expect(send.getByRole('textbox')).toHaveValue('0.01');
  await navigate('token=fxUSD');
  await expect(picker).toContainText('fxUSD');
  await expect(send).toContainText('Base');
  await navigate('token=fxSAVE&chainId=137');
  await expect(picker).toContainText('fxUSD');
  await navigate('token=fxSAVE&from=base');
  await expect(picker).toContainText('fxUSD');
  await navigate('token=fxSAVE&from=Ethereum');
  await expect(picker).toContainText('fxSAVE');
  await expect(send).toContainText('Ethereum');
});

test('Move matches the approved HTML control geometry and state transitions', async ({ page, context }, info) => {
  const file = process.env.FXAEON_MOVE_REFERENCE_HTML;
  test.skip(!file, 'Set FXAEON_MOVE_REFERENCE_HTML to the approved local export.');
  const reference = await context.newPage();
  await reference.emulateMedia({ reducedMotion: 'reduce' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await reference.route(/^https?:/, route => route.abort());
  await reference.goto(pathToFileURL(file!).href);
  await reference.evaluate(() => (window as any).switchDockTab('Move'));
  const ref = reference.locator('#viewMove');
  for (const width of [320, 393, 768, 1440]) {
    await reference.setViewportSize({ width, height: 900 });
    await mount(page, width);
    const reverse = page.getByRole('button', { name: /Reverse route/ });
    await expectTouchTarget(reverse);
    await expect(reverse.locator('span')).toHaveCSS('width', await ref.locator('.bridge-flip-btn').evaluate(button => getComputedStyle(button).width));
    // Both panels have a 12px caption inset. Mobile narrows the seam by 2px.
    const captionInset = 12;
    const seamDelta = width <= 640 ? -2 : 0;
    const [refStart, appStart, refFlip, appFlip] = await Promise.all([
      ref.locator('.field-card').first().boundingBox(),
      page.getByRole('region', { name: 'Send assets' }).boundingBox(),
      ref.locator('.bridge-flip-btn').boundingBox(),
      reverse.locator('span').boundingBox(),
    ]);
    expect(appStart!.height - refStart!.height).toBeCloseTo(captionInset, 0);
    expect(appFlip!.height).toBeCloseTo(refFlip!.height, 0);
    expect(appFlip!.y - appStart!.y - (refFlip!.y - refStart!.y)).toBeCloseTo(captionInset + seamDelta / 2, 0);
    const receive = (await page.getByRole('region', { name: 'Receive assets' }).boundingBox())!;
    const referenceReceive = (await ref.locator('.field-card').last().boundingBox())!;
    expect(receive.height).toBeCloseTo(appStart!.height, 1);
    expect(receive.y - appStart!.y - (referenceReceive.y - refStart!.y)).toBeCloseTo(captionInset + seamDelta, 0);
    const cta = await page.locator('.reviewTrigger button').boundingBox();
    const approvedCta = await ref.locator('.cta-pill-button').boundingBox();
    expect(Math.abs(cta!.height - approvedCta!.height)).toBeLessThanOrEqual(1);
    await reference.screenshot({ path: info.outputPath('reference-' + width + '.png') });
    await page.screenshot({ path: info.outputPath('app-' + width + '.png') });
  }
  await ref.locator('#bridgeAssetSelect').selectOption('fxSAVE');
  await chooseBridgeAsset(page, 'fxSAVE');
  await ref.locator('.bridge-pct-chip').nth(1).click();
  await page.getByRole('button', { name: '50%', exact: true }).click();
  await expect(ref.locator('.bridge-pct-chip').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '50%', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await ref.locator('#recipientToggleBtn').click();
  await page.getByRole('button', { name: 'Set recipient' }).click();
  const address = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  await ref.locator('#recipientAddrInput').fill(address);
  await page.getByRole('textbox', { name: 'Destination wallet' }).fill(address);
  await expect(ref.locator('#bridgeReceiveLabel')).toHaveText('Recipient quote');
  await expect(page.getByRole('region', { name: 'Receive assets' })).toContainText('Recipient quote');
  await ref.locator('.bridge-flip-btn').click();
  await page.getByRole('button', { name: /Reverse route/ }).click();
  await expect(ref.locator('#bridgeAmtInput')).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Amount in fxSAVE' })).toHaveValue('');
  await expect(ref.locator('#recipientToggleBtn')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Set recipient' })).toHaveAttribute('aria-expanded', 'false');
});
