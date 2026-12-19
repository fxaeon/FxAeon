import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { exportMemeNames, type ExportMeme } from '../../src/lib/exportMeme';
import { positionPnl } from '../../src/lib/positionCostBasis';

/*
 * The real Positions page with its real rows, details, form and review shell,
 * against mocked wallet, chain, prices and brake reads. It checks the list ->
 * position flow (row tap, back control, browser and Telegram Back, wide
 * selection in place) at phone and desktop widths. Set POSITIONS_SCREENS_DIR
 * to keep screenshots of each view in dark appearance.
 */
const appRoot = resolve(__dirname, '../..');
const root = resolve(appRoot, '../..');
const src = resolve(appRoot, 'src');
const publicRoot = resolve(appRoot, 'public');
const appRequire = createRequire(resolve(appRoot, 'package.json'));
const tsxPackage = appRequire.resolve('tsx/package.json');
const esbuild = createRequire(tsxPackage)('esbuild') as { build: (options: Record<string, unknown>) => Promise<{ outputFiles: Array<{ path: string; text: string }> }> };
const screenshotDir = process.env.POSITIONS_SCREENS_DIR;
const entry = resolve(appRoot, 'e2e/harness/positions-screens-entry.tsx');

const mocks: Record<string, string> = {
  'next/link': `import React from 'react'; export default React.forwardRef(function Link({ href, children, prefetch, scroll, replace, ...props }, ref) { return <a ref={ref} href={typeof href === 'string' ? href : '#'} {...props} onClick={(event) => { event.preventDefault(); props.onClick?.(event); }}>{children}</a>; });`,
  'next/navigation': `export const useRouter = () => ({ push: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }); export const usePathname = () => '/positions'; export const useSearchParams = () => new URLSearchParams(window.location.search);`,
  '@/components/ThemeToggle': `import React from 'react'; export default function ThemeToggle() { return <button type="button" aria-label="Appearance" className="theme-toggle glass-press" style={{ width: 44, height: 44 }} />; }`,
  '@/components/WalletProfile': `import React from 'react'; export default function WalletProfile() { return <button type="button" aria-label="Open wallet profile" className="glass-press" style={{ minHeight: 44, padding: '0 12px', fontSize: 13, fontWeight: 600 }}>0x930f…98b9</button>; }`,
  '@/components/NetworkSelector': `import React from 'react'; export default function NetworkSelector() { return <button type="button" aria-label="Network: Ethereum" className="glass-press" style={{ width: 44, height: 44 }} />; }`,
  '@/components/WalletConnectCTA': `import React from 'react'; export default ({body}) => <section>{body}</section>;`,
  '@/components/ProtocolPositionProvider': `export const useProtocolPositions = () => globalThis.__positionsScreens.shared;`,
  '@/components/PositionBrakeContext': `export function usePositionBrake(position) {
  if (position.info.rawDebts <= 0n) return { status: 'none' };
  const reading = globalThis.__positionsScreens.brakes[position.market + ':' + position.side + ':' + position.info.positionId];
  return reading ? { status: 'ready', reading, readAt: Date.now() } : { status: 'unavailable' };
}`,
  '@/components/PositionCostBasisContext': `export function usePositionCostBasis(position) {
  if (position.info.rawColls <= 0n && position.info.rawDebts <= 0n) return { status: 'none' };
  return globalThis.__positionsScreens.costBasis[position.market + ':' + position.side + ':' + position.info.positionId] ?? { status: 'unavailable' };
}`,
  '@/components/PriceProvider': `import { useSyncExternalStore } from 'react';
import { liveMarketStore } from '@/lib/liveMarketStore';
import { isLiveQuoteFresh } from '@/lib/liveMarket';
const now = Date.now();
const EMPTY = { quote: null, status: 'paused', now: 0 };
export function useUsdPrices() {
  const prices = globalThis.__positionsScreens.prices;
  return { prices, status: 'ready', updatedAt: now, updatedAts: Object.fromEntries(Object.keys(prices).map((key) => [key, now])), refreshing: false, refresh: async () => {} };
}
export const useUsdPrice = (key) => useUsdPrices().prices[key];
export function useLiveMarketQuote(market) {
  const live = useSyncExternalStore(liveMarketStore.subscribe, () => liveMarketStore.getSnapshot(market), () => EMPTY);
  return { quote: live.quote, status: live.status, isFresh: live.status === 'live' && isLiveQuoteFresh(live.quote, live.now) };
}`,
  '@/components/WalletDataProvider': `const data = { balances: [
  { key: 'ETH', address: '0x0000000000000000000000000000000000000000', decimals: 18, amountWei: 1250000000000000000n },
  { key: 'USDC', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6, amountWei: 4500000000n },
  { key: 'fxUSD', address: '0x085780639CC2cACd35E474e71f4d000e2405d8f6', decimals: 18, amountWei: 1200000000000000000000n },
], failedTokens: [] };
const ready = { data, status: 'ready', isFetching: false, updatedAt: Date.now(), error: '', refresh: async () => data };
export function useWalletBalances({ address, enabled = true }) { return enabled && address ? ready : { data: null, status: 'idle', isFetching: false, updatedAt: null, error: '', refresh: async () => undefined }; }
const chain = (chainId) => ({ chainId, status: 'idle', transport: null, latestBlockNumber: null, lastEventAt: null, lastTransferAt: null, reconnectAttempt: 0, revision: 0 });
export function useRealtimeChainState(chainId) { return chainId ? chain(chainId) : { 1: chain(1), 8453: chain(8453) }; }
export const useInvalidateWalletData = () => async () => {};
export const useWalletAssets = () => ({ data: null, status: 'idle', isFetching: false, error: '', refresh: async () => undefined });
export const useFxSaveClaimable = () => ({ data: null, status: 'idle', isFetching: false, updatedAt: null, refresh: async () => undefined });`,
  '@/components/review/useActionReviewLifecycle': `import React from 'react'; import { FX_TOKENS } from '@/lib/fx'; import { positionPoolAddress, positionCollateralTokenAddress, positionDebtTokenAddress } from '@/lib/fx/policy';
    const route = (address) => ({ operation:'reducePosition', chainId:1, walletAddress:address, transactions:[{chainId:1,from:address,to:positionPoolAddress('ETH','long'),data:'0x12345678',value:0n,kind:'action',type:'reducePosition',operation:'reducePosition'}], details:{routeType:'Close ETH long position',slippagePercent:1,executionPrice:'2444.58',colls:'0',debts:'0',minOut:'9700000000'}, policy:{reviewedAction:{kind:'position-reduce',poolAddress:positionPoolAddress('ETH','long'),positionId:2033,isClosePosition:true,positionType:'long',outputTokenAddress:FX_TOKENS.USDC.address,collateralTokenAddress:positionCollateralTokenAddress('ETH','long'),debtTokenAddress:positionDebtTokenAddress('ETH','long'),slippagePercent:1}} });
    export function useActionReviewLifecycle(props) { const [stage,setStage] = React.useState('input'); const [accepted,setAccepted] = React.useState(null); const wallet = globalThis.__positionsScreens.wallet;
      React.useEffect(() => { props.onStageChange?.(stage); }, [stage, props.onStageChange]);
      const review = async () => { if (!props.planBuilder) return; setStage('planning'); const planned = await props.planBuilder(); setAccepted(Array.isArray(planned)?planned[0]:(planned ?? route(wallet.address))); setStage('review'); };
      const reset = () => { setStage('input'); setAccepted(null); };
      const selected = accepted ?? route(wallet.address);
      const feeTiers={standard:{tier:'standard',gasPriceWei:25000000000n,maxFeePerGas:30000000000n,maxPriorityFeePerGas:5000000000n,source:'rpc'},fast:{tier:'fast',gasPriceWei:30000000000n,maxFeePerGas:50000000000n,maxPriorityFeePerGas:10000000000n,source:'rpc'},rapid:{tier:'rapid',gasPriceWei:40000000000n,maxFeePerGas:60000000000n,maxPriorityFeePerGas:20000000000n,source:'rpc'}};
      return { canSelectReviewedRoute:false,endConnectFlow:()=>{},error:null,execute:async()=>{},feeSelection:{snapshot:{chainId:1,tiers:feeTiers},tier:'standard'},gasCost:{checking:false,estimate:{status:'current',gas:240000n,executionGasFeeWei:2400000000000000n,totalNativeCostWei:2400000000000000n,nativeValueWei:0n},estimateIsCurrent:true,status:'ready'},headingRef:{current:null},loading:false,networkSwitching:false,quoteChanges:[],quoteExpired:false,refreshReviewedQuote:async()=>{},refreshing:false,reset,result:null,review,reviewTitle:'Close ETH long position',route:stage==='input'?null:selected,routeSummaries:[],routes:[selected],selectedRoute:0,selectReviewedRoute:()=>{},startConnectFlow:()=>{},stage,status:'reviewing',statusDetail:'',stepResults:[],triggerRef:{current:null},wallet:{...wallet} };
    }`,
  '@/lib/addressPresentation': `export const compactAddress = value => value ? value.slice(0,6)+'…'+value.slice(-4) : '';`,
  '@/lib/taskState': `export const selectExecutionTask=()=>null;`,
  '@/lib/confirmedPositions': `export const receiptMintedPositionIdentity=()=>null;`,
  '@/components/BridgeTracker': `export const BridgeTracker=()=>null;`,
  '@/components/review/ReviewProgress': `import React from 'react'; export const chainName=id=>id===8453?'Base':'Ethereum'; export const stepProgress=()=>({label:'Ready',className:'',icon:null}); export const StatusNotice=({label,body})=><div role="status"><strong>{label}</strong>{body}</div>; export const InlineError=({message})=><div role="alert">{message}</div>; export const TransactionHashLink=({step})=><a href={"https://etherscan.io/tx/"+step.hash}>Receipt</a>;`,
  '@/components/review/actionReviewStatusModel': `export const buildStatusPresentation=()=>({icon:'clock',label:'Ready',body:'Reviewed terms'});`,
  // CommonJS behind a Proxy: the planners the page calls are live; every
  // other name the graph imports resolves to an inert stub.
  '@/lib/fx': `const { tokens: t } = require('@aladdindao/fx-sdk');
const drafts = require('@/lib/fx/drafts');
const FX_TOKENS = {ETH:{address:t.eth,decimals:18,key:'ETH'},WETH:{address:t.weth,decimals:18,key:'WETH'},wstETH:{address:t.wstETH,decimals:18,key:'wstETH'},stETH:{address:t.stETH,decimals:18,key:'stETH'},WBTC:{address:t.WBTC,decimals:8,key:'WBTC'},USDC:{address:t.usdc,decimals:6,key:'USDC'},USDT:{address:t.usdt,decimals:6,key:'USDT'},fxUSD:{address:t.fxUSD,decimals:18,key:'fxUSD'},fxUSDBasePool:{address:t.fxUSDBasePool,decimals:18,key:'fxUSDBasePool'},fxSAVE:{address:'0x7743e50F534a7f9F1791DdE7dCD89F7783Eefc39',decimals:18,key:'fxSAVE'}};
const boundsFor = (_, side) => ({ min: side === 'short' ? 1 : 1.1, max: 7, source: 'fixture' });
const known = { FX_TOKENS, MAX_FX_SLIPPAGE_PERCENT: 2, clampLeverage: (v, bounds) => Math.min(bounds.max, Math.max(bounds.min, v)), leverageBoundsFor: boundsFor,
  formatRouteGasCost: () => ({ gasFee: '0.0024 ETH', totalCost: '0.0024 ETH' }), planAdjustPositionLeverage: async () => null, planIncreasePosition: async (input) => { globalThis.__positionsScreens.lastIncreaseInput = input; return null; }, planReducePosition: async () => null,
  prepareLeverageReview: async ({ leverage, currentBounds, buildPlan }) => ({ leverage, bounds: currentBounds, plan: await buildPlan(), adjusted: false }), readLeverageBounds: async (market, side) => boundsFor(market, side),
  readSignatureRequiredDraft: drafts.readSignatureRequiredDraft, restoreSignatureRequiredDraftFromSearch: drafts.restoreSignatureRequiredDraftFromSearch, signatureDraftIdFromSearch: drafts.signatureDraftIdFromSearch };
module.exports = new Proxy(known, { get: (target, key) => key in target ? target[key] : key === '__esModule' ? false : () => undefined });`,
  '@/lib/fx/policy': `import {FX_TOKENS} from '@/lib/fx'; const pools={long:['0x6Ecfa38FeE8a5277B91eFdA204c235814F0122E8','0xAB709e26Fa6B0A30c119D8c55B887DeD24952473'],short:['0x25707b9e6690B52C60aE6744d711cf9C1dFC1876','0xA0cC8162c523998856D59065fAa254F87D20A5b0']}; export const positionPoolAddress=(market,type)=>pools[type][market==='ETH'?0:1]; export const positionCollateralTokenAddress=(market,type)=>type==='short'?FX_TOKENS.fxUSD.address:market==='ETH'?FX_TOKENS.wstETH.address:FX_TOKENS.WBTC.address; export const positionDebtTokenAddress=(market,type)=>type==='long'?FX_TOKENS.fxUSD.address:market==='ETH'?FX_TOKENS.wstETH.address:FX_TOKENS.WBTC.address;`,
  '@/lib/wallet': `export const usePrivyWallet=()=>({...globalThis.__positionsScreens.wallet,sendTransaction:async()=>{globalThis.__positionsScreens.walletRequests+=1;}}); export const isWalletConnectCancellation=()=>false; export const useWalletReadyTimeout=()=>false;`,
  '@/lib/fx/gasFeePolicy': `export const formatGasPriceGwei=value=>Number(value)/1000000000+' Gwei'; export const formatGasTierQuote=quote=>quote.tier+' · '+Number(quote.gasPriceWei)/1000000000+' Gwei'; export const fetchGasTierQuotes=async()=>{ throw new Error('Gas quotes are unavailable in the harness'); };`,
  '@/lib/receiptPresentation': `export const buildReceiptPresentation=()=>({movements:[],technicalMovements:[],executionFee:null,feeLabel:'Network fee',feeCaveat:null,nativeValue:null}); export const receiptTransfersFromLogs=()=>[]; export const shouldShowReceiptMovementFallback=receipts=>receipts.length>0&&receipts.some(receipt=>receipt.transactionKind!=='approval'); export const receiptMovementLines=receipts=>{const tokenMovements=receipts.flatMap(receipt=>receipt.movements); if(tokenMovements.length) return {movements:tokenMovements,nativeValueIsMovement:false}; const nativeSends=receipts.flatMap(receipt=>receipt.nativeValue&&receipt.nativeValueLabel==='Native value sent'?['sent '+receipt.nativeValue]:[]); return {movements:nativeSends,nativeValueIsMovement:nativeSends.length>0};};`,
  '@/lib/transactionState': `export const resetTransactionAmounts=()=>({amount:'',fraction:25,leverage:2});`,
  '@/app/trade/fxUi': `import { formatUnits } from 'viem';
export function formatAmount(value, decimals = 18, digits = 5) { if (value === undefined) return '—'; const [integer, fraction = ''] = formatUnits(value, decimals).split('.'); const trimmed = fraction.slice(0, digits).replace(/0+$/, ''); return trimmed ? integer + '.' + trimmed : integer; }
export const positionDisplayLeverage = (position) => ({ value: position.side === 'short' ? position.info.lsdLeverage : position.info.currentLeverage, label: 'leverage' });
export const positionKey = (position) => position.market + ':' + position.side + ':' + position.info.positionId;
export const positionTokenDecimals = (position, field) => field === 'collateral' ? position.info.rawCollsDecimals : position.info.rawDebtsDecimals;
export const positionIsStale = (position, failedGroups) => failedGroups.some((group) => group.market === position.market && group.side === position.side);
export const getSdkReductionAmountWei = async () => 1n; export const parseAmount = () => 1n;
export const positionCollateralDecimals = () => 18; export const positionDebtDecimals = () => 18;
const inputs = { BTC: ['WBTC', 'USDC', 'USDT', 'fxUSD'], ETH: ['ETH', 'WETH', 'stETH', 'wstETH', 'USDC', 'USDT', 'fxUSD'] };
const outputs = { BTC: ['WBTC', 'USDC', 'USDT', 'fxUSD'], ETH: ['ETH', 'WETH', 'wstETH', 'USDC', 'USDT', 'fxUSD'] };
export const positionInputTokenOptions = (market) => inputs[market];
export const positionOutputTokenOptions = (market) => outputs[market];
export const positionTargetLeverage = (position) => Number(Math.max(position.side === 'short' ? 1 : 0.1, position.side === 'short' ? position.info.lsdLeverage : position.info.currentLeverage).toFixed(2));
export const tokenAddress = () => '0x0000000000000000000000000000000000000001';
export const tokenDecimals = (token) => token === 'USDC' || token === 'USDT' ? 6 : token === 'WBTC' ? 8 : 18;`,
};

function resolveSource(path: string): string {
  const candidate = resolve(src, path.slice(2));
  if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  for (const extension of ['.tsx', '.ts']) if (existsSync(`${candidate}${extension}`)) return `${candidate}${extension}`;
  for (const extension of ['.tsx', '.ts']) if (existsSync(resolve(candidate, `index${extension}`))) return resolve(candidate, `index${extension}`);
  return candidate;
}
let lab: { script: string; css: string };

test.beforeAll(async () => {
  const result = await esbuild.build({
    entryPoints: [entry], bundle: true, write: false, outdir: 'positions-screens-bundle', entryNames: 'index', format: 'iife', platform: 'browser', target: 'es2020', jsx: 'automatic',
    loader: { '.tsx': 'tsx', '.ts': 'ts', '.module.css': 'local-css', '.css': 'empty' }, absWorkingDir: root, logLevel: 'error',
    banner: { js: "var process = { env: { NODE_ENV: 'production' } };" },
    plugins: [{ name: 'positions-screens', setup(build: { onResolve: (options: { filter: RegExp; namespace?: string }, callback: (args: { path: string }) => unknown) => void; onLoad: (options: { filter: RegExp; namespace?: string }, callback: (args: { path: string }) => unknown) => void }) {
      build.onResolve({ filter: /^next\/(link|navigation)$/ }, (args) => ({ path: args.path, namespace: 'mock' }));
      build.onResolve({ filter: /^\.\/ProtocolPositionProvider$/ }, () => ({ path: '@/components/ProtocolPositionProvider', namespace: 'mock' }));
      build.onResolve({ filter: /^@\// }, (args) => mocks[args.path] ? { path: args.path, namespace: 'mock' } : { path: resolveSource(args.path) });
      build.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ contents: mocks[args.path], loader: 'tsx', resolveDir: appRoot }));
    } }],
  });
  const script = result.outputFiles.find((file) => file.path.endsWith('.js'))?.text;
  const modules = result.outputFiles.find((file) => file.path.endsWith('.css'))?.text ?? '';
  if (!script) throw new Error('The Positions screens bundle was not emitted.');
  const { buildLabGlobalCss } = await import('../harness/portfolio-states-build');
  lab = { script, css: `${await buildLabGlobalCss()}\n${modules}` };
});

async function open(page: Page, { theme = 'dark', positions, path = '/positions' }: { theme?: 'official' | 'dark' | 'light'; positions?: string[]; path?: string } = {}) {
  const html = `<!doctype html><html lang="en" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/lab.css"></head>`
    + `<body><div id="root"></div><script>window.__positionsScreensConfig = ${JSON.stringify({ theme, positions })};</script><script src="/lab.js"></script></body></html>`;
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route('http://lab.test/**', async (request) => {
    const url = new URL(request.request().url());
    if (url.pathname === '/positions') return request.fulfill({ contentType: 'text/html', body: html });
    if (url.pathname === '/lab.css') return request.fulfill({ contentType: 'text/css', body: lab.css });
    if (url.pathname === '/lab.js') return request.fulfill({ contentType: 'text/javascript', body: lab.script });
    const file = resolve(publicRoot, `.${decodeURIComponent(url.pathname)}`);
    if (!existsSync(file)) return request.fulfill({ status: 404, body: '' });
    return request.fulfill({ path: file });
  });
  await page.goto(`http://lab.test${path}`);
  await expect(page.locator('html[data-harness-ready="true"]')).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
}

const list = (page: Page) => page.locator('section[aria-labelledby="open-positions-heading"]');
const actions = (page: Page) => page.getByRole('radiogroup', { name: 'Position action', exact: true });
const scrollTop = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>('[data-shell-content]')!.scrollTop);

async function savePositionPreview(page: Page, info: TestInfo, position: string, art: 'classic' | ExportMeme) {
  const dialog = page.getByRole('dialog', { name: 'Share position' });
  const preview = dialog.getByRole('img');
  await expect(preview).toHaveAttribute('data-ready', 'true');
  if (art === 'classic') await expect(preview).not.toHaveAccessibleName(/artwork/i);
  else await expect(preview).toHaveAccessibleName(new RegExp(exportMemeNames[art] + ' artwork'));
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download PNG' }).click()]);
  expect(file.suggestedFilename()).toMatch(new RegExp('^fxaeon-' + position.replace(' ', '-').toLowerCase() + '-\\d{4}-\\d{2}-\\d{2}-' + art + '\\.png$'));
  const path = info.outputPath(file.suggestedFilename());
  await file.saveAs(path);
  const bytes = readFileSync(path);
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1080, 1080]);
  const pixels = await preview.evaluate(el => (el as HTMLCanvasElement).toDataURL('image/png').split(',')[1]);
  expect(bytes.equals(Buffer.from(pixels, 'base64'))).toBe(true);
}

for (const [name, expected, automatic] of [
  ['ETH long', 'Estimated PnL −5.73%', 'wojak'], ['BTC short', 'Estimated PnL −6.50%', 'wojak'],
  ['BTC long', 'Current leverage 3.04×', 'keyboard-cat'], ['ETH short', 'Estimated PnL +7.25%', 'doge'],
] as const) {
  test(`share preview downloads the exact private-by-default ${name} position image on a phone`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, { positions: ['long', 'short', 'btcLong', 'ethShort'] });
    const share = page.getByRole('button', { name: 'Share ' + name + ' position', exact: true });
    await share.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Share position' });
    const preview = dialog.getByRole('img');
    const download = dialog.getByRole('button', { name: 'Download PNG' });
    const include = dialog.getByRole('checkbox', { name: 'Include collateral amount' });
    await expect(dialog.getByRole('button', { name: 'Close share preview' })).toBeFocused();
    await expect(download).toBeEnabled();
    await expect(include).not.toBeChecked();
    await expect(dialog.getByRole('combobox')).toHaveCount(0);
    expect(await preview.getAttribute('aria-label')).toContain(expected);
    expect(await preview.getAttribute('aria-label')).not.toMatch(/collateral amount|0x|#2033|#109|#933|\bUTC\b|\bfees\b|\d{4}-\d{2}-\d{2}/i);
    const bounds = await download.boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(568);
    await savePositionPreview(page, info, name, automatic);
    // Count ink in the optional amount row. PNG encoders can choose different
    // compression for equivalent pixels across separate renders.
    const amountInk = () => preview.evaluate(el => {
      const ctx = (el as HTMLCanvasElement).getContext('2d')!;
      const { data } = ctx.getImageData(64, 888, 952, 75);
      let pixels = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] > 140) pixels++;
      return pixels;
    });
    expect(await amountInk()).toBe(0);
    await include.check();
    await expect(download).toBeEnabled();
    await expect(preview).toHaveAccessibleName(/Collateral amount .* (?:stETH|fxUSD|WBTC)/);
    expect(await amountInk()).toBeGreaterThan(0);
    await include.uncheck();
    await include.check();
    await include.uncheck();
    await expect(download).toBeEnabled();
    expect(await amountInk()).toBe(0);
    await dialog.screenshot({ path: info.outputPath(name.replace(' ', '-') + '-phone.png') });
    await include.check();
    await page.keyboard.press('Escape');
    await expect(share).toBeFocused();
    await share.press('Enter');
    await expect(include).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(share).toBeFocused();
    expect(await page.evaluate(() => globalThis.__positionsScreens.walletRequests)).toBe(0);
  });
}

test('share preview updates an open card for strong gains, strong losses, flat and stale PnL', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, { positions: ['long', 'short'] });
  await page.getByRole('button', { name: 'Share ETH long position' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share position' });
  const priceWad = 244458n * 10n ** 16n;
  for (const [move, expected, art] of [[5n, '+11.55%', 'gigachad'], [-5n, '−11.55%', 'this-is-fine'], [0n, '0.00%', 'pepe']] as const) {
    // Vary the fixture's entry against the same current price and position size.
    const entryWad = priceWad * 100n / (100n + move);
    const pnl = positionPnl({ side: 'long', entryWad, priceWad, rawColls: 9176999662367526796n,
      rawDebts: 12712585067464289054913n, rateWad: 10n ** 18n, targetLeverageWad: 231n * 10n ** 16n });
    await page.evaluate(basis => {
      globalThis.__positionsScreens.costBasis['ETH:long:2033'] = basis;
      globalThis.__positionsScreens.rerender?.();
    }, { status: 'ready', pnlStatus: 'ready', entryWad, priceWad, pnl });
    await expect(dialog.getByRole('img')).toHaveAttribute('aria-label', new RegExp('Estimated PnL ' + expected.replace('+', '\\+')));
    await savePositionPreview(page, info, 'ETH long', art);
  }
  await page.evaluate(() => {
    const h = globalThis.__positionsScreens;
    h.shared = { ...h.shared, status: 'partial', failedGroups: [{ market: 'ETH', side: 'long', reason: 'read timeout' }] };
    h.rerender?.();
  });
  await expect(dialog.getByRole('img')).toHaveAccessibleName(/Keyboard Cat artwork.*Estimated PnL Unavailable/);
  await savePositionPreview(page, info, 'ETH long', 'keyboard-cat');
});

test('share preview falls back to a matching branded PNG when the trade artwork fails, and retries on reopen', async ({ page }, info) => {
  await open(page, { positions: ['long', 'short'] });
  await page.route('**/brand/wojak.webp', route => route.abort());
  const share = page.getByRole('button', { name: 'Share BTC short position' });
  await share.click();
  const dialog = page.getByRole('dialog', { name: 'Share position' });
  await expect(dialog.getByRole('status')).toHaveText('Wojak artwork unavailable. Showing the branded card.');
  await savePositionPreview(page, info, 'BTC short', 'classic');
  await page.keyboard.press('Escape');
  await page.unroute('**/brand/wojak.webp');
  await share.click();
  await savePositionPreview(page, info, 'BTC short', 'wojak');
});

test('management viewport captures keep controls and the primary action above the navigation', async ({ page }) => {
  test.setTimeout(120_000);
  const measurements: unknown[] = [];
  const directory = resolve(appRoot, '../../artifacts/position-flow-compact');
  mkdirSync(directory, { recursive: true });
  for (const theme of ['dark'] as const) for (const [width, height] of [[390, 844], [1280, 800], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await open(page, { theme, positions: ['long'], path: '/positions?position=ETH%3Along%3A2033' });
    for (const action of ['Add', 'Reduce', 'Leverage', 'Close']) {
      await actions(page).getByRole('radio', { name: action, exact: true }).click();
      const measure = async (state: string) => {
      await page.evaluate(() => document.querySelector<HTMLElement>('[data-shell-content]')?.scrollTo({ top: 0 }));
      const primary = page.getByRole('button', { name: /^(Review |Enter an amount)/ });
      const metrics = await primary.evaluate(button => {
        const box = button.getBoundingClientRect();
        const nav = document.querySelector<HTMLElement>('[data-fixed-navigation="true"]')?.getBoundingClientRect();
        const details = document.querySelector<HTMLElement>('[data-position-details]')!;
        const manager = details.parentElement!.getBoundingClientRect();
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;
        const inSheet = Boolean(button.closest('[role="dialog"]'));
        return { ctaTop: box.top, ctaBottom: box.bottom, managerHeight: manager.height, detailsHeight: details.getBoundingClientRect().height, dockTop: !inSheet && nav && nav.height > 0 ? nav.top : innerHeight, centerHit: button.contains(document.elementFromPoint(cx, cy)) };
      });
      measurements.push({ theme, width, height, action, state, ...metrics });
      writeFileSync(resolve(directory, 'after.json'), JSON.stringify(measurements, null, 2));
      if (width === 390) {
        expect(metrics.ctaTop).toBeGreaterThanOrEqual(0);
        expect(metrics.ctaBottom).toBeLessThanOrEqual(metrics.dockTop - 4);
        expect(metrics.centerHit).toBe(true);
      } else {
        await primary.evaluate(button => button.scrollIntoView({ block: 'center' }));
        await expect(primary).toBeInViewport();
        expect(await primary.evaluate(button => { const box = button.getBoundingClientRect(); return button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)); })).toBe(true);
      }
      await page.screenshot({ path: resolve(directory, `positions-${theme}-${width}x${height}-${action.toLowerCase()}-${state}${width === 320 ? '-scrolled' : ''}.png`), fullPage: false, animations: 'disabled' });
      };
      await measure('default');
      if (action === 'Add') {
        await page.getByRole('textbox', { name: /^Amount to add/ }).fill('0.1');
        await measure('valid');
      }
    }
  }
  writeFileSync(resolve(directory, 'after.json'), JSON.stringify(measurements, null, 2));
});

test('Positions leverage uses its live range and blocks an oversized manual target until commit', async ({ page }) => {
  await open(page, { positions: ['long'], path: '/positions?position=ETH%3Along%3A2033' });
  await page.getByRole('button', { name: 'Show leverage slider', exact: true }).click();
  const leverage = page.getByRole('textbox', { name: 'Target leverage', exact: true });
  const slider = page.getByRole('slider', { name: 'Target leverage slider', exact: true });
  await leverage.fill('2');
  await expect(slider).toHaveValue('2');
  const bounds = { min: Number(await slider.getAttribute('min')), max: Number(await slider.getAttribute('max')) };
  expect(await slider.evaluate(input => Number(input.parentElement!.style.getPropertyValue('--share')))).toBeCloseTo((2 - bounds.min) / (bounds.max - bounds.min), 8);
  await page.getByRole('textbox', { name: /^Amount to add/ }).fill('0.1');
  await leverage.fill('10000');
  await expect(leverage).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: /^Review / })).toBeDisabled();
  await leverage.blur();
  await expect(leverage).toHaveValue(String(bounds.max));
  await expect(page.getByRole('button', { name: /^Review / })).toBeEnabled();
  await leverage.fill('');
  await leverage.blur();
  await expect(leverage).toHaveValue('');
  await expect(leverage).toHaveAttribute('aria-invalid', 'true');
  expect(await page.evaluate(() => globalThis.__positionsScreens.walletRequests)).toBe(0);
});

test('position discovery and receipt syncing preserve honest states with visible retry actions', async ({ page }) => {
  await open(page, { positions: [] });
  await expect(page.getByRole('heading', { name: 'Positions', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'New position', exact: true })).toHaveAttribute('href', '/trade');
  await expect(page.getByRole('link', { name: 'Back to Trade', exact: true })).toHaveAttribute('href', '/trade');
  await expect(page.getByText('No open positions', { exact: true })).toBeVisible();
  if (screenshotDir) {
    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, 'positions-empty-mobile.png'), animations: 'disabled' });
  }
  await page.evaluate(() => {
    const h = globalThis.__positionsScreens;
    h.shared = { ...h.shared, status: 'unavailable', refreshing: false, refresh: async () => {
      h.shared = { ...h.shared, status: 'loading', refreshing: true };
      h.rerender?.();
    } };
    h.rerender?.();
  });
  const failed = page.getByRole('status', { name: 'Positions unavailable', exact: true });
  const failedBar = failed.locator('.skeleton').first();
  await expect(failedBar).toBeVisible();
  await expect(failedBar).toHaveCSS('animation-name', 'none');
  const failedHeight = (await failed.boundingBox())!.height;
  if (screenshotDir) {
    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, 'positions-unavailable-mobile.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: resolve(screenshotDir, 'positions-unavailable-desktop.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 393, height: 852 });
  }
  await page.getByRole('button', { name: 'Reload positions', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Loading positions', exact: true })).toBeVisible();
  expect((await page.getByRole('list', { name: 'Loading positions', exact: true }).boundingBox())!.height).toBe(failedHeight);
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'positions-loading-mobile.png'), animations: 'disabled' });
  await expect(page.getByText('No open positions', { exact: true })).toHaveCount(0);
  await page.evaluate(() => {
    const h = globalThis.__positionsScreens;
    h.shared = { ...h.shared, status: 'ready', refreshing: false, checkingConfirmedPositions: false,
      pendingPositions: [{ walletAddress: h.wallet.address, market: 'ETH', side: 'long', positionId: 9001, transactionHash: '0x' + 'a'.repeat(64) }],
      refreshConfirmedPositions: async () => { h.shared = { ...h.shared, checkingConfirmedPositions: true }; h.rerender?.(); },
    };
    h.rerender?.();
  });
  const pending = page.locator('[data-confirmed-position-status="pending"]');
  await expect(pending.getByText('Confirmed', { exact: true })).toBeVisible();
  await expect(pending).toContainText('Waiting for position details to sync.');
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'positions-confirmed-syncing-mobile.png'), animations: 'disabled' });
  await expect(page.getByRole('radiogroup', { name: 'Position action', exact: true })).toHaveCount(0);
  await pending.getByRole('button', { name: 'Retry position details', exact: true }).click();
  await expect(page.locator('[data-confirmed-position-status="checking"]')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('button', { name: 'Retry position details', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => globalThis.__positionsScreens.walletRequests)).toBe(0);
});

test('position overview does not turn missing prices or incomplete reads into portfolio totals', async ({ page }) => {
  await open(page, { positions: ['long'] });
  const overview = page.locator('[data-position-overview]');
  await expect(overview).toContainText('$9,721.32');
  await expect(overview).toContainText('$22,433.91');
  await expect(overview).toContainText('$12,712.59');
  await page.evaluate(() => {
    delete globalThis.__positionsScreens.prices.ETH;
    globalThis.__positionsScreens.rerender?.();
  });
  await expect(overview.getByRole('status', { name: 'Position value unavailable', exact: true })).toBeVisible();
  await expect(overview.getByRole('status', { name: 'Collateral unavailable', exact: true })).toBeVisible();
  await expect(overview).toContainText('$12,712.59');
  await page.evaluate(() => {
    const h = globalThis.__positionsScreens;
    h.shared = { ...h.shared, status: 'partial' };
    h.rerender?.();
  });
  await expect(overview.getByRole('status', { name: 'Debt unavailable', exact: true })).toBeVisible();
  await expect(overview).not.toContainText('$0.00');
});

test('a legacy short adjustment draft restores the target at 1× while the position still shows 0.50×', async ({ page }) => {
  await open(page, { positions: ['ethShort'], path: '/positions?position=ETH%3Ashort%3A174' });
  await page.evaluate(() => {
    const h = globalThis.__positionsScreens;
    const positions = h.shared.positions as Array<{ info: Record<string, unknown> }>;
    const now = Date.now(), actionKey = 'position:174:manage';
    const id = '1:' + h.wallet.address + ':adjustPositionLeverage:' + encodeURIComponent(actionKey) + ':' + encodeURIComponent('/positions');
    localStorage.setItem('fxaeon:signature-drafts:v1', JSON.stringify([{ id, walletAddress: h.wallet.address, chainId: 1, operation: 'adjustPositionLeverage', actionKey, resumePath: '/positions', formState: { positionKey: 'ETH:short:174', action: 'leverage', leverage: '0.25', slippage: '0.5' }, createdAt: now, updatedAt: now, status: 'signature-required' }]));
    history.replaceState(null, '', '/positions?fxDraft=' + encodeURIComponent(id));
    h.shared.positions = positions.map(p => ({ ...p, info: { ...p.info, currentLeverage: 1.5, lsdLeverage: 0.5 } }));
    h.rerender?.();
  });
  await expect(page.getByRole('textbox', { name: 'Target leverage', exact: true })).toHaveValue('1');
  await expect(page.getByRole('slider', { name: 'Target leverage slider', exact: true })).toHaveAttribute('min', '1');
  await expect(page.getByText('0.50×', { exact: true }).first()).toBeVisible();
  for (const action of ['Reduce', 'Close']) {
    await page.getByRole('radio', { name: action, exact: true }).click();
    await expect(page.getByRole('button', { name: action === 'Close' ? 'Review close' : 'Review reduction', exact: true })).toBeEnabled();
  }
});

test('Positions settings preserve restored planner slippage through a gas-only preference change', async ({ page }) => {
  await open(page, { positions: ['long'], path: '/positions?position=ETH%3Along%3A2033' });
  await page.evaluate(() => {
    const now = Date.now();
    const id = '1:0x930f0000000000000000000000000000000098b9:increasePosition:' + encodeURIComponent('position:2033:manage') + ':' + encodeURIComponent('/positions');
    localStorage.setItem('fxaeon.settings.v1', JSON.stringify({ slippageBps: 50, gasTier: 'standard' }));
    localStorage.setItem('fxaeon:signature-drafts:v1', JSON.stringify([{ id, walletAddress: '0x930f0000000000000000000000000000000098b9', chainId: 1, operation: 'increasePosition', actionKey: 'position:2033:manage', resumePath: '/positions', formState: { positionKey: 'ETH:long:2033', action: 'increase', token: 'ETH', amount: '0.1', leverage: '2.8', slippage: '0.101' }, createdAt: now, updatedAt: now, status: 'signature-required' }]));
    history.replaceState(null, '', '/positions?fxDraft=' + encodeURIComponent(id));
    globalThis.__positionsScreens.shared.positions = [...globalThis.__positionsScreens.shared.positions as unknown[]];
    globalThis.__positionsScreens.rerender?.();
  });
  const gear = page.getByRole('button', { name: /Transaction settings/ });
  await expect(gear).toHaveAccessibleName(/0\.101%/);
  await page.evaluate(() => {
    localStorage.setItem('fxaeon.settings.v1', JSON.stringify({ slippageBps: 50, gasTier: 'fast' }));
    window.dispatchEvent(new CustomEvent('fxaeon:settings-updated', { detail: { slippageBps: 50, gasTier: 'fast' } }));
  });
  await expect(gear).toHaveAccessibleName(/0\.101%/);
  await page.getByRole('button', { name: /^Review / }).click();
  await expect.poll(() => page.evaluate(() => (globalThis.__positionsScreens as typeof globalThis.__positionsScreens & { lastIncreaseInput?: { slippage: number } }).lastIncreaseInput?.slippage)).toBe(0.101);
  expect(await page.evaluate(() => globalThis.__positionsScreens.walletRequests)).toBe(0);
});

test('a phone opens one position from its row and returns to the list where it was left', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await open(page, { positions: ['long', 'short', 'rebalance', 'ethShort', 'btcLong'] });
  await expect(page.locator('[data-position-key]')).toHaveCount(5);
  await expect(actions(page)).toBeHidden();
  // No per-row buttons; the position at its rebalance point stands out in words.
  await expect(page.getByRole('group', { name: /^Actions for / })).toHaveCount(0);
  await expect(page.locator('[data-position-key="ETH:long:2034"]')).toContainText('At the rebalance point');

  await page.evaluate(() => { document.querySelector<HTMLElement>('[data-shell-content]')!.scrollTop = 220; });
  const listScrollTop = await scrollTop(page);
  expect(listScrollTop).toBeGreaterThan(0);
  const chosenRow = page.locator('[data-position-key="ETH:short:174"]');
  await chosenRow.evaluate(row => row.addEventListener('click', () => {
    (row as HTMLElement).dataset.scrollAtOpen = String(document.querySelector<HTMLElement>('[data-shell-content]')!.scrollTop);
  }, { capture: true, once: true }));
  await chosenRow.click();
  const openedListScrollTop = Number(await chosenRow.getAttribute('data-scroll-at-open'));
  await expect(page).toHaveURL(/\/positions\?position=ETH%3Ashort%3A174$/);
  await expect(list(page)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Manage position', exact: true })).toBeVisible();
  const details = page.locator('[data-position-details="ETH:short:174"]');
  await expect(details).toBeVisible();
  expect(await scrollTop(page)).toBe(openedListScrollTop);
  // The value opens thresholds and the exact accounting on demand.
  for (const label of ['Collateral', 'Debt']) await expect(details.getByText(label, { exact: true })).toBeHidden();
  await expect(details.locator('[data-position-price]')).toHaveCount(2);
  await expect(details.getByText('Market price', { exact: true })).toBeHidden();
  await details.locator('summary').click();
  for (const label of ['Collateral', 'Debt', 'Market price', 'Debt / collateral']) await expect(details.getByText(label, { exact: true })).toBeVisible();
  await details.locator('summary').click();
  await expect(details.locator('[data-position-brake="clear"]')).toContainText('Rebalances if ETH rises ≈ 47%');
  // The actions and the form follow the position directly, starting at the top.
  await expect(actions(page)).toBeVisible();
  await expect(actions(page).getByRole('radio')).toHaveText(['Add', 'Reduce', 'Leverage', 'Close']);
  await expect(page.getByRole('textbox', { name: /^Amount to add/ })).toBeVisible();
  const detailsBox = (await details.boundingBox())!;
  const actionsBox = (await actions(page).boundingBox())!;
  expect(actionsBox.y).toBeGreaterThan(detailsBox.y + detailsBox.height - 1);
  expect(actionsBox.y - (detailsBox.y + detailsBox.height)).toBeLessThan(80);
  // A short has no "Borrow against".
  await expect(page.getByRole('link', { name: 'Borrow against this position' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Close position manager', exact: true }).click();
  await expect(list(page)).toBeVisible();
  await expect(page).toHaveURL(/\/positions$/);
  await expect.poll(() => page.evaluate(saved => {
    const root = document.querySelector<HTMLElement>('[data-shell-content]')!;
    return Math.abs(root.scrollTop - Math.min(saved, root.scrollHeight - root.clientHeight));
  }, openedListScrollTop)).toBeLessThanOrEqual(1);

  // Browser Back and Forward move between the same two views.
  await page.locator('[data-position-key="ETH:long:2033"]').click();
  await expect(page.locator('[data-position-details="ETH:long:2033"]')).toBeVisible();
  await page.locator('[data-position-details="ETH:long:2033"] summary').click();
  await expect(page.getByRole('link', { name: 'Borrow against this position' })).toHaveAttribute('href', '/borrow?market=ETH&position=2033');
  await page.goBack();
  await expect(list(page)).toBeVisible();
  await page.goForward();
  await expect(page.locator('[data-position-details="ETH:long:2033"]')).toBeVisible();

  // Telegram's Back returns to the list first.
  const consumed = await page.evaluate(() => {
    let wasConsumed = false;
    window.dispatchEvent(new CustomEvent('fxaeon:telegram-back', { detail: { consume: () => { wasConsumed = true; }, isConsumed: () => wasConsumed } }));
    return wasConsumed;
  });
  expect(consumed).toBe(true);
  await expect(list(page)).toBeVisible();
  // On the list it is not consumed, so it leaves the page as before.
  const leaves = await page.evaluate(() => {
    let wasConsumed = false;
    window.dispatchEvent(new CustomEvent('fxaeon:telegram-back', { detail: { consume: () => { wasConsumed = true; }, isConsumed: () => wasConsumed } }));
    return !wasConsumed;
  });
  expect(leaves).toBe(true);
});

test('a link to a position opens it, and its back control stays on this page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { path: '/positions?position=BTC%3Ashort%3A109&action=close' });
  await expect(page.locator('[data-position-details="BTC:short:109"]')).toBeVisible();
  await expect(actions(page).getByRole('radio', { name: 'Close', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Full close', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close position manager', exact: true }).click();
  await expect(list(page)).toBeVisible();
  await expect(page).toHaveURL(/\/positions$/);
});

test('phone management stays compact, contains focus and keeps its form across desktop resizing', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const row = page.locator('[data-position-key="ETH:long:2033"]');
  await expect(row.locator('[data-position-price="rebalance"]')).toHaveText('≈ $1,575');
  await expect(row.locator('[data-position-price="liquidation"]')).toHaveText('≈ $1,459');
  await expect(page.locator('[data-position-key="ETH:long:2034"] [data-position-price="rebalance"]')).toHaveText('Reached');
  // The value stays the position's value; its estimated PnL is a separate, labelled line.
  await expect(row.locator('[data-position-cost-basis="pnl"]')).toHaveText('Est. PnL ≈ −$452.96 (−5.73%)');
  await row.click();
  const sheet = page.getByRole('dialog', { name: 'Manage position', exact: true });
  await expect(sheet).toBeVisible();
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.width)).toBe(390);
  expect((await sheet.boundingBox())!.height).toBeLessThan(490);
  await expect(list(page)).toBeVisible();
  await expect(page.locator('[data-position-details]')).toHaveCount(1);
  expect(await sheet.evaluate(node => node.parentElement?.parentElement === document.body)).toBe(true);
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  await expect(sheet.getByRole('button', { name: 'Close position manager', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await sheet.evaluate(node => node.contains(document.activeElement))).toBe(true);
  const amount = sheet.getByRole('textbox', { name: /^Amount to add/ });
  await amount.fill('0.1');
  const leverage = sheet.getByRole('textbox', { name: 'Target leverage', exact: true });
  const slider = sheet.getByRole('slider', { name: 'Target leverage slider', exact: true });
  await expect(slider).toBeHidden();
  await leverage.fill('2.8');
  await sheet.getByRole('button', { name: 'Show leverage slider', exact: true }).click();
  await expect(slider).toHaveValue('2.8');
  await sheet.getByRole('button', { name: 'Hide leverage slider', exact: true }).click();
  await expect(leverage).toHaveValue('2.8');
  const details = sheet.locator('[data-position-details]');
  await details.locator('summary').click();
  await expect(details.getByText('Collateral', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 568 });
  const heading = sheet.getByRole('heading', { name: 'ETH Long · #2033', exact: true });
  const headerTop = (await heading.boundingBox())!.y;
  await sheet.locator('[data-position-sheet-body]').evaluate(node => { node.scrollTop = node.scrollHeight; });
  expect((await heading.boundingBox())!.y).toBeCloseTo(headerTop, 0);
  for (const label of [/^Transaction settings/, /^Close position manager$/]) {
    expect(await sheet.getByRole('button', { name: label }).evaluate(button => {
      const box = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
  }
  await details.locator('summary').click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: /^Amount to add/ })).toHaveValue('0.1');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('textbox', { name: /^Amount to add/ })).toHaveValue('0.1');
  await sheet.getByRole('button', { name: /^Transaction settings/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(sheet).toBeVisible();
  const body = sheet.locator('[class*="sheetBody"]');
  await expect(body).toHaveCSS('overflow-y', 'auto');
  await page.screenshot({ path: testInfo.outputPath('positions-phone-sheet.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(row).toBeFocused();
  await expect(page).toHaveURL(/\/positions$/);
});

test('rows carry the estimated PnL; a position’s details add its entry price, with the assumptions one tap away', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { positions: ['long', 'short', 'rebalance', 'ethShort', 'btcLong'] });
  const pnl = (key: string) => page.locator(`[data-position-key="${key}"] [data-position-cost-basis="pnl"]`);
  await expect(pnl('ETH:long:2033')).toHaveText('Est. PnL ≈ −$452.96 (−5.73%)');
  await expect(pnl('BTC:short:109')).toHaveText('Est. PnL ≈ −$765.79 (−6.50%)');
  await expect(pnl('ETH:short:174')).toHaveText('Est. PnL ≈ +$52.29 (+7.25%)');
  // Unread and unavailable figures hold the line without a made-up zero.
  await expect(pnl('ETH:long:2034').getByRole('status', { name: 'Loading estimated PnL', exact: true })).toBeAttached();
  await expect(pnl('BTC:long:933').getByRole('status', { name: 'Estimated PnL unavailable', exact: true })).toBeAttached();
  await expect(page.getByText(/\$0\.00 \(/)).toHaveCount(0);
  // A row is a button, so the PnL's assumptions travel in its title.
  await expect(pnl('ETH:long:2033')).toHaveAttribute('title', /excludes exit costs/);

  await page.locator('[data-position-key="ETH:long:2033"]').click();
  const details = page.locator('[data-position-details="ETH:long:2033"]');
  await details.locator('summary').click();
  await expect(details.locator('[data-position-cost-basis="entry"]')).toHaveText('≈ $2,361.24 / stETH');
  await expect(details.locator('[data-position-cost-basis="pnl"]')).toContainText('≈ −$452.96 (−5.73%)');
  await expect(details.locator('[data-position-cost-basis="pnl"] small')).toHaveText('at ≈ $2,311.88 / stETH');
  for (const label of ['Entry price', 'Est. PnL', 'Market price', 'Debt / collateral']) await expect(details.getByText(label, { exact: true })).toBeVisible();
  await details.getByRole('button', { name: 'About Est. PnL', exact: true }).click();
  const panel = page.locator('[data-info-help-panel]');
  await expect(panel).toHaveAccessibleName('Est. PnL');
  await expect(panel).toContainText('excludes exit costs (the closing fee, slippage and network fees)');
  const bounds = (await panel.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await details.getByRole('button', { name: 'About Entry price', exact: true }).click();
  await expect(panel).toContainText('fees are not part of it');
  await page.keyboard.press('Escape');
  // The details list fits the narrowest phone.
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await details.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('keyboard focus belongs to the active field or button without nested frames', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.locator('[data-position-key="ETH:long:2033"]').click();
  const view = page.getByRole('dialog', { name: 'Manage position', exact: true });
  const amount = view.getByRole('textbox', { name: /^Amount to add/ });
  const field = view.locator('[data-amount-field] [data-focus-field]');
  await amount.click();
  await expect(field).toHaveCSS('outline-style', 'solid');
  await expect(field).toHaveCSS('outline-width', '2px');
  await expect(amount).toHaveCSS('outline-style', 'none');
  await page.keyboard.press('Tab');
  const preset = view.getByRole('button', { name: 'Use 100% of available balance', exact: true });
  await preset.focus();
  await expect(preset).toBeFocused();
  await expect(preset).toHaveCSS('outline-style', 'none');
  const pill = preset.locator(':scope > span');
  await expect(pill).toHaveCSS('outline-style', 'solid');
  await expect(pill).toHaveCSS('outline-width', '2px');
  await expect(field).toHaveCSS('outline-style', 'none');
  await preset.click();
  const asset = field.getByRole('button', { name: /Input asset/ });
  await page.keyboard.press('Tab');
  await asset.focus();
  await expect(asset).toHaveCSS('outline-style', 'solid');
  await expect(field).toHaveCSS('outline-style', 'none');
  await asset.click();
  await expect(page.getByRole('dialog')).toHaveCount(2);
  await page.getByRole('button', { name: 'Close asset picker', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(asset).toBeFocused();
  await view.getByRole('button', { name: /^Transaction settings/ }).click();
  const custom = page.getByRole('textbox', { name: 'Slippage tolerance percentage' });
  await custom.click();
  await expect(custom).toHaveCSS('outline-style', 'none');
  await expect(custom.locator('..')).toHaveCSS('outline-width', '2px');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ forcedColors: 'active' });
  await amount.focus();
  await expect(field).toHaveCSS('outline-style', 'solid');
  await expect(field).toHaveCSS('outline-width', '2px');
  await expect(amount).toHaveCSS('outline-style', 'none');
  await page.emulateMedia({ forcedColors: 'none' });
});

test('a position that is gone gives way to the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.locator('[data-position-key="ETH:long:2034"]').click();
  await expect(page.locator('[data-position-details="ETH:long:2034"]')).toBeVisible();
  await page.evaluate(() => {
    const harness = globalThis.__positionsScreens;
    harness.shared = { ...harness.shared, positions: (harness.shared.positions as Array<{ info: { positionId: number } }>).filter((item) => item.info.positionId !== 2034) };
    harness.rerender?.();
  });
  await expect(list(page)).toBeVisible();
  await expect(page.locator('[data-position-key]')).toHaveCount(3);
  await expect(page).toHaveURL(/\/positions$/);
});

test('wide screens show the list first and open management only after selecting a position', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  await expect(list(page)).toBeVisible();
  await expect(page.locator('[data-position-details="ETH:long:2033"]')).toBeHidden();
  await page.locator('[data-position-key="ETH:long:2033"]').click();
  await expect(page.locator('[data-position-details="ETH:long:2033"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'All positions', exact: true })).toBeVisible();
  await expect(page.locator('[data-position-key="ETH:long:2033"]')).toHaveAttribute('aria-current', 'true');
  const historyLength = await page.evaluate(() => window.history.length);
  await page.locator('[data-position-key="BTC:short:109"]').click();
  await expect(page.locator('[data-position-details="BTC:short:109"]')).toBeVisible();
  await expect(list(page)).toBeVisible();
  await expect(page.locator('[data-position-key="BTC:short:109"]')).toHaveAttribute('aria-current', 'true');
  await expect(page).toHaveURL(/\/positions\?position=BTC%3Ashort%3A109$/);
  expect(await page.evaluate(() => window.history.length)).toBe(historyLength);
});

test('four or more positions read calmly at every phone width', async ({ page }) => {
  for (const width of [320, 360, 390, 430, 480]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, { positions: ['long', 'short', 'rebalance', 'ethShort', 'btcLong'] });
    const rows = await page.locator('[data-position-key]').evaluateAll((elements) => elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { height: box.height, overflow: element.scrollWidth - element.clientWidth, left: box.left, right: box.right };
    }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const row of rows) {
      expect(row.overflow, `row overflow at ${width}px`).toBeLessThanOrEqual(0);
      expect(row.left).toBeGreaterThanOrEqual(0);
      expect(row.right).toBeLessThanOrEqual(width);
      expect(row.height, `row height at ${width}px`).toBeGreaterThanOrEqual(44);
    }
    // A clear row is about a third of the old card's 294px.
    expect(rows[0].height, `card with visible threshold prices at ${width}px`).toBeLessThan(190);
    await expect(page.locator('[data-position-key]').first().locator('[data-position-price]')).toHaveCount(2);
  }
});

test('screenshots: the list, a position for Add and for Close, and the wide view in dark appearance', async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(!screenshotDir, 'set POSITIONS_SCREENS_DIR to keep the screenshots');
  mkdirSync(screenshotDir!, { recursive: true });
  for (const theme of ['dark'] as const) {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, { theme, positions: ['long', 'short', 'rebalance', 'ethShort'] });
      await page.waitForTimeout(1_100);
      await page.screenshot({ path: resolve(screenshotDir!, `positions-${theme}-${width}-list.png`), animations: 'disabled' });
      await page.locator('[data-position-key="ETH:long:2033"]').click();
      await expect(actions(page)).toBeVisible();
      await page.waitForTimeout(1_100);
      await page.screenshot({ path: resolve(screenshotDir!, `positions-${theme}-${width}-add.png`), animations: 'disabled' });
      const details = page.locator('[data-position-details="ETH:long:2033"]');
      await details.locator('summary').click();
      await expect(details.locator('[data-position-cost-basis="entry"]')).toBeVisible();
      await expect(details.getByText('9.176999662367526796', { exact: false })).toBeVisible();
      const amounts = details.locator('dt').filter({ hasText: /^(Collateral|Debt)$/ }).locator('..');
      expect(await amounts.count()).toBe(2);
      for (const amount of await amounts.all()) {
        const box = await amount.boundingBox();
        const grid = await amount.locator('..').boundingBox();
        expect(box!.width).toBeGreaterThan(grid!.width * 0.95);
      }
      await details.screenshot({ path: resolve(screenshotDir!, `positions-${theme}-${width}-details.png`), animations: 'disabled' });
      await details.locator('summary').click();
      await actions(page).getByRole('radio', { name: 'Close', exact: true }).click();
      await expect(page.getByText('Full close', { exact: true })).toBeVisible();
      await page.screenshot({ path: resolve(screenshotDir!, `positions-${theme}-${width}-close.png`), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, { theme, positions: ['long', 'short', 'rebalance', 'ethShort'] });
    await page.waitForTimeout(1_100);
    await page.screenshot({ path: resolve(screenshotDir!, `positions-${theme}-1280-wide.png`), animations: 'disabled' });
    await page.locator('[data-position-key="ETH:long:2033"]').click();
    await page.screenshot({ path: resolve(screenshotDir!, `positions-${theme}-1280-manage.png`), animations: 'disabled' });
    await page.locator('[data-position-details="ETH:long:2033"] summary').click();
    await page.screenshot({ path: resolve(screenshotDir!, `positions-${theme}-1280-expanded.png`), animations: 'disabled' });
  }
});
