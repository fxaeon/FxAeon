import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, type Locator } from '@playwright/test';
import { downloadChart } from '../fixtures/chart-download';
import { enlargeFormText, expectFormMetricRows, expectMetadataRow, trackFormLandmarks } from '../harness/form-metric-geometry';
import { positionPoolAddress } from '../../src/lib/fx/policy';

const root = resolve(__dirname, '../../../..');
const require = createRequire(resolve(root, 'package.json'));
const tsxPackage = require.resolve('tsx/package.json', { paths: [resolve(root, 'apps/mini-app')] });
const esbuild = createRequire(tsxPackage)('esbuild') as { build: (options: Record<string, unknown>) => Promise<{ outputFiles: Array<{ path: string; text: string }> }> };
const src = resolve(root, 'apps/mini-app/src');
const entry = resolve(root, 'apps/mini-app/e2e/harness/borrow-selection-entry.tsx');
const sdkPackage = require.resolve('@aladdindao/fx-sdk', { paths: [resolve(root, 'apps/mini-app')] });

const mocks: Record<string, string> = {
  './oracleComparison': `export const ORACLE_COMPARISON_MAX_AGE_MS = 60000; export const readOracleObservation = async (market, side) => { (globalThis.__oracleMarkets ??= []).push(market); return {market, side, readAt: Date.now(), token: market === 'BTC' ? 'WBTC' : 'stETH', usd: 2000}; };`,
  './poolCapacity': `export const POOL_CAPACITY_MAX_AGE_MS = 60000; export const readPoolCapacity = async (market, side) => { (globalThis.__capacityMarkets ??= []).push(market); return {market, side, readAt: Date.now(), debtBalance: 2n, debtCapacity: 3n}; };`,
  '@/lib/walletAssets': `export const ASSET_PRICE_MAX_AGE_MS = 300000;`,
  '@/lib/fx/clients': `export const assertPublicClientChain = async () => {};
    export const getEthereumClient = () => ({readContract: async ({functionName, args}) => {
      if (functionName === 'configuration') return '0x16b334f2644cc00b85DB1A1efF0C2C395e00C28d';
      if (functionName === 'stEthPerToken') return 1250000000000000000n;
      if (functionName !== 'getPoolFeeRatio' || args[1] !== '0xB753366082466c4B5984312f0c4Bb97554be067E') throw Error('Unexpected fee read');
      if (args[0] === '0x6Ecfa38FeE8a5277B91eFdA204c235814F0122E8') return [0n, 0n, 5000000n, 2000000n];
      if (args[0] === '0xAB709e26Fa6B0A30c119D8c55B887DeD24952473') return globalThis.__btcFeeTuple ?? [0n, 0n, 1250000n, 0n];
      throw Error('Unexpected pool');
    }});`,
  '@/lib/fx/liquidationQuote': `export const LIQUIDATION_QUOTE_TTL_MS = 30000; export const readPublicBorrowRebalance = async market => ({market, ratio: market === 'BTC' ? 900000000000000000n : 890000000000000000n, readAt: Date.now()});`,

  // The settings gear links to Settings and closes with the router; the harness has neither Next's
  // build-time env nor a mounted app router.
  'next/link': `import React from 'react'; export default ({ href, children, prefetch, scroll, replace, ...props }) => <a href={typeof href === 'string' ? href : '#'} {...props}>{children}</a>;`,
  'next/navigation': `export const useRouter = () => ({ push: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }); export const usePathname = () => '/borrow'; export const useSearchParams = () => new URLSearchParams(window.location.search);`,
  '@/components/ui': `import React from 'react'; export const AppShell = ({children}) => <main>{children}</main>;`,
  '@/components/TokenIcon': `import React from 'react'; export default () => <span />; export const ChainIcon = () => <span aria-hidden="true" />;`,
  '@/components/ConnectWalletButton': `import React from 'react'; export default ({children}) => <button>{children}</button>;`,
  '@/components/ProductUI': `import React from 'react'; export const MetricRows = ({rows}) => <div>{rows.map((row) => <div key={row.label}>{row.label}: {row.value}</div>)}</div>; export const PageHeading = ({title}) => <h1 className="sr-only">{title}</h1>; export const ProductNav = ({current}) => <nav aria-label="Borrow product navigation"><button type="button" aria-current={current === 'save' ? 'page' : undefined}>fxSAVE</button><button type="button" aria-current={current === 'borrow' ? 'page' : undefined}>Borrow fxUSD</button></nav>; export const ProductSurface = ({children, ...props}) => <section {...props}>{children}</section>; export const StatusNotice = ({title, children}) => <div role="status">{title} {children}</div>;`,
  '@/lib/displayPrices': `export { freshDisplayPrice } from ${JSON.stringify(resolve(src, 'lib/displayPrices.ts'))}; export const freshDisplayPrices = () => globalThis.__borrowHarness.prices ?? {};`,
  '@/lib/fx/nativeMax': `export const calculateVerifiedNativeMax = (input) => globalThis.__borrowHarness.maxRequests ? new Promise((resolve,reject) => globalThis.__borrowHarness.maxRequests.push({balanceWei:input.balanceWei,resolve:(amountWei)=>resolve({amountWei,validUntil:Date.now()+15000}),reject})) : Promise.resolve({amountWei:1n,validUntil:Date.now()+15000});`,
  '@/lib/fx/gasCost': `export const routeGasCostCache = { getOrRefresh: async () => ({}) };`,
  '@/lib/fx': `export const estimatePlannedRouteCost = async () => ({}); export async function planDepositAndMint(input){ globalThis.__borrowHarness.lastPlan = input; globalThis.__borrowHarness.plannerCount += 1; return {}; } export async function planRepayAndWithdraw(){ globalThis.__borrowHarness.plannerCount += 1; return {}; } export const signatureDraftIdFromSearch = search => new URLSearchParams(search).get('fxDraft'); export const restoreSignatureRequiredDraftFromSearch = (search, scope) => signatureDraftIdFromSearch(search) === 'restorable' && scope.actionKey === 'borrow:new' ? { draft:{resumePath:'/borrow'}, formState:{mode:'mint', market:'ETH', token:'wstETH', selectedKey:'new', deposit:'3', mint:'77'} } : undefined; export const assertConfiguredPublicClientChain = () => {}; export const assertWalletAddress = () => {}; export const assertPublicClientChain = () => {}; export const getEthereumClient = () => ({}); export const getFxReadFacade = () => ({}); export const fallbackDebtRatioRange = () => ({ min: 25600000000000000n, max: 855000000000000000n, source: 'fallback' }); export const readDebtRatioRange = async () => { if (globalThis.__borrowLimitUnavailable) throw new Error('Pool read unavailable'); if (globalThis.__borrowLimitPending) return new Promise((resolve, reject) => { globalThis.__resolveBorrowLimit = resolve; globalThis.__rejectBorrowLimit = reject; }); return { min: 25600000000000000n, max: globalThis.__borrowLimitInvalid ? 1000000000000000000n : 855000000000000000n, source: 'live' }; };`,
  '@/lib/fx/readFacade': `export const FX_READ_DEADLINE_MS = 1; export const withReadDeadline = (promise) => promise;`,
  '@/lib/fx/policy': `export { positionPoolAddress, FX_MINT_ROUTER_ADDRESS } from ${JSON.stringify(resolve(src, 'lib/fx/policy.ts'))};`,
  '@/components/ActionReview': `import React from 'react'; import { usePrivyWallet } from '@/lib/wallet'; export const ActionReview = ({planBuilder, label, triggerLabel, editor, operationLabel, onStageChange, blocker, decisionBefore}) => { const wallet = usePrivyWallet(); const [reviewing,setReviewing] = React.useState(false); const visibleLabel = !blocker && planBuilder && triggerLabel ? triggerLabel : label; if (reviewing) return <section aria-label="Existing position borrow review"><h2>{operationLabel}</h2><p>ETH long · existing position #17</p><button type="button" onClick={() => onStageChange?.('result')}>Complete borrowing</button><button type="button" onClick={() => { setReviewing(false); onStageChange?.('input'); }}>Edit</button><button type="button">Confirm borrowing</button></section>; return <>{editor}<ul data-decision-before>{(decisionBefore ?? []).map((fact) => <li key={fact.label}>{fact.label}: {fact.value}</li>)}</ul><button type="button" disabled={Boolean(blocker)} aria-label={visibleLabel} data-blocker={blocker ?? undefined} onClick={async () => { globalThis.__borrowHarness.reviewAttemptCount += 1; if (globalThis.__borrowHarness.exerciseReviewStage && label === 'Review borrowing') { setReviewing(true); onStageChange?.('executing'); return; } if (planBuilder) { const route = await planBuilder(); if (route) await wallet.sendTransaction({}); } }}>{visibleLabel}</button></>; };`,
  '@/components/ProtocolPositionProvider': `export const useProtocolPositions = () => globalThis.__borrowHarness.shared;`,
  '@/components/ProtocolPositionCard': `import React from 'react'; export const ProtocolPositionNotice = ({status}) => status === 'unavailable' ? <div role="status">Positions are temporarily unavailable</div> : null;`,
  '@/components/ConfirmedPositionCards': `export const ConfirmedPositionCards = () => null;`,
  '@/components/ProtocolForm': `import React from 'react'; export const AmountField = ({label, value, onChange, tokenSelector, hint, shortcutContent, balanceContent, showMax, maxAmount, maxLabel, onMax, maxPending, constraintError, showPercentages}) => <div>{onMax && <button type="button" aria-label="Calculate 100% after gas reserve" disabled={maxPending} onClick={onMax}>Max</button>}{onMax && showPercentages && <button type="button" onClick={() => onChange("0.00018032")}>25%</button>}{constraintError && <p role="alert">{constraintError}</p>}{showMax && maxAmount && <button type="button" aria-label={maxLabel} onClick={() => onChange(maxAmount)}>Max</button>}<label>{label}<input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /></label>{hint && <p data-hint={label}>{hint}</p>}{tokenSelector}{shortcutContent}{balanceContent && <div data-capacity>{balanceContent}</div>}</div>; export const Segmented = ({options, value, onChange, ariaLabel}) => <div role="group" aria-label={ariaLabel}>{options.map((option) => <button type="button" key={option.value} aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.label}</button>)}</div>; export const TokenSelect = ({label, options, value, onChange}) => <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>{options.map((item) => <option key={item} value={item}>{item}</option>)}</select>; export const useWalletTokenBalances = () => ({ balances: globalThis.__borrowHarness.balances ?? {}, status: 'ready', refresh: async () => {} });`,
  '@/components/PriceProvider': `export const useUsdPrices = () => ({ status: 'unavailable', prices: {}, refreshing: globalThis.__borrowHarness.pricesPending ?? false }); export const useLiveMarketQuote = () => ({ quote: null, status: 'unavailable', isFresh: false });`,
  '@/lib/wallet': `export const usePrivyWallet = () => ({ ...globalThis.__borrowHarness.wallet, isEmbedded: false, wallets: [], sendTransaction: async () => { globalThis.__borrowHarness.walletRequestCount += 1; } });`,
  '@/lib/prices': `export const priceKeyForSymbol = (symbol) => ({ eth: 'ETH', weth: 'WETH', steth: 'stETH', wsteth: 'wstETH', wbtc: 'WBTC', fxusd: 'fxUSD' })[String(symbol).toLowerCase()] ?? null; export const formatUsdPrice = () => '—'; export const formatUsd = () => '—'; export const usdValueForDecimal = () => null; export const USD_PRICE_MAX_AGE_MS = 3_600_000;`,
  '@/lib/transactionState': `export const resetTransactionAmounts = () => ({deposit:'',mint:'',repay:'',withdraw:''});`,
  '@aladdindao/fx-sdk': `export const tokens = { eth: '0x0000000000000000000000000000000000000001', weth: '0x0000000000000000000000000000000000000002', stETH: '0x0000000000000000000000000000000000000003', wstETH: '0x0000000000000000000000000000000000000004', WBTC: '0x0000000000000000000000000000000000000005', usdc: '0x0000000000000000000000000000000000000006', usdt: '0x0000000000000000000000000000000000000007', fxUSD: '0x0000000000000000000000000000000000000008', fxUSDBasePool: '0x0000000000000000000000000000000000000009' };`,
};
// Exercise the real foreground/freshness hook with deterministic public reads.
mocks['@/lib/fx/borrowFunding'] = `import { positionPoolAddress } from ${JSON.stringify(resolve(src, 'lib/fx/policy.ts'))}; export { borrowFundingDisplay, formatBorrowOverviewApr, formatBorrowFundingApr, formatBorrowFundingEightHour, borrowFundingIsFresh, BORROW_FUNDING_MAX_AGE_MS, BORROW_FUNDING_PERIODS_PER_YEAR } from ${JSON.stringify(resolve(src, 'lib/fx/borrowFunding.ts'))}; export async function readPublicBorrowFundingRate(market) { globalThis.__borrowFundingReads = (globalThis.__borrowFundingReads ?? 0) + 1; if (globalThis.__borrowFundingUnavailable) throw new Error('Funding unavailable'); const ratio = globalThis.__borrowFundingRatio ?? 0n; const rate = { market, pool: positionPoolAddress(market, 'long'), ratio, netRatio: ratio, readAt: Date.now() }; if (globalThis.__borrowFundingPending) return new Promise(resolve => { globalThis.__resolveBorrowFunding = () => resolve(rate); }); return rate; }`;
// History is illustrative and independent of wallet/rate-read availability.
// This selection fixture must never contact the public funding index.
mocks['@/lib/fx/borrowFundingHistory'] = `export { averageBorrowFundingRatio, BORROW_HISTORY_MAX_INDEX_AGE_SECONDS, readBorrowFundingSnapshot } from ${JSON.stringify(resolve(src, 'lib/fx/borrowFundingHistory.ts'))}; export async function readBorrowFundingHistory(market, {range = '1Y'} = {}) { (globalThis.__historyMarkets ??= []).push(market); if (globalThis.__borrowHistoryUnavailable) throw new Error('History unavailable'); const endAt = Math.floor(Date.now() / 1000) - (globalThis.__indexLagSeconds ?? 0); const days = {'1M':30,'3M':90,'6M':180,'1Y':365,All:450}[range]; const startAt = endAt - days * 86400; const averageRatio = range === '1M' ? 35000000000000000n : 52500000000000000n; return { market, startAt, endAt, indexedAt: endAt, averageRatio, snapshots: [{timestamp:startAt,ratio:averageRatio},{timestamp:endAt,ratio:70000000000000000n}] }; }`;

// The real post-confirmation presentation imports receipt proof helpers. Keep
// their SDK metadata intact, but fail closed if this selection-only fixture
// accidentally starts an SDK read instead of using the supplied snapshots.
mocks['@aladdindao/fx-sdk'] += `
  export const BRIDGE_OFT_BY_TOKEN = ${JSON.stringify(require(sdkPackage).BRIDGE_OFT_BY_TOKEN)};
  export class FxSdk { constructor() { throw new Error('Live SDK reads are outside the borrow selection fixture'); } }
`;

async function buildHarness(styled = false): Promise<{ script: string; css: string }> {
  type BuildApi = { onResolve: (options: { filter: RegExp }, callback: (args: { path: string; resolveDir?: string }) => unknown) => void; onLoad: (options: { filter: RegExp; namespace?: string }, callback: (args: { path: string; resolveDir: string }) => unknown) => void };
  const fixtureMocks = { ...mocks };
  if (styled) {
    // Exercise the actual inputs, asset picker and price formatting at the
    // shell's normal content width, using inert balances and price snapshots.
    delete fixtureMocks['@/components/TokenIcon'];
    delete fixtureMocks['@/lib/prices'];
    fixtureMocks['@/components/ProtocolForm'] = `export { AmountField, TokenSelect, Segmented } from ${JSON.stringify(resolve(src, 'components/ProtocolForm.tsx'))};
      export const useWalletTokenBalances = () => ({ balances: globalThis.__borrowHarness.balances ?? {}, status: 'ready', refresh: async () => {} });`;
    fixtureMocks['@/components/WalletDataProvider'] = 'export const useWalletBalances = () => { throw Error("Unexpected live wallet read"); };';
    fixtureMocks['@/components/PriceProvider'] = `export const useUsdPrices = () => ({ prices: globalThis.__borrowHarness.prices ?? {}, status: globalThis.__borrowHarness.prices ? 'ready' : 'unavailable', updatedAt: Date.now(), refresh: async () => {} });
      export const useLiveMarketQuote = () => ({ quote: null, status: 'unavailable', isFresh: false });`;
    fixtureMocks['@/components/ui'] = `import React from 'react'; export const AppShell = ({children}) =>
      <div className="app-shell app-shell-tabs" data-product-ui="v2"><aside data-desktop-sidebar /><div className="app-workspace"><main className="app-content app-content-tabs">{children}</main></div></div>;`;
  }
  const result = await esbuild.build({
    entryPoints: [entry], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2020', jsx: 'automatic',
    loader: { '.tsx': 'tsx', '.ts': 'ts', ...(styled ? { '.module.css': 'local-css' } : {}) }, absWorkingDir: root,
    ...(styled ? { outdir: 'borrow-styled-fixture' } : {}),
    plugins: [{ name: 'borrow-browser-harness', setup(build: BuildApi) {
      build.onResolve({ filter: /^\.\/borrowFunding$/ }, () => ({ path: '@/lib/fx/borrowFunding', namespace: 'mock' }));
      build.onResolve({ filter: /^\.\/(oracleComparison|poolCapacity)$/ }, args => ({ path: args.path, namespace: 'mock' }));
      // The single-file entry avoids crawling every unused icon in the ESM barrel.
      build.onResolve({ filter: /^lucide-react$/ }, () => ({ path: require.resolve('lucide-react', { paths: [resolve(root, 'apps/mini-app')] }) }));
      build.onResolve({ filter: /^next\/(link|navigation)$/ }, (args: { path: string }) => ({ path: args.path, namespace: 'mock' }));
      build.onResolve({ filter: /^@\// }, (args: { path: string }) => {
        if (fixtureMocks[args.path]) return { path: args.path, namespace: 'mock' };
        const candidate = resolve(src, args.path.slice(2));
        if (args.path.endsWith('.module.css')) return { path: candidate, ...(styled ? {} : { namespace: 'empty-css' }) };
        if (existsSync(candidate)) return { path: candidate };
        for (const extension of ['.tsx', '.ts']) if (existsSync(`${candidate}${extension}`)) return { path: `${candidate}${extension}` };
        return { path: candidate };
      });
      build.onResolve({ filter: /^@aladdindao\/fx-sdk$/ }, () => ({ path: '@aladdindao/fx-sdk', namespace: 'mock' }));
      build.onResolve({ filter: /^\.\/(directPositionDiscovery|canonicalPositionReader)$/ }, (args: { path: string }) => ({ path: args.path, namespace: 'position-read-mock' }));
      build.onLoad({ filter: /.*/, namespace: 'position-read-mock' }, (args: { path: string }) => ({ contents: args.path === './directPositionDiscovery' ? 'export const discoverDirectWalletPositionIds = async () => []; export const readDirectWalletPositionCount = async () => 0n; export const readDirectWalletPositionCounts = ({ groups }) => groups.map(() => Promise.resolve(0n));' : 'export const readCanonicalPositionContext = async () => ({}); export const readCanonicalPositionInfo = async () => ({});', loader: 'js' }));
      build.onLoad({ filter: /.*/, namespace: 'mock' }, (args: { path: string }) => ({ contents: fixtureMocks[args.path], loader: 'tsx', resolveDir: resolve(root, 'apps/mini-app') }));
      build.onResolve({ filter: /\.module\.css$/ }, (args: { path: string; resolveDir?: string }) => ({ path: resolve(args.resolveDir ?? root, args.path), ...(styled ? {} : { namespace: 'empty-css' }) }));
      build.onLoad({ filter: /.*/, namespace: 'empty-css' }, () => ({ contents: 'export default {};', loader: 'js' }));
    } }],
  });
  let css = result.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? '';
  if (styled) {
    const appRequire = createRequire(resolve(root, 'apps/mini-app/package.json'));
    const globals = await appRequire('postcss')([appRequire('@tailwindcss/postcss')()])
      .process(readFileSync(resolve(src, 'app/globals.css'), 'utf8'), { from: resolve(src, 'app/globals.css') });
    const font = readFileSync(resolve(root, 'apps/mini-app/e2e/harness/assets/inter-latin.woff2')).toString('base64');
    const shell = readFileSync(resolve(src, 'app/product-shell.css'), 'utf8');
    css = `${globals.css}\n${shell}\n${css}\n@font-face{font-family:BorrowFixtureInter;src:url(data:font/woff2;base64,${font});font-weight:100 900}:root{--font-sans:BorrowFixtureInter}body{font-family:BorrowFixtureInter,system-ui,sans-serif}`;
  }
  return { script: (result.outputFiles.find(file => file.path.endsWith('.js')) ?? result.outputFiles[0]).text, css };
}

test.beforeEach(async ({ page }) => { page.on('pageerror', error => console.error(error.message, error.stack?.split('\n').slice(0, 5).join('\n'))); });
let bundle = '';
test.beforeAll(async () => { bundle = (await buildHarness()).script; });

let styledBundle: Awaited<ReturnType<typeof buildHarness>>;
async function styledWorkspace(page: import('@playwright/test').Page) {
  styledBundle ??= await buildHarness(true);
  await page.route('https://borrow.test/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (/^\/(token|chain)-icons\/[\w-]+\.(svg|png)$/.test(path)) {
      return route.fulfill({ path: resolve(root, 'apps/mini-app/public', path.slice(1)) });
    }
    if (path === '/borrow') return route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>' });
    return route.abort();
  });
  return async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await page.goto('https://borrow.test/borrow');
    await page.addStyleTag({ content: styledBundle.css });
    await page.addScriptTag({ content: styledBundle.script });
    await expect(page.getByRole('textbox', { name: 'Collateral in ETH', exact: true })).toBeEnabled();
  };
}

async function expectRiskFacts(risk: Locator, current: string, poolMax = '85.5%') {
  await expect(risk.locator('dt')).toHaveText(['Current LTV', 'Pool max LTV']);
  await expect(risk.locator('dd')).toHaveText([current, poolMax]);
}

async function expectDisabledPresets(group: Locator) {
  await expect(group).toBeVisible();
  await expect(group.getByRole('button')).toHaveCount(4);
  await expect(group.getByRole('button', { disabled: true })).toHaveCount(4);
}

type BorrowHarnessControl = {
  wallet: { ready: boolean; authenticated: boolean; address?: string; chainId: number; connectionVersion: number };
  shared: { walletAddress: string | null; positions: object[]; status: string; failedGroups: Array<{ market: string; side: string; reason: unknown }>; lastVerifiedAt: number | null; [key: string]: unknown };
  balances?: Record<string, { status: string; amount: string }>;
  prices?: Record<string, number>;
  pricesPending?: boolean;
  plannerCount: number;
  walletRequestCount: number;
  reviewAttemptCount: number;
  exerciseReviewStage: boolean;
  rerender?: () => void;
};

async function mount(page: import('@playwright/test').Page, { limitUnavailable = false, limitPending = false, limitInvalid = false, fundingUnavailable = false, fundingPending = false, fundingRatio = 0n } = {}) {
  await page.setContent('<div id="root"></div>');
  await page.evaluate(options => Object.assign(window, { __borrowLimitUnavailable: options.limitUnavailable, __borrowLimitPending: options.limitPending, __borrowLimitInvalid: options.limitInvalid, __borrowFundingUnavailable: options.fundingUnavailable, __borrowFundingPending: options.fundingPending, __borrowFundingRatio: options.fundingRatio }), { limitUnavailable, limitPending, limitInvalid, fundingUnavailable, fundingPending, fundingRatio });
  await page.addScriptTag({ content: bundle });
  await expect(page.locator('html[data-harness-ready="true"]')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Borrow', exact: true })).toBeVisible();
}

test('Borrow native Max starts on demand, clears oversized cold input, and preserves later percentage edits', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => {
    globalThis.__borrowHarness.balances = { ETH: { status: 'ready', amount: '0.00072128' } };
    globalThis.__borrowHarness.maxRequests = [];
    globalThis.__borrowHarness.rerender?.();
  });
  const collateral = page.getByRole('textbox', { name: 'Collateral', exact: true });
  const max = page.getByRole('button', { name: 'Calculate 100% after gas reserve' });
  await collateral.fill('1');
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => globalThis.__borrowHarness.maxRequests?.length)).toBe(0);
  await max.click();
  await expect.poll(() => page.evaluate(() => globalThis.__borrowHarness.maxRequests?.length)).toBe(1);
  await expect(collateral).toHaveValue('');
  await expect(max).toBeDisabled();
  await page.evaluate(() => globalThis.__borrowHarness.maxRequests?.[0].reject(new Error('current gas estimate is unavailable')));
  await expect(collateral).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveText('Current gas fees are unavailable. Try again shortly.');
  await max.click();
  await expect.poll(() => page.evaluate(() => globalThis.__borrowHarness.maxRequests?.length)).toBe(2);
  await page.getByRole('button', { name: '25%', exact: true }).click();
  await page.evaluate(() => globalThis.__borrowHarness.maxRequests?.[1].resolve(600_000_000_000_000n));
  await expect(collateral).toHaveValue('0.00018032');
  await max.click();
  await expect(collateral).toHaveValue('0.0006');
  expect(await page.evaluate(() => globalThis.__borrowHarness.maxRequests?.length)).toBe(2);
});

async function changeSnapshot(page: import('@playwright/test').Page, update: (harness: BorrowHarnessControl) => void) {
  await page.evaluate((callbackSource) => {
    const harness = (window as Window & { __borrowHarness: BorrowHarnessControl }).__borrowHarness;
    (0, eval)(`(${callbackSource})(globalThis.__borrowHarness)`);
    harness.rerender?.();
  }, update.toString());
}

test('collateral sensitivity illustrates entered amounts without changing borrowing intent', async ({ page }) => {
  await mount(page);
  // A new ETH deposit is an input estimate. Existing positions use stETH accounting.
  await changeSnapshot(page, harness => { harness.prices = { ETH: 2400, stETH: 2000, fxUSD: 1 }; });
  const sensitivity = page.getByRole('region', { name: 'Collateral sensitivity', exact: true });
  const details = page.getByRole('group', { name: 'Borrow details', exact: true });
  await expect(details.getByRole('button', { name: 'Market', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await details.getByRole('button', { name: 'Risk', exact: true }).click();
  await expect(sensitivity).toHaveCount(0);
  await expect(sensitivity.getByRole('slider')).toHaveCount(0);
  await page.getByLabel('Collateral', { exact: true }).fill('1');
  await page.getByLabel('fxUSD to borrow', { exact: true }).fill('1200');
  await expect(sensitivity.getByText('50.00%', { exact: true })).toBeVisible();
  const slider = sensitivity.getByRole('slider', { name: 'Illustrated collateral value change' });
  await slider.fill('-20');
  await expect(sensitivity.getByText('62.50%', { exact: true })).toBeVisible();
  await expect(slider).toHaveAttribute('aria-valuetext', /−20% collateral value, 62.50% loan-to-value/);
  await expect(page.getByLabel('Collateral', { exact: true })).toHaveValue('1');
  await expect(page.getByLabel('fxUSD to borrow', { exact: true })).toHaveValue('1200');
  await page.getByLabel('fxUSD to borrow', { exact: true }).fill('');
  await expect(sensitivity).toHaveCount(0);
  await expect(sensitivity.getByRole('slider')).toHaveCount(0);
});

test('same-wallet disappearance removes the selected position and review action', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await expect(page.getByText('ETH position #17')).toBeVisible();
  await page.getByRole('button', { name: 'Borrow more' }).click();
  await expect(page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ })).toBeVisible();

  await changeSnapshot(page, (harness) => {
    harness.shared = { ...harness.shared, positions: [], status: 'ready', failedGroups: [], lastVerifiedAt: Date.now() };
  });
  await expect(page.getByText('ETH position #17')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ })).toHaveCount(0);
  const counters = await page.evaluate(() => {
    const h = (window as Window & { __borrowHarness: BorrowHarnessControl }).__borrowHarness;
    return { planners: h.plannerCount, walletRequests: h.walletRequestCount };
  });
  expect(counters).toEqual({ planners: 0, walletRequests: 0 });
});

test('position and funding chart PNGs still download when the brand font fails', async ({ page }) => {
  const open = await styledWorkspace(page);
  await page.route('**/fonts/manrope-variable.woff2', route => route.abort());
  await open(393, 852);
  await page.getByRole('button', { name: 'Your positions', exact: true }).click();
  await page.getByRole('button', { name: 'Share ETH borrow position' }).click();
  const sheet = page.getByRole('dialog', { name: 'Share position' });
  const preview = sheet.getByRole('img');
  await expect(preview).toHaveAttribute('data-ready', 'true');
  const [file] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: 'Download PNG' }).click()]);
  const pixels = await preview.evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL('image/png').split(',')[1]);
  expect(readFileSync((await file.path())!)).toEqual(Buffer.from(pixels, 'base64'));
  await sheet.getByRole('button', { name: 'Close share preview' }).click();
  await page.getByRole('button', { name: 'Back to Borrow', exact: true }).click();
  const chart = await downloadChart(page.getByRole('region', { name: 'ETH borrow funding history' }));
  expect(chart.name).toMatch(/borrow-eth-funding-apr-1y-.*\.png$/);
});

test('borrowing position share uses the card LTV and keeps its manager separate', async ({ page }, info) => {
  const open = await styledWorkspace(page);
  const stickerRequests: string[] = [];
  await page.route('**/brand/*.webp', route => {
    stickerRequests.push(route.request().url());
    return route.abort();
  });
  await page.route('**/fonts/manrope-variable.woff2', route => route.fulfill({ path: resolve(root, 'apps/mini-app/public/fonts/manrope-variable.woff2') }));
  await open(393, 852);
  await changeSnapshot(page, h => { h.prices = { ETH: 2400, stETH: 2400, fxUSD: 0.99 }; });
  await page.getByRole('button', { name: 'Your positions', exact: true }).click();
  const share = page.getByRole('button', { name: 'Share ETH borrow position' });
  await share.click();
  const sheet = page.getByRole('dialog', { name: 'Share position' });
  const preview = sheet.getByRole('img');
  await expect(preview).toHaveAccessibleName(/ETH Borrow.*Loan-to-value ≈ 2\.08%.*Collateral asset stETH/);
  await expect(preview).not.toHaveAccessibleName(/Collateral amount|0x|#17|Estimated PnL|\bUTC\b|\bfees\b|\d{4}-\d{2}-\d{2}/i);
  const download = sheet.getByRole('button', { name: 'Download PNG' });
  const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
  await expect(sheet.getByRole('combobox')).toHaveCount(0);
  await expect(sheet).not.toContainText(/artwork|style|meme/i);
  await expect(preview).not.toHaveAccessibleName(/artwork/i);
  expect(file.suggestedFilename()).toMatch(/^fxaeon-eth-borrow-[\d-]+-classic\.png$/);
  const classic = info.outputPath(file.suggestedFilename());
  await file.saveAs(classic);
  const previewPng = () => preview.evaluate(el => (el as HTMLCanvasElement).toDataURL('image/png').split(',')[1]);
  expect(readFileSync(classic).equals(Buffer.from(await previewPng(), 'base64'))).toBe(true);
  await sheet.screenshot({ path: info.outputPath('ETH-borrow-phone.png') });
  await sheet.getByRole('checkbox', { name: 'Include collateral amount' }).check();
  await expect(preview).toHaveAccessibleName(/Collateral amount 2 stETH/);
  await expect(download).toBeEnabled();
  expect(stickerRequests).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(share).toBeFocused();
  await page.getByRole('button', { name: 'Manage ETH position #17' }).click();
  await expect(page.getByRole('button', { name: 'Close position manager' })).toBeVisible();
  expect(await page.evaluate(() => globalThis.__borrowHarness.plannerCount)).toBe(0);
});

test('positions return to the Borrow workspace without opening a manager or planning a transaction', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Your positions', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Positions', exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: /^Manage ETH position #/ })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Borrow', exact: true }).click();
  await expect(page.getByLabel('Collateral', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Borrow fxUSD / ETH', exact: true })).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.__borrowHarness.plannerCount)).toBe(0);
});

test('collateral and debt show dollar equivalents without guessing missing or stale values', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => { harness.prices = { ETH: 2400, fxUSD: 0.99 }; });
  await page.getByRole('button', { name: 'Your positions' }).click();
  const card = page.getByRole('button', { name: 'Manage ETH position #17', exact: true });
  await expect(card.getByText('100 fxUSD', { exact: true })).toBeVisible();
  await expect(card.locator('details, summary')).toHaveCount(0);
  await expect(card).toContainText('≈ $99.00');
  await expect(card).toContainText('2 stETH');
  await expect(card).toContainText('≈ $4,800.00');
  await card.click();
  const manager = page.getByRole('dialog', { name: 'ETH position #17', exact: true });
  await expect(manager.locator('summary')).toContainText('≈ $99.00');
  await manager.locator('summary').click();
  await expect(manager.locator('dl')).toContainText('2 stETH≈ $4,800.00');

  // Only the unavailable price is withheld; the token amounts remain readable.
  await changeSnapshot(page, (harness) => { harness.prices = { fxUSD: 0.99 }; });
  await expect(manager.getByLabel('Collateral value unavailable', { exact: true })).toHaveText('');
  await expect(manager.locator('summary')).toContainText('≈ $99.00');
  await expect(manager.locator('dl')).toContainText('2 stETH');

  // A failed position read cannot turn retained balances into a fresh valuation.
  await changeSnapshot(page, (harness) => {
    harness.prices = { ETH: 2400, fxUSD: 0.99 };
    harness.shared = { ...harness.shared, status: 'partial', failedGroups: [{ market: 'ETH', side: 'long', reason: 'read timeout' }] };
  });
  await expect(manager.locator('summary').getByLabel('Debt value unavailable', { exact: true })).toHaveText('');
  await expect(manager.locator('dl').getByLabel('Debt value unavailable', { exact: true })).toHaveText('');
  await expect(manager.getByLabel('Collateral value unavailable', { exact: true })).toHaveText('');
  await expect(manager.locator('summary')).not.toContainText('$0.00');
  expect(await page.evaluate(() => globalThis.__borrowHarness.walletRequestCount)).toBe(0);
});

test('borrowing cards reveal complete first prices together and keep cached information during refresh', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => { harness.pricesPending = true; harness.prices = { ETH: 2400 }; });
  await page.getByRole('button', { name: 'Your positions' }).click();
  const loading = page.getByRole('status', { name: 'Loading borrowing position', exact: true });
  const card = page.getByRole('button', { name: 'Manage ETH position #17', exact: true });
  await expect(loading).toHaveAttribute('aria-busy', 'true');
  await expect(card).toHaveCount(0);
  await expect(page.getByLabel('Debt value unavailable', { exact: true })).toHaveCount(0);
  await changeSnapshot(page, (harness) => { harness.prices = { ETH: 2400, fxUSD: 1 }; });
  await expect(card).toContainText('≈ $100.00');
  await expect(card).toContainText('≈ $4,800.00');
  await expect(loading).toHaveCount(0);
  // The in-flight refresh doesn't blank a complete, verified view.
  await changeSnapshot(page, (harness) => { harness.pricesPending = false; });
  await changeSnapshot(page, (harness) => { harness.pricesPending = true; });
  await expect(card).toBeVisible();
  await expect(loading).toHaveCount(0);
});

test('a failed first price read clears the skeleton and leaves unknown values blank', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => { harness.pricesPending = true; harness.prices = {}; });
  await page.getByRole('button', { name: 'Your positions' }).click();
  await expect(page.getByRole('status', { name: 'Loading borrowing position', exact: true })).toHaveAttribute('aria-busy', 'true');
  await changeSnapshot(page, (harness) => { harness.pricesPending = false; });
  const card = page.getByRole('button', { name: 'Manage ETH position #17', exact: true });
  await expect(card.getByText('100 fxUSD', { exact: true })).toBeVisible();
  await expect(card.locator('details, summary')).toHaveCount(0);
  await expect(card.getByLabel('Debt value unavailable', { exact: true })).toHaveText('');
  await expect(card).not.toContainText('$0.00');
});

test('new-position planning remains available while existing-position discovery is unavailable', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => {
    harness.shared = {
      ...harness.shared,
      positions: [],
      status: 'unavailable',
      failedGroups: [{ market: 'ETH', side: 'long', reason: 'read timeout' }],
      lastVerifiedAt: null,
    };
  });
  const workspace = page.getByTestId('borrow-workspace-card');
  const unavailable = page.getByRole('status', { name: 'Borrowing positions unavailable' });
  await expect(unavailable).toHaveCount(0);
  await workspace.getByLabel('Collateral', { exact: true }).fill('1');
  await workspace.getByLabel('fxUSD to borrow').fill('10');
  await workspace.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ }).click();
  const counters = await page.evaluate(() => {
    const h = (window as Window & { __borrowHarness: BorrowHarnessControl }).__borrowHarness;
    return { planners: h.plannerCount, walletRequests: h.walletRequestCount };
  });
  expect(counters).toEqual({ planners: 1, walletRequests: 1 });
  await page.getByRole('button', { name: 'Your positions', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Your borrowing positions' }).getByRole('status', { name: 'Borrowing positions unavailable' })).toHaveAttribute('aria-busy', 'false');
});

test('mounted Borrow page prevents review planning and wallet requests when selection becomes stale', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await expect(page.getByText('ETH position #17')).toBeVisible();
  await page.getByRole('button', { name: 'Borrow more' }).click();
  await expect(page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ })).toBeVisible();
  await page.getByLabel('Additional fxUSD to borrow').fill('10');
  const review = page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ });
  await expect(review).toBeVisible();
  await review.click();
  const freshCounters = await page.evaluate(() => {
    const h = (window as Window & { __borrowHarness: BorrowHarnessControl }).__borrowHarness;
    return { attempts: h.reviewAttemptCount, planners: h.plannerCount, walletRequests: h.walletRequestCount };
  });
  expect(freshCounters).toEqual({ attempts: 1, planners: 1, walletRequests: 1 });

  await changeSnapshot(page, (harness) => { harness.shared = { ...harness.shared, status: 'partial', failedGroups: [{ market: 'ETH', side: 'long', reason: 'read timeout' }] }; });
  await review.click();
  const counters = await page.evaluate(() => {
    const h = (window as Window & { __borrowHarness: BorrowHarnessControl }).__borrowHarness;
    return { attempts: h.reviewAttemptCount, planners: h.plannerCount, walletRequests: h.walletRequestCount };
  });
  expect(counters).toEqual({ attempts: 2, planners: 1, walletRequests: 1 });
});

test('mounted Borrow page removes a selection when its provider snapshot changes accounts', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await expect(page.getByText('ETH position #17')).toBeVisible();
  await changeSnapshot(page, (harness) => {
    harness.wallet = { ...harness.wallet, address: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', connectionVersion: 2 };
  });
  await expect(page.getByText('ETH position #17')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'fxUSD to borrow', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Collateral', exact: true })).toBeVisible();
  const counters = await page.evaluate(() => {
    const h = (window as Window & { __borrowHarness: BorrowHarnessControl }).__borrowHarness;
    return { planners: h.plannerCount, walletRequests: h.walletRequestCount };
  });
  expect(counters).toEqual({ planners: 0, walletRequests: 0 });
});


test('one collateral picker plans both ETH and BTC with collateral above borrowing', async ({ page }) => {
  await mount(page);
  await expect(page.getByRole('group', { name: 'Collateral market' })).toHaveCount(0);
  // The borrowing limit is computed from collateral, so collateral is asked for first.
  const fields = page.getByRole('textbox');
  await expect(fields.nth(0)).toHaveAttribute('aria-label', 'Collateral');
  await expect(fields.nth(1)).toHaveAttribute('aria-label', 'fxUSD to borrow');
  const picker = page.getByLabel('Collateral asset');
  await expect(picker.locator('option[value="WBTC"]')).toHaveCount(1);
  for (const [asset, market] of [['WBTC', 'BTC'], ['ETH', 'ETH']]) {
    await picker.selectOption(asset);
    await page.getByLabel('fxUSD to borrow').fill('10');
    await page.getByLabel('Collateral', { exact: true }).fill('1');
    await page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ }).click();
    const plan = await page.evaluate(() => (globalThis as typeof globalThis & { __borrowHarness: { lastPlan: { market: string; depositTokenAddress: string } } }).__borrowHarness.lastPlan);
    expect(plan.market).toBe(market);
    expect(plan.depositTokenAddress).toBe(asset === 'WBTC' ? '0x0000000000000000000000000000000000000005' : '0x0000000000000000000000000000000000000001');
  }
});

test('existing ETH-long management keeps review and Edit in the same dialog', async ({ page }) => {
  await mount(page);
  await page.setViewportSize({ width: 393, height: 852 });
  const borrowOverview = page.getByRole('region', { name: 'fxUSD borrowing overview', exact: true });
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await expect(page.getByText('ETH position #17')).toBeVisible();
  await expect(borrowOverview).toHaveCount(0);
  await page.getByRole('button', { name: 'Borrow more' }).click();
  await page.getByLabel('Additional fxUSD to borrow').fill('1');
  await page.evaluate(() => {
    const harness = (window as Window & { __borrowHarness: BorrowHarnessControl }).__borrowHarness;
    harness.exerciseReviewStage = true;
  });

  await page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ }).click();
  const review = page.getByRole('region', { name: 'Existing position borrow review' });
  await expect(review).toBeVisible();
  await expect(review).toContainText('Update collateral position');
  await expect(review).toContainText('ETH long · existing position #17');
  await expect(borrowOverview).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Manage collateral position', exact: true })).toHaveCount(0);
  await expect(review.getByRole('button', { name: 'Confirm borrowing', exact: true })).toBeVisible();

  await review.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(borrowOverview).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Manage collateral position', exact: true })).toBeVisible();
  await expect(page.getByLabel('Additional fxUSD to borrow')).toHaveValue('1');
});

test('account changes preserve the active parent-page review until Edit', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await page.getByRole('button', { name: 'Borrow more' }).click();
  await page.getByLabel('Additional fxUSD to borrow').fill('80');
  await page.evaluate(() => {
    const harness = (window as Window & { __borrowHarness: BorrowHarnessControl }).__borrowHarness;
    harness.exerciseReviewStage = true;
  });
  await page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ }).click();
  const review = page.getByRole('region', { name: 'Existing position borrow review' });
  await expect(review).toBeVisible();

  await changeSnapshot(page, (harness) => {
    const accountB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    harness.wallet = { ...harness.wallet, address: accountB, connectionVersion: harness.wallet.connectionVersion + 1 };
    harness.shared = { ...harness.shared, walletAddress: accountB, positions: [] };
  });
  await expect(review).toBeVisible();
  await expect(review.getByRole('button', { name: 'Confirm borrowing' })).toBeVisible();

  await review.getByRole('button', { name: 'Complete borrowing' }).click();
  await expect(review).toBeVisible();

  await review.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Collateral', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('fxUSD to borrow')).toHaveValue('');
  await expect(page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ })).toBeVisible();
});


test('optional collateral treats blank and exact zero equally without skipping positive amount checks', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await page.getByRole('button', { name: 'Borrow more' }).click();
  await page.getByRole('button', { name: 'Add collateral and borrow together' }).click();
  await page.getByLabel('Additional fxUSD to borrow').fill('10');
  const deposit = page.getByLabel('Collateral to add');
  const review = page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ });
  for (const balance of ['0', '5']) {
    await changeSnapshot(page, (harness) => { harness.balances = { ETH: { status: 'ready', amount: '0' } }; });
    if (balance === '5') await changeSnapshot(page, (harness) => { harness.balances = { ETH: { status: 'ready', amount: '5' } }; });
    for (const amount of ['', '0', '0.000000000000000000']) {
      await deposit.fill(amount);
      await expect(review).toBeEnabled();
      await review.click();
      const planned = await page.evaluate(() => {
        const h = globalThis as typeof globalThis & { __borrowHarness: { lastPlan: { depositAmount: bigint; mintAmount: bigint } } };
        return { deposit: h.__borrowHarness.lastPlan.depositAmount.toString(), borrow: h.__borrowHarness.lastPlan.mintAmount.toString() };
      });
      expect(planned).toEqual({ deposit: '0', borrow: '10000000000000000000' });
    }
  }
  for (const [amount, reason] of [['-1', 'Enter a valid amount'], ['0.0000000000000000001', 'Enter a valid amount'], ['1.2.3', 'Enter a valid amount'], ['6', 'Insufficient ETH']]) {
    await deposit.fill(amount);
    await expect(review).toBeDisabled();
    await expect(review).toHaveAttribute('data-blocker', reason);
  }
  await deposit.fill('1');
  await expect(review).toBeEnabled();
  await changeSnapshot(page, (harness) => { harness.balances = { ETH: { status: 'ready', amount: '0' } }; });
  await expect(review).toBeDisabled();
  await expect(review).toHaveAttribute('data-blocker', 'Review borrowing');
  await deposit.fill('0');
  await page.getByLabel('Additional fxUSD to borrow').fill('0');
  await expect(review).toBeDisabled();
  await expect(review).toHaveAttribute('data-blocker', 'Enter an amount');
});

test('adding collateral alone stays blocked for an empty wallet', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await page.getByRole('group', { name: 'Manage collateral position' }).getByRole('button', { name: 'Add collateral', exact: true }).click();
  // Collateral is the only amount here, so it is never optional.
  await expect(page.getByLabel('Additional fxUSD to borrow')).toHaveCount(0);
  await changeSnapshot(page, (harness) => { harness.balances = { ETH: { status: 'ready', amount: '0' } }; });
  const review = page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ });
  await expect(review).toBeDisabled();
  await expect(review).toHaveAttribute('data-blocker', 'Review borrowing');
});

test('borrowing limits round toward safety: room rounds down, minimums and loan-to-value round up', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => { harness.prices = { ETH: 2400, fxUSD: 1 }; });
  const borrow = page.getByLabel('fxUSD to borrow', { exact: true });
  const review = page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ });
  await expect(page.locator('[data-capacity]').getByRole('status', { name: 'Borrow capacity' })).toHaveCount(1);
  await page.getByLabel('Collateral', { exact: true }).fill('0.5');
  // $1,200 of collateral under the fixture's 85.5% pool maximum, less FxAeon's 2% margin: exactly 1,005.48 fxUSD.
  await expect(page.locator('[data-capacity]')).toHaveText('Max: 1,005.48 fxUSD');
  await borrow.fill('1005.49');
  await expect(review).toHaveAttribute('data-blocker', 'Borrow at most 1,005.48 fxUSD');
  // The pool minimum is 31.3344 fxUSD: a floor rounds up, so the figure shown is always enough.
  await borrow.fill('1');
  await expect(review).toHaveAttribute('data-blocker', 'Borrow at least 31.34 fxUSD');
  await borrow.fill('31.34');
  await expect(review).toBeEnabled();
  // 800 of 1,200 is 66.66…%: the display states an upper bound, while the limit keeps its exact basis points.
  await borrow.fill('800');
  const meter = page.getByRole('meter', { name: 'Loan-to-value against the pool maximum' });
  await expect(meter).toHaveAttribute('aria-valuetext', '≤ 66.67% of a 85.5% limit');
  await expect(meter).toHaveAttribute('aria-valuemax', '85.5');
  // No starting collateral means no prior ratio, rather than a fabricated zero LTV.
  await expectRiskFacts(page.getByRole('region', { name: 'Position risk' }), '≤ 66.67%');
});

test('disconnected new borrow calculates live capacity and LTV without zero-balance warnings or execution', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => {
    harness.wallet = { ready: true, authenticated: false, chainId: 1, connectionVersion: 2 };
    harness.shared = { ...harness.shared, walletAddress: null, positions: [], status: 'idle', failedGroups: [] };
    harness.balances = undefined;
    harness.prices = { ETH: 2400, fxUSD: 1 };
  });

  await page.getByLabel('Collateral', { exact: true }).fill('0.5');
  await expect(page.locator('[data-capacity]')).toHaveText('Max: 1,005.48 fxUSD');
  await page.getByLabel('fxUSD to borrow', { exact: true }).fill('800');
  const meter = page.getByRole('meter', { name: 'Loan-to-value against the pool maximum' });
  await expect(meter).toHaveAttribute('aria-valuetext', '≤ 66.67% of a 85.5% limit');
  await expectRiskFacts(page.getByRole('region', { name: 'Position risk' }), '≤ 66.67%');
  await expect(page.getByRole('link', { name: 'Receive ETH' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => ({ planners: globalThis.__borrowHarness.plannerCount, walletRequests: globalThis.__borrowHarness.walletRequestCount })))
    .toEqual({ planners: 0, walletRequests: 0 });
});

for (const width of [320, 393, 1280]) test(`Borrow limit failure and recovery keep the editor anchored at ${width}px`, async ({ page }, info) => {
  await page.addInitScript(() => Object.assign(window, { __borrowLimitPending: true }));
  const open = await styledWorkspace(page);
  await open(width, 900);
  const form = page.getByTestId('borrow-workspace-card');
  const collateral = form.getByRole('textbox', { name: 'Collateral in ETH', exact: true });
  const debt = form.getByRole('textbox', { name: 'fxUSD to borrow in fxUSD', exact: true });
  const risk = form.getByRole('region', { name: 'Position risk' });
  const submit = form.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ });
  await collateral.fill('0.5');
  await debt.fill('800');
  const record = trackFormLandmarks(page, info, {
    collateral, debt, presets: form.getByRole('group', { name: 'Target loan-to-value' }), risk, submit,
  });
  await expect(risk.getByRole('status', { name: 'Loading pool limit' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await record('loading');
  await page.evaluate(() => (window as unknown as { __rejectBorrowLimit: (error: Error) => void }).__rejectBorrowLimit(new Error('Pool read unavailable')));
  await expect(risk.getByRole('status', { name: 'Pool limit unavailable' })).toBeVisible();
  await record('failed');
  await risk.getByRole('button', { name: 'Retry borrowing limit' }).press('Enter');
  await expect(risk.getByRole('status', { name: 'Loading pool limit' })).toBeVisible();
  await record('retry');
  await page.evaluate(() => {
    const fixture = window as unknown as { __resolveBorrowLimit: (range: object) => void };
    fixture.__resolveBorrowLimit({ min: 25600000000000000n, max: 855000000000000000n, source: 'live' });
  });
  await expect(risk).toContainText('85.5%');
  await record('recovered');
  await expect(collateral).toHaveValue('0.5');
  await expect(debt).toHaveValue('800');
  await expect(submit).toBeEnabled();
  expect(await page.evaluate(() => globalThis.__borrowHarness.plannerCount)).toBe(0);
});

test('failed pool reads publish no guessed maximum and retry recovers after workspace navigation', async ({ page }) => {
  await mount(page, { limitUnavailable: true });
  await changeSnapshot(page, harness => { harness.prices = { ETH: 2378.088360665706, fxUSD: 1 }; });
  await page.getByLabel('Collateral', { exact: true }).fill('1');
  const borrow = page.getByLabel('fxUSD to borrow', { exact: true });
  await borrow.fill('1');
  await expect(page.locator('[data-capacity]').getByRole('status', { name: 'Borrow capacity' })).toHaveCount(1);
  const risk = page.getByRole('region', { name: 'Position risk' });
  await expectRiskFacts(risk, '≤ 0.05%', '');
  await expect(risk.getByRole('status', { name: 'Pool limit unavailable' })).toHaveClass(/missing-value-unavailable/);
  await expectDisabledPresets(page.getByRole('group', { name: 'Target loan-to-value' }));
  await expect(page.getByRole('meter')).toHaveCount(0);
  // Manual input can still reach the authoritative SDK review; an old pool
  // minimum must not reject it before that review runs.
  await expect(page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ })).toBeEnabled();
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: 'New position', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry borrowing limit' })).toBeEnabled();
  await page.evaluate(() => Object.assign(window, { __borrowLimitUnavailable: false }));
  await page.getByRole('button', { name: 'Retry borrowing limit' }).click();
  await expect(page.getByRole('button', { name: 'Retry borrowing limit' })).toHaveCount(0);
  await page.getByLabel('Collateral', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Use borrowing maximum' }).click();
  const preset = await borrow.inputValue();
  expect(preset).toMatch(/^\d+\.\d{1,6}$/);
  await page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ }).click();
  // The visible preset itself, without hidden extra precision, is planned.
  expect(await page.evaluate(() => {
    const harness = (window as unknown as { __borrowHarness: { lastPlan: { mintAmount: bigint } } }).__borrowHarness;
    return harness.lastPlan.mintAmount.toString();
  })).toBe(BigInt(preset.replace('.', '').padEnd(preset.split('.')[0].length + 18, '0')).toString());
});

test('a live range with a one-hundred-percent ceiling is rejected instead of becoming a maximum', async ({ page }) => {
  await mount(page, { limitInvalid: true });
  await changeSnapshot(page, harness => { harness.prices = { ETH: 2400, fxUSD: 1 }; });
  await page.getByLabel('Collateral', { exact: true }).fill('1');
  await expect(page.locator('[data-capacity]').getByRole('status', { name: 'Borrow capacity' })).toHaveCount(1);
  await expectDisabledPresets(page.getByRole('group', { name: 'Target loan-to-value' }));
  await expect(page.getByRole('button', { name: 'Retry borrowing limit' })).toBeEnabled();
});

test('an unavailable limit does not guess withdrawals or block repayment and collateral additions', async ({ page }) => {
  await mount(page, { limitUnavailable: true });
  await changeSnapshot(page, harness => { harness.prices = { ETH: 2400, fxUSD: 1 }; });
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  const actions = page.getByRole('group', { name: 'Manage collateral position' });
  await actions.getByRole('button', { name: 'Withdraw collateral', exact: true }).click();
  await page.getByLabel('Collateral to withdraw', { exact: true }).fill('1.96');
  await expect(page.locator('[data-hint="Collateral to withdraw"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Review position changes' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Retry borrowing limit' })).toBeEnabled();
  await actions.getByRole('button', { name: 'Repay debt', exact: true }).click();
  await page.getByLabel('Repay amount', { exact: true }).fill('1');
  await expect(page.getByRole('button', { name: 'Review repayment' })).toBeEnabled();
  await actions.getByRole('button', { name: 'Add collateral', exact: true }).click();
  await page.getByLabel('Collateral to add', { exact: true }).fill('0.1');
  await expect(page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ })).toBeEnabled();
});

test('a late pool read cannot publish the previous market limit', async ({ page }) => {
  await mount(page, { limitPending: true });
  await changeSnapshot(page, harness => { harness.prices = { ETH: 2400, WBTC: 100000, fxUSD: 1 }; });
  const poolLimit = page.getByRole('region', { name: 'Position risk' }).locator('dl > div').filter({ hasText: 'Pool max' });
  await expect(poolLimit.getByRole('status', { name: 'Loading pool limit' })).toBeAttached();
  await page.evaluate(() => Object.assign(window, { __borrowLimitPending: false, __borrowLimitUnavailable: true }));
  await page.getByLabel('Collateral asset', { exact: true }).selectOption('WBTC');
  await expect(page.getByRole('button', { name: 'Retry borrowing limit' })).toBeVisible();
  await page.evaluate(() => {
    const resolve = (window as unknown as { __resolveBorrowLimit: (range: object) => void }).__resolveBorrowLimit;
    resolve({ min: 25600000000000000n, max: 855000000000000000n, source: 'live' });
  });
  await page.getByLabel('Collateral', { exact: true }).fill('1');
  await expect(page.locator('[data-capacity]').getByRole('status', { name: 'Borrow capacity' })).toHaveCount(1);
  await expectDisabledPresets(page.getByRole('group', { name: 'Target loan-to-value' }));
  await page.getByLabel('fxUSD to borrow', { exact: true }).fill('1000');
  const risk = page.getByRole('region', { name: 'Position risk' });
  await expectRiskFacts(risk, '1%', '');
  await expect(page.getByRole('meter')).toHaveCount(0);
});

test('funding status distinguishes verified zero, positive and tiny positive charges', async ({ page }) => {
  await mount(page);
  const overview = page.getByRole('region', { name: 'fxUSD borrowing overview' });
  const metric = overview.locator('dl > div').filter({ hasText: 'Funding Rate' });
  await expect(metric.locator('small')).toContainText('Net funding OFF');
  await expect(metric.locator('dd')).toHaveText('0%');
  await expect(metric.getByRole('status')).toHaveCount(0);
  await expect(metric).not.toContainText('APR');
  const history = page.getByRole('region', { name: 'ETH borrow funding history', exact: true });
  await expect(history).not.toContainText('Funding status');
  await expect(history).toContainText('Avg Funding Cost');
  await expect(metric.getByRole('button', { name: 'About Funding Rate', exact: true })).toBeVisible();
  await page.evaluate(() => { Object.assign(window, { __borrowFundingRatio: 35000000000000000n }); window.dispatchEvent(new Event('online')); });
  await expect(metric.locator('dd')).toHaveText('≈ 0.0031%');
  await expect(metric.locator('small')).toContainText('Net funding ON');
  await expect(metric.getByRole('status')).toHaveCount(0);
  await page.evaluate(() => { Object.assign(window, { __borrowFundingRatio: 1n }); window.dispatchEvent(new Event('online')); });
  await expect(metric.locator('dd')).toHaveText('<0.0001%');
  await expect(metric.locator('small')).toContainText('Net funding ON');
});

test('failed and expired funding quotes never retain a zero rate, and foreground recovery rereads', async ({ page }) => {
  await page.clock.install();
  await mount(page, { fundingUnavailable: true });
  const metric = page.getByRole('region', { name: 'fxUSD borrowing overview' }).locator('dl > div').filter({ hasText: 'Funding Rate' });
  await expect(metric.locator('dd').getByRole('status', { name: 'Funding rate unavailable', exact: true })).toHaveText('');
  await expect(metric.locator('small[role="status"]')).toHaveCount(0);
  await metric.getByRole('button', { name: 'About Funding Rate', exact: true }).click();
  const verification = page.getByRole('link', { name: /View funding on f\(x\)/ });
  await expect(verification).toHaveAttribute('href', 'https://fx.aladdin.club/v2/fxmint');
  await expect(verification).toHaveAttribute('rel', 'noopener noreferrer');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { Object.assign(window, { __borrowFundingUnavailable: false }); window.dispatchEvent(new Event('online')); });
  await expect(metric.locator('dd')).toHaveText('0%');
  await expect(metric.locator('small')).toContainText('Net funding OFF');
  await page.evaluate(() => Object.assign(window, { __borrowFundingUnavailable: true }));
  await page.clock.fastForward(60_001);
  await expect(metric.locator('dd').getByRole('status', { name: 'Funding rate unavailable', exact: true })).toHaveText('');
  await expect(metric.locator('small[role="status"]')).toHaveCount(0);
  await page.evaluate(() => { Object.assign(window, { __borrowFundingUnavailable: false, __borrowFundingRatio: 10000000000000000n }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(metric.locator('dd')).toHaveText('≈ 0.0009%');
  await expect(metric.locator('small')).toContainText('Net funding ON');
});

test('a late funding response from the previous market cannot replace the current pool quote', async ({ page }) => {
  await mount(page, { fundingPending: true });
  const metric = page.getByRole('region', { name: 'fxUSD borrowing overview' }).locator('dl > div').filter({ hasText: 'Funding Rate' });
  const loadingRate = metric.getByRole('status', { name: 'Loading funding rate' });
  await expect(loadingRate).toHaveCount(1);
  await expect(loadingRate).toHaveAttribute('aria-label', 'Loading funding rate');
  await page.evaluate(() => Object.assign(window, { __borrowFundingPending: false, __borrowFundingRatio: 35000000000000000n }));
  await page.getByLabel('Collateral asset', { exact: true }).selectOption('WBTC');
  await expect(metric.locator('dd')).toHaveText('≈ 0.0031%');
  await page.evaluate(() => {
    (window as unknown as { __resolveBorrowFunding: () => void }).__resolveBorrowFunding();
  });
  await expect(metric.locator('dd')).toHaveText('≈ 0.0031%');
  await expect(metric.locator('small')).toContainText('Net funding ON');
});

test('Rates warms both risk reads for the selected market before opening Risk', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Rates', exact: true }).click();
  await page.getByLabel('Collateral asset', { exact: true }).selectOption('WBTC');
  const reads = () => page.evaluate(() => {
    const counters = window as unknown as { __oracleMarkets: string[]; __capacityMarkets: string[] };
    return [counters.__oracleMarkets, counters.__capacityMarkets].map(markets => markets.filter(market => market === 'BTC').length);
  });
  await expect.poll(reads).toEqual([1, 1]);
  await page.getByRole('button', { name: 'Risk', exact: true }).click();
  const risk = page.getByRole('region', { name: 'Borrowing details' });
  await expect(risk).toContainText('1 WBTC =');
  await expect(risk).toContainText('66.67%');
  expect(await reads()).toEqual([1, 1]);
});

test('failed history refresh retains the annual mean and chart until the index block expires', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => Object.assign(window, { __indexLagSeconds: 86400 - 390 }));
  await mount(page);
  const mean = page.getByRole('region', { name: 'fxUSD borrowing overview' }).locator('dl > div').filter({ hasText: 'Avg Funding Cost' }).locator('dd');
  const chart = page.getByRole('region', { name: 'ETH borrow funding history' });
  await expect(mean).toHaveText('5.25%');
  await page.evaluate(() => Object.assign(window, { __borrowHistoryUnavailable: true }));
  await page.clock.fastForward(301_000);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __historyMarkets: string[] }).__historyMarkets.length)).toBeGreaterThan(1);
  await expect(mean).toHaveText('5.25%');
  await expect(chart.getByRole('slider')).toBeVisible();
  await page.clock.fastForward(90_000);
  await expect(chart.getByRole('slider')).toHaveCount(0);
  await expect(chart.getByRole('button', { name: 'Retry funding history' })).toBeVisible();
  await expect(mean).toHaveText('');
});

test('network change discards an outstanding live limit even for the same ETH pool', async ({ page }) => {
  await mount(page, { limitPending: true });
  await expect(page.getByRole('status', { name: 'Loading pool limit', exact: true })).toBeAttached();
  await page.evaluate(() => Object.assign(window, { __borrowLimitPending: false, __borrowLimitUnavailable: true }));
  await changeSnapshot(page, harness => { harness.wallet.chainId = 8453; });
  const retry = page.getByRole('button', { name: 'Retry borrowing limit' });
  await expect(retry).toBeEnabled();
  await page.evaluate(() => {
    (window as unknown as { __resolveBorrowLimit: (range: object) => void }).__resolveBorrowLimit({ min: 0n, max: 850000000000000000n, source: 'live' });
  });
  await expect(retry).toBeEnabled();
  expect(await page.evaluate(() => [globalThis.__borrowHarness.plannerCount, globalThis.__borrowHarness.walletRequestCount])).toEqual([0, 0]);
});

test('pointer-selected funding sample remains selected when the chart receives focus', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Rates', exact: true }).click();
  const history = page.getByRole('region', { name: 'ETH borrow funding history', exact: true });
  const chart = history.getByRole('slider', { name: 'Explore historical gross funding' });
  await expect(chart).toBeVisible();
  await expect(chart).toHaveAttribute('aria-valuenow', '1');

  // A pointerdown selects the first observation before the SVG receives focus.
  // Focus must preserve that sample rather than replacing it with the latest.
  await history.getByRole('button', { name: '8h', exact: true }).click();
  await chart.click({ position: { x: 8, y: 80 } });
  await expect(chart).toHaveAttribute('aria-valuenow', '0');
  await expect(chart).toHaveAttribute('aria-valuetext', /per eight hours/);
});

test('the withdrawal field names how much collateral can leave before review', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => { harness.prices = { ETH: 2000, stETH: 2400, fxUSD: 1 }; });
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await page.getByRole('group', { name: 'Manage collateral position' }).getByRole('button', { name: 'Withdraw collateral', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Withdraw collateral', exact: true })).toBeVisible();
  // 2 stETH at $2,400 holding 100 fxUSD of debt under the 83.79% limit: 1.9502… ETH can leave, shown rounded down.
  const hint = page.locator('[data-hint="Collateral to withdraw"]');
  await expect(hint).toHaveText('Up to 1.95 ETH at current prices');
  const review = page.getByRole('button', { name: 'Review position changes' });
  await page.getByLabel('Collateral to withdraw', { exact: true }).fill('1.96');
  await expect(review).toHaveAttribute('data-blocker', 'Withdraw at most 1.95 ETH');
  await page.getByLabel('Collateral to withdraw', { exact: true }).fill('1.95');
  await expect(review).toBeEnabled();
  // Without a price, omit the capacity hint instead of guessing.
  await changeSnapshot(page, (harness) => { harness.prices = { ETH: 2400 }; });
  await expect(hint).toHaveCount(0);
});

test('an existing position hands the review its loan-to-value against the live limit, rounded toward safety', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => { harness.prices = { ETH: 2000, stETH: 2400, fxUSD: 1 }; });
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await page.getByRole('button', { name: 'Borrow more' }).click();
  const before = page.locator('[data-decision-before]');
  // 100 fxUSD against 2 stETH at $2,400 is 2.083…%, bounded above by 2.09%; the limit remains exactly 83.79%.
  await expect(before).toContainText('Loan-to-value: ≤ 2.09% of 83.79% limit');
  await expect(before).toContainText('Debt: 100 fxUSD');
  await changeSnapshot(page, harness => { harness.prices = { stETH: 2400, fxUSD: 1 }; });
  await page.getByRole('button', { name: 'Use borrowing maximum' }).click();
  const outcome = page.getByRole('region', { name: 'Borrowing outcome' });
  await expect(outcome.getByRole('meter')).toHaveAttribute('aria-valuenow', '83.79');
  await expect(outcome).not.toContainText(/rebalance|drop from|Near form limit/i);
  // Without a fresh price there is no verified figure to hand over.
  await changeSnapshot(page, (harness) => { harness.prices = {}; });
  await expect(before).not.toContainText('Loan-to-value');
  await expect(before).toContainText('Debt: 100 fxUSD');
  // A new position has nothing before it.
  await page.getByRole('button', { name: 'New position' }).click();
  await expect(before).toBeEmpty();
});

test('a single collateral asset is named, not offered as a one-row picker', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => {
    const btc = { market: 'BTC', side: 'long', stale: false, info: { positionId: 23, rawColls: 10n ** 8n, rawCollsDecimals: 8, rawCollsToken: 'WBTC', rawDebts: 100n * 10n ** 18n, rawDebtsDecimals: 18, rawDebtsToken: 'fxUSD', currentLeverage: 1.5 } };
    harness.shared = { ...harness.shared, positions: [btc] };
  });
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await expect(page.getByText('BTC position #23')).toBeVisible();
  await page.getByRole('group', { name: 'Manage collateral position' }).getByRole('button', { name: 'Add collateral', exact: true }).click();
  await expect(page.getByLabel('Collateral to add', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Collateral asset', { exact: true })).toHaveCount(0);
  // A new position still chooses among every collateral asset.
  await page.getByRole('button', { name: 'New position' }).click();
  await expect(page.getByLabel('Collateral asset', { exact: true }).locator('option')).toHaveCount(5);
});

test('a new position still requires positive starting collateral', async ({ page }) => {
  await mount(page);
  await page.getByLabel('fxUSD to borrow').fill('10');
  const review = page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ });
  await expect(review).toBeDisabled();
  await page.getByLabel('Collateral', { exact: true }).fill('0');
  await expect(review).toBeDisabled();
  await page.getByLabel('Collateral', { exact: true }).fill('1');
  await expect(review).toBeEnabled();
});

test('borrowing previews debt separately from net proceeds and clears invalid or unpriced risk estimates', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, (harness) => { harness.prices = { ETH: 2400, fxUSD: 1 }; });
  await page.getByLabel('Collateral', { exact: true }).fill('0.5');
  await page.getByLabel('fxUSD to borrow', { exact: true }).fill('800');
  await page.getByRole('button', { name: 'Risk', exact: true }).click();
  const outcome = page.getByRole('region', { name: 'Borrowing outcome' });
  await expect(outcome).toContainText('Total debt0 fxUSD → 800 fxUSD');
  await expect(outcome).not.toContainText('Before conversion and fees');
  await expect(page.getByText('The amount borrowed is added to your debt. You receive fxUSD after the f(x) fee.')).toHaveCount(0);
  await expect(page.getByText('Collateral can be liquidated. Keep room below the borrowing limit.')).toHaveCount(0);
  await changeSnapshot(page, (harness) => { harness.prices = {}; });
  await expect(outcome).toContainText('800 fxUSD');
  await expect(outcome.getByRole('meter')).toHaveCount(0);
  const risk = page.getByRole('region', { name: 'Position risk' });
  await expectRiskFacts(risk, '');
  await expect(risk.getByRole('status', { name: 'Collateral valuation unavailable' })).toHaveClass(/missing-value-unavailable/);
  await expect(risk.getByRole('meter')).toHaveCount(0);
  await page.getByLabel('fxUSD to borrow', { exact: true }).fill('1.2.3');
  await expect(outcome).toHaveCount(0);
});

test('WBTC Max allows review and one wei over the guarded limit blocks it', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, harness => { harness.prices = { WBTC: 100_000 }; });
  await page.getByLabel('Collateral asset', { exact: true }).selectOption('WBTC');
  await page.getByLabel('Collateral', { exact: true }).fill('0.04');
  await page.getByRole('button', { name: 'Use borrowing maximum' }).click();
  const risk = page.getByRole('region', { name: 'Position risk' });
  const debt = page.getByLabel('fxUSD to borrow', { exact: true });
  const review = page.getByRole('button', { name: /^(Review borrowing|Borrow [\d,.]+ fxUSD)$/ });
  await expect(debt).toHaveValue('3351.6');
  await expectRiskFacts(risk, '83.79%');
  await expect(review).toBeEnabled();
  await debt.fill('3351.600000000000000001');
  await expect(risk).toContainText('Above form limit');
  await expect(review).toBeDisabled();
  expect(await page.evaluate(() => globalThis.__borrowHarness.walletRequestCount)).toBe(0);
});

test('empty collateral guidance leads to receiving funds only for a verified zero balance', async ({ page }) => {
  const open = await styledWorkspace(page);
  await open(320, 740);
  const collateral = page.getByRole('textbox', { name: 'Collateral in ETH', exact: true });
  const receive = page.getByRole('link', { name: 'Receive ETH', exact: true });
  await changeSnapshot(page, (harness) => { harness.balances = { ETH: { status: 'ready', amount: '0' } }; });
  await expect(receive).toHaveAttribute('href', '/qr');
  await expect(collateral).toHaveAttribute('aria-invalid', 'false');
  await collateral.fill('1');
  await expect(collateral).toHaveAttribute('aria-invalid', 'true');
  await expect(collateral).toHaveAccessibleDescription(/0 ETH.*Receive ETH/);
  await expect(page.getByRole('button', { name: 'Review borrowing' })).toBeDisabled();
  await expect(page.getByText(/This wallet has no|Add ETH to your wallet to supply collateral/)).toHaveCount(0);
  await expect(receive).toHaveCount(1);
  await receive.focus();
  await expect(receive).toBeFocused();
  expect(await receive.evaluate(link => link.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await changeSnapshot(page, (harness) => { harness.balances = { ETH: { status: 'loading', amount: '0' } }; });
  await expect(receive).toHaveCount(0);
  await expect(collateral).toHaveAttribute('aria-invalid', 'false');
});

test('repayment outcomes use the selected position debt and clear invalid input', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: /^Manage (ETH|BTC) position #/ }).first().click();
  await page.getByRole('group', { name: 'Manage collateral position' }).getByRole('button', { name: 'Repay debt', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Repay debt', exact: true })).toBeVisible();
  const outcome = page.getByRole('region', { name: 'Position changes' });
  await page.getByLabel('Repay amount', { exact: true }).fill('40');
  await expect(outcome).toContainText('Total debt100 fxUSD → 60 fxUSD');
  await expect(outcome).not.toContainText('Before conversion and fees');
  const review = page.getByRole('button', { name: 'Review repayment' });
  await expect(outcome).toContainText('Estimated wallet payment40.08 fxUSD');
  await changeSnapshot(page, harness => { harness.balances = { fxUSD: { status: 'ready', amount: '40' } }; });
  await expect(review).toHaveAttribute('data-blocker', 'Insufficient fxUSD');
  await changeSnapshot(page, harness => { harness.balances = { fxUSD: { status: 'ready', amount: '40.08' } }; });
  await expect(review).toBeEnabled();
  await page.getByLabel('Repay amount', { exact: true }).fill('all');
  await changeSnapshot(page, harness => { harness.balances = { fxUSD: { status: 'ready', amount: '100' } }; });
  await expect(review).toBeDisabled();
  await expect(outcome).not.toContainText('→ 0 fxUSD');
  await expect(outcome.getByTitle('100.200000001002 fxUSD')).toHaveText('≈ 100.2 fxUSD');
  await expect(outcome).not.toContainText('SDK');
  await changeSnapshot(page, harness => { harness.balances = { fxUSD: { status: 'ready', amount: '100.200000001002' } }; });
  await expect(review).toHaveAttribute('data-blocker', 'Withdraw all collateral to close');
  await page.getByRole('button', { name: 'Withdraw all ETH and close position' }).click();
  await expect(page.getByLabel('Collateral to withdraw', { exact: true })).toHaveValue('2');
  const combined = page.getByRole('button', { name: 'Review position changes' });
  await expect(combined).toBeEnabled();
  await expect(outcome).toContainText('Total debt100 fxUSD → 0 fxUSD');
  await changeSnapshot(page, harness => { harness.balances = { fxUSD: { status: 'ready', amount: '100.200000001001999999' } }; });
  await expect(combined).toHaveAttribute('data-blocker', 'Insufficient fxUSD');
  await page.getByLabel('Repay amount', { exact: true }).fill('101');
  await expect(outcome).toHaveCount(0);
  await page.getByLabel('Repay amount', { exact: true }).fill('bad');
  await expect(outcome).toHaveCount(0);
});

test('add-only and repayment enforce the actual pool minimum and accept combined corrections', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, harness => {
    harness.prices = { ETH: 2000, stETH: 1250 };
    harness.balances = { ETH: { status: 'ready', amount: '5' }, fxUSD: { status: 'ready', amount: '1000' } };
  });
  await page.getByRole('button', { name: 'Your positions' }).click();
  await page.getByRole('button', { name: 'Manage ETH position #17' }).click();
  const actions = page.getByRole('group', { name: 'Manage collateral position' });
  await actions.getByRole('button', { name: 'Add collateral', exact: true }).click();
  const deposit = page.getByLabel('Collateral to add', { exact: true });
  const borrow = page.getByRole('button', { name: 'Review borrowing' });
  // 100 / (2 × 1250 + .703125 × 2000) is exactly the pool's 2.56% minimum.
  await deposit.fill('0.703125');
  await expect(borrow).toBeEnabled();
  await deposit.fill('0.703125000000000001');
  await expect(borrow).toHaveAttribute('data-blocker', 'Add less collateral or borrow more');
  await page.getByRole('button', { name: 'Add collateral and borrow together' }).click();
  await page.getByLabel('Additional fxUSD to borrow').fill('0.01');
  await expect(borrow).toBeEnabled();

  await actions.getByRole('button', { name: 'Repay debt', exact: true }).click();
  const repay = page.getByLabel('Repay amount', { exact: true });
  const repayment = page.getByRole('button', { name: 'Review repayment' });
  await repay.fill('36');
  await expect(repayment).toBeEnabled();
  await repay.fill('36.000000000000000001');
  await expect(repayment).toHaveAttribute('data-blocker', 'Repay less or withdraw more collateral');
  await page.getByRole('button', { name: 'Repay and withdraw together' }).click();
  await page.getByLabel('Collateral to withdraw', { exact: true }).fill('0.1');
  await expect(page.getByRole('button', { name: 'Review position changes' })).toBeEnabled();

  await page.getByLabel('Receive collateral as').selectOption('wstETH');
  await repay.fill('100');
  await page.getByRole('button', { name: 'Withdraw all wstETH and close position' }).click();
  await expect(page.getByLabel('Collateral to withdraw', { exact: true })).toHaveValue('1.6');
  await expect(page.getByRole('button', { name: 'Review position changes' })).toBeEnabled();
});

test('WBTC capacity uses the net supply and gross debt, including nonzero fees', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => Object.assign(window, { __btcFeeTuple: [10000000n, 0n, 5000000n, 0n] }));
  await changeSnapshot(page, harness => { harness.prices = { WBTC: 100_000 }; });
  await page.getByLabel('Collateral asset', { exact: true }).selectOption('WBTC');
  await page.getByLabel('Collateral', { exact: true }).fill('0.04');
  await expect(page.getByRole('region', { name: 'Borrowing cost breakdown' })).toContainText('0.5%');
  await page.getByRole('button', { name: 'Use borrowing maximum' }).click();
  // 0.04 WBTC less 1% supply fee at $100,000, times 83.79%.
  await expect(page.getByLabel('fxUSD to borrow', { exact: true })).toHaveValue('3318.084');
  await expect(page.getByRole('button', { name: /^Borrow [\d,.]+ fxUSD$/ })).toBeEnabled();
  await page.getByLabel('fxUSD to borrow', { exact: true }).fill('3318.084000000000000001');
  await expect(page.getByRole('button', { name: 'Review borrowing' })).toBeDisabled();
});

test('Borrow contract metadata stays on one row and copies the selected pool address', async ({ page }) => {
  const openWorkspace = await styledWorkspace(page);
  await openWorkspace(1280, 844);
  const header = page.locator('header').filter({ has: page.getByRole('heading', { name: 'Borrow fxUSD / ETH' }) });
  const copy = header.getByRole('button', { name: 'Copy ETH borrowing pool contract address', exact: true });
  const explorer = header.getByRole('link', { name: 'View ETH borrowing pool contract on Etherscan (opens in a new tab)', exact: true });
  const items = [copy, explorer, header.getByText('Ethereum', { exact: true })];
  const address = positionPoolAddress('ETH', 'long');
  await expect(explorer).toHaveAttribute('href', `https://etherscan.io/address/${address}`);
  await expect(explorer).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('region', { name: 'fxUSD borrowing overview' }).locator('dl')).toHaveCSS('border-top-width', '0px');
  for (const width of [1280, 362, 319]) {
    await page.setViewportSize({ width, height: 844 });
    await expectMetadataRow(items);
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', { value: async (text: string) => { document.body.dataset.copied = text; } });
  });
  await copy.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-copied', address);
  await expect(header.getByRole('status')).toHaveText('Copied');
  await enlargeFormText(page);
  await expectMetadataRow(items);
});

test('styled Borrow outcome rows stay compact and wrap at 320px with 200% text', async ({ page }, info) => {
  test.setTimeout(180_000);
  const openWorkspace = await styledWorkspace(page);
  for (const width of [390, 320, 1280]) {
    await openWorkspace(width, 844);
    await changeSnapshot(page, harness => { harness.prices = { ETH: 2400, fxUSD: 1 }; });
    await page.getByRole('textbox', { name: 'Collateral in ETH', exact: true }).fill('0.5');
    await page.getByRole('textbox', { name: 'fxUSD to borrow in fxUSD', exact: true }).fill('800.123456789012345678');
    await page.getByRole('button', { name: 'Risk', exact: true }).click();
    const outcome = page.getByRole('region', { name: 'Borrowing outcome', exact: true });
    const debt = outcome.locator('dl > div').filter({ hasText: 'Total debt' }).locator('strong');
    await expect(debt).toBeVisible();
    await expect(debt.locator('details, summary')).toHaveCount(0);
    await expect(debt).toContainText(/800\.12 fxUSD/);
    await expect(page.getByRole('textbox', { name: 'fxUSD to borrow in fxUSD', exact: true })).toHaveValue('800.123456789012345678');
    await page.evaluate(() => document.fonts.ready);
    const rows = outcome.locator(':scope > dl > div');
    const heights = await expectFormMetricRows(rows);
    if (width === 390) expect(heights[0], 'Single-line borrowing terms use the compact rhythm').toBeLessThanOrEqual(36);
    await page.getByRole('button', { name: 'Market', exact: true }).click();
    const funding = page.getByRole('region', { name: 'fxUSD borrowing overview' }).locator('dl > div').filter({ hasText: 'Funding Rate' });
    await expect(funding.locator('small')).toContainText('Net funding OFF');
    await expect(funding.locator('small span[class*="fundingStatusOff"]')).toHaveCount(1);
    await expect(funding).not.toContainText('APR');
    const overview = page.getByRole('region', { name: 'fxUSD borrowing overview' });
    await expect(overview.getByText('Avg Funding Cost (1Y)', { exact: true })).toBeVisible();
    await expect(overview).not.toContainText(/max LTV/i);
    const collateralRow = page.getByRole('region', { name: 'Borrowing details', exact: true }).locator('dl > div').filter({ has: page.getByText('Collateral', { exact: true }) });
    const logos = ['ETH', 'WETH', 'stETH', 'wstETH'].map(symbol =>
      collateralRow.getByRole('img', { name: `${symbol} logo`, exact: true }));
    await expect(collateralRow.locator('dd')).toHaveText('');
    for (const logo of logos) {
      await expect(logo).toBeVisible();
      await expect.poll(() => logo.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
    await expectMetadataRow([collateralRow.locator('dt'), ...logos]);
    await collateralRow.screenshot({ path: info.outputPath(`borrow-collateral-${width}.png`) });
    const positions = page.getByRole('button', { name: 'Your positions', exact: true });
    const network = page.locator('header').filter({ has: positions }).getByText('Ethereum', { exact: true });
    const address = page.getByRole('link', { name: /View ETH borrowing pool contract on Etherscan/ });
    const [positionsBox, networkBox, marketBox, addressBox] = await Promise.all([
      positions.boundingBox(), network.boundingBox(), overview.boundingBox(), address.boundingBox(),
    ]);
    expect(Math.abs(addressBox!.y + addressBox!.height / 2 - networkBox!.y - networkBox!.height / 2)).toBeLessThan(2);
    expect(positionsBox!.x + positionsBox!.width).toBeLessThanOrEqual(marketBox!.x + marketBox!.width + 1);
    expect(positionsBox!.height).toBeGreaterThanOrEqual(44);
    const titleBox = (await page.getByRole('heading', { name: 'Borrow fxUSD / ETH' }).boundingBox())!;
    expect(positionsBox!.y + positionsBox!.height).toBeLessThanOrEqual(addressBox!.y + 1);
    expect(positionsBox!.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
    expect(Math.abs(positionsBox!.y + positionsBox!.height / 2 - titleBox.y - titleBox.height / 2)).toBeLessThan(2);
    await page.locator('header').filter({ has: positions }).screenshot({ path: info.outputPath(`borrow-header-${width}.png`) });
    await page.evaluate(() => {
      Object.assign(window, { __borrowFundingRatio: 45000000000000000n });
      window.dispatchEvent(new Event('online'));
    });
    const charge = funding.locator('dd');
    await expect(charge).toHaveText('≈ 0.0041%');
    expect(await charge.evaluate(element => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return text.getClientRects().length;
    })).toBe(1);
    if (width >= 1200) {
      const form = page.getByTestId('borrow-workspace-card');
      const history = page.getByRole('region', { name: 'ETH borrow funding history', exact: true });
      const [overviewBox, formBox, historyBox] = await Promise.all([overview.boundingBox(), form.boundingBox(), history.boundingBox()]);
      expect(Math.abs(overviewBox!.y - formBox!.y)).toBeLessThanOrEqual(2);
      expect(overviewBox!.x + overviewBox!.width).toBeLessThanOrEqual(formBox!.x);
      expect(Math.abs(historyBox!.x - overviewBox!.x)).toBeLessThanOrEqual(2);
      expect(historyBox!.y).toBeGreaterThanOrEqual(overviewBox!.y + overviewBox!.height - 1);
      await expect(page.getByRole('group', { name: 'Borrow details' }).getByRole('button', { name: 'Market', exact: true })).toHaveAttribute('aria-pressed', 'true');
    }
    await page.screenshot({ path: info.outputPath(`borrow-funding-status-${width}.png`), animations: 'disabled' });
    // Enlarge while the market details are mounted so the visible asset list is exercised.
    await collateralRow.locator('dt, dd').evaluateAll(cells => {
      for (const cell of cells) cell.style.fontSize = `${parseFloat(getComputedStyle(cell).fontSize) * 2}px`;
    });
    await expectFormMetricRows(collateralRow, { allowStacked: true });
    await page.getByRole('button', { name: 'Risk', exact: true }).click();
    await enlargeFormText(page);
    await expectFormMetricRows(rows);
    await page.getByRole('button', { name: 'Market', exact: true }).click();
    const history = page.getByRole('region', { name: 'ETH borrow funding history', exact: true });
    await expect(history.getByRole('slider', { name: 'Explore historical gross funding' })).toBeVisible();
    const periods = history.getByRole('group', { name: 'Funding history period' });
    await expect(periods.getByRole('button', { name: '1Y', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(history).toContainText('5.25%');
    await periods.getByRole('button', { name: '1M', exact: true }).click();
    await expect(periods.getByRole('button', { name: '1M', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(history.getByTitle('3.5%', { exact: true })).toHaveText('3.50%');
    await expect(history).not.toContainText('5.25%');
    await periods.getByRole('button', { name: '1Y', exact: true }).click();
    await expect(history).toContainText('5.25%');
    const definitions = history.locator('[data-info-help-trigger]');
    await expect(definitions).toHaveCount(1);
    expect(await definitions.evaluateAll(controls => controls.map(control => control.getAttribute('aria-label')))).toEqual([
      'About Avg Funding Cost (1Y)',
    ]);
    for (const control of await definitions.all()) {
      await control.scrollIntoViewIfNeeded();
      const geometry = await control.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        const overlaps = [...element.closest('section')!.querySelectorAll('[data-info-help-trigger]')].some(other => {
          if (other === element) return false;
          const box = other.getBoundingClientRect();
          return Math.min(rect.right, box.right) - Math.max(rect.left, box.left) > 1
            && Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 1;
        });
        return { width: rect.width, height: rect.height, reachable: Boolean(hit && element.contains(hit)), overlaps };
      });
      expect(geometry).toEqual({ width: 44, height: 44, reachable: true, overlaps: false });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => globalThis.__borrowHarness.plannerCount)).toBe(0);
    expect(await page.evaluate(() => globalThis.__borrowHarness.walletRequestCount)).toBe(0);
  }
});


test('collateral search starts a clean new position on entry and on repeated same-page selections', async ({ page }) => {
  await page.route('https://borrow.test/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }));
  await page.goto('https://borrow.test/borrow?collateral=WBTC');
  await page.addScriptTag({ content: bundle });
  const picker = page.getByLabel('Collateral asset', { exact: true });
  const debt = page.getByLabel('fxUSD to borrow', { exact: true });
  const navigate = async (search: string) => {
    await page.evaluate(search => {
      window.history.pushState(null, '', '/borrow?' + search);
      globalThis.__borrowHarness.rerender?.();
    }, search);
  };
  await expect(picker).toHaveValue('WBTC');
  await expect(page.getByRole('region', { name: 'BTC borrow funding history' })).toBeVisible();
  for (const token of ['wstETH', 'ETH', 'ETH', 'WBTC']) {
    await page.getByLabel('Collateral', { exact: true }).fill('1');
    await debt.fill('37');
    await navigate('collateral=' + token);
    await expect(picker).toHaveValue(token);
    await expect(debt).toHaveValue('');
    await expect(page.getByLabel('Collateral', { exact: true })).toHaveValue('');
  }
  await debt.fill('123');
  for (const query of ['collateral=wbtc', 'collateral=USDC', 'collateral=ETH,WBTC', 'collateral=ETH&collateral=WBTC', 'collateral=ETH&fxDraft=pending']) {
    await navigate(query);
    await expect(picker).toHaveValue('WBTC');
    await expect(debt).toHaveValue('123');
  }
  await navigate('collateral=WBTC&market=ETH&position=17&fxDraft=restorable');
  await expect(picker).toHaveValue('wstETH');
  await expect(debt).toHaveValue('77');
  await navigate('collateral=WBTC&market=ETH&position=17');
  await expect(page.getByText('ETH position #17', { exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => globalThis.__borrowHarness.walletRequestCount)).toBe(0);
});

test('fxMINT fees follow the selected pool, including verified zero and unavailable schedules', async ({ page }) => {
  await mount(page);
  const costs = page.getByRole('region', { name: 'Borrowing cost breakdown' });
  const row = (label: string) => costs.locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
  await expect(row('Opening / Repayment Fee')).toHaveText('0.5% / 0.2%');
  const picker = page.getByLabel('Collateral asset', { exact: true });
  await page.evaluate(() => {
    const pending = new Promise(resolve => {
      window.addEventListener('finishBorrowFeeRead', () => resolve([0n, 0n]), { once: true });
    });
    Object.assign(window, { __btcFeeTuple: pending });
  });
  await picker.selectOption('WBTC');
  await expect(costs.getByRole('status', { name: 'Loading BTC borrowing fees' })).toHaveCount(1);
  await expect(row('Opening / Repayment Fee')).not.toContainText('0.5%');
  await expect(costs).not.toContainText('Checking');
  await page.evaluate(() => window.dispatchEvent(new Event('finishBorrowFeeRead')));
  await expect(row('Opening / Repayment Fee').getByRole('status', { name: 'BTC borrowing fees unavailable' })).toHaveText('');
  await page.evaluate(() => { Reflect.deleteProperty(window, '__btcFeeTuple'); });
  await costs.getByRole('button', { name: 'Retry borrowing fees' }).press('Enter');
  await expect(row('Opening / Repayment Fee')).toHaveText('0.125% / 0%');
  await expect(page.getByRole('link', { name: 'Borrowing fees' })).toHaveAttribute('href', /mechanisms\/fees$/);
});

test('Borrow debt editor groups collateral, borrowing targets and risk with operable touch presets', async ({ page }, info) => {
  const openWorkspace = await styledWorkspace(page);
  for (const width of [320, 390, 1440]) {
    await openWorkspace(width, 850);
    await changeSnapshot(page, harness => {
      harness.wallet = { ...harness.wallet, authenticated: false, address: undefined };
      harness.prices = { ETH: 2400, fxUSD: 1 };
    });
    const form = page.getByTestId('borrow-workspace-card');
    const editor = form.locator('[data-new-position]');
    const collateral = form.getByRole('textbox', { name: 'Collateral in ETH', exact: true });
    const debt = form.getByRole('textbox', { name: 'fxUSD to borrow in fxUSD', exact: true });
    const shortcuts = form.getByRole('group', { name: 'Collateral shortcuts' });
    const risk = form.getByRole('region', { name: 'Position risk', exact: true });
    await expect(form.getByText('Borrow fxUSD', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Market', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Rate Breakdown', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Market & Risk', exact: true })).toBeVisible();
    await expect(form).not.toContainText('— /');
    const group = form.getByRole('group', { name: 'Target loan-to-value' });
    const buttons = group.getByRole('button');
    await expect(shortcuts.getByRole('button')).toHaveText(['25%', '50%', '75%', 'Max']);
    await expect(buttons).toHaveText(['50%', '60%', '75%', 'Max']);
    await expectDisabledPresets(shortcuts);
    await expectDisabledPresets(group);
    await expect(risk).toContainText('85.5%');
    await expectRiskFacts(risk, '');
    await expect(risk).not.toContainText('Enter both amounts to estimate LTV.');
    await expect(risk.getByRole('meter')).toHaveCount(0);
    const surfaces = editor.locator('.amount-control');
    expect(await surfaces.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).boxShadow))).toEqual(['none', 'none']);
    await expect(form.getByRole('button', { name: 'Collateral asset' })).toBeVisible();
    await editor.evaluate(async el => {
      await document.fonts.ready;
      await Promise.all(Array.from(el.querySelectorAll('img'), img => img.decode()));
    });
    await editor.screenshot({ path: info.outputPath(`empty-${width}.png`), animations: 'disabled' });
    await collateral.fill('0');
    await expectDisabledPresets(group);
    await collateral.fill('0.5');
    await expectRiskFacts(risk, '');
    await expect(risk.getByRole('meter')).toHaveCount(0);
    await expect(risk).toContainText('Enter a borrow amount to estimate LTV.');
    await debt.fill('0');
    await expectRiskFacts(risk, '0%');
    await expect(risk.getByRole('meter')).toHaveAttribute('aria-valuenow', '0');
    await debt.fill('1.');
    await expectRiskFacts(risk, '');
    await expect(risk.getByRole('meter')).toHaveCount(0);
    await buttons.first().press('Enter');
    await expect(debt).toHaveValue('600');
    await expectDisabledPresets(shortcuts);
    await expect(risk.getByRole('meter')).toHaveAttribute('aria-valuenow', '50');
    await expectRiskFacts(risk, '50%');
    await editor.screenshot({ path: info.outputPath(`public-${width}.png`), animations: 'disabled' });
    await collateral.fill('');
    await expectDisabledPresets(group);
    await expectRiskFacts(risk, '');
    await expect(risk.getByRole('meter')).toHaveCount(0);
    await expect(risk).toContainText('Enter collateral to estimate LTV.');
    await debt.fill('');
    await changeSnapshot(page, harness => {
      harness.wallet = { ...harness.wallet, authenticated: true, address: harness.shared.walletAddress! };
      harness.balances = { ETH: { status: 'ready', amount: '4' } };
    });
    await expectDisabledPresets(group);
    await page.evaluate(() => { globalThis.__borrowHarness.maxRequests = []; });
    const max = shortcuts.getByRole('button', { name: 'Calculate 100% after gas reserve' });
    await expect(max).toBeEnabled();
    await max.press('Enter');
    await expect(max).toBeDisabled();
    await expect.poll(() => page.evaluate(() => globalThis.__borrowHarness.maxRequests?.[0]?.balanceWei.toString())).toBe('4000000000000000000');
    await page.evaluate(() => globalThis.__borrowHarness.maxRequests![0].resolve(3_980_000_000_000_000_000n));
    await expect(collateral).toHaveValue('3.98');
    await shortcuts.getByRole('button', { name: '25%' }).click();
    await expect(collateral).toHaveValue('1');
    await expect(form).toContainText('Max: 2,010.96 fxUSD');
    const boxes = await Promise.all([collateral, buttons.first().locator('span').first(), debt, risk].map(element => element.boundingBox()));
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.y).toBeGreaterThanOrEqual(boxes[i - 1]!.y + boxes[i - 1]!.height);
    for (const presets of [shortcuts, group]) {
      const controls = presets.getByRole('button');
      await expect(controls).toHaveCount(4);
      const label = presets === shortcuts ? form.getByText('Supply Collateral', { exact: true }) : form.getByText('Borrow fxUSD', { exact: true });
      const labelBox = (await label.boundingBox())!;
      let right = labelBox.x + labelBox.width;
      for (const control of await controls.all()) {
        await expect(control).toBeEnabled();
        const box = (await control.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(right - 0.5);
        right = box.x + box.width;
      }
    }
    await buttons.last().click();
    await expect(debt).toHaveValue('2010.96');
    await expectRiskFacts(risk, '83.79%');
    await expect(risk).not.toContainText(/rebalance|drop from|form limit/i);
    const track = risk.getByRole('meter');
    await expect(track.locator('span')).toHaveCSS('--fill', '98%');
    expect((await track.boundingBox())!.width).toBeCloseTo((await risk.locator('dl').boundingBox())!.width, 0);
    if (width === 320) await form.screenshot({ path: info.outputPath('borrow-max.png'), animations: 'disabled' });
    await buttons.first().press('Enter');
    await expect(debt).toHaveValue('1200');
    await page.keyboard.press('Tab');
    await expect(buttons.nth(1)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(debt).toHaveValue('1440');
    await expect(form.getByRole('button', { name: 'Borrow 1,440.00 fxUSD', exact: true })).toBeEnabled();
    await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(risk.getByRole('meter')).toHaveAttribute('aria-valuenow', '60');
    await form.locator('[data-unit-swap="usd"]').first().click();
    await expect(form.getByRole('textbox', { name: 'Collateral in US dollars' })).toHaveValue(/^2400(?:\.0+)?$/);
    await expect(form.getByRole('textbox', { name: 'fxUSD to borrow in US dollars' })).toHaveValue(/^1440(?:\.0+)?$/);
    await form.locator('[data-unit-swap="token"]').last().click();
    await expect(debt).toHaveValue('1440');
    await expect(collateral).toHaveValue('1');
    await editor.screenshot({ path: info.outputPath(`populated-${width}.png`), animations: 'disabled' });
    await debt.focus();
    await expect(surfaces.last()).toHaveCSS('outline-style', 'solid');
    await debt.fill('2300');
    await expect(risk.getByRole('meter')).toHaveAttribute('aria-valuetext', '≤ 95.84% of a 85.5% limit');
    await expect(risk.locator('[data-tone="over"]')).toBeVisible();
    await expect(risk).toContainText('Above form limit');
    await collateral.fill('5');
    await expect(collateral).toHaveAttribute('aria-invalid', 'true');
    await expect(editor.getByRole('alert')).toContainText('exceeds your available 4 ETH');
    await expectDisabledPresets(group);
    await expectRiskFacts(risk, '≤ 19.17%');
    expect(await form.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => globalThis.__borrowHarness.plannerCount)).toBe(0);
    expect(await page.evaluate(() => globalThis.__borrowHarness.walletRequestCount)).toBe(0);
  }
});

test('target LTV fills only guarded, representable amounts and risk navigation preserves the editor', async ({ page }) => {
  await mount(page);
  await changeSnapshot(page, harness => { harness.prices = { ETH: 2400, fxUSD: 1 }; });
  const debt = page.getByLabel('fxUSD to borrow', { exact: true });
  const collateral = page.getByLabel('Collateral', { exact: true });
  const targets = page.getByRole('group', { name: 'Target loan-to-value' });
  await expectDisabledPresets(targets);
  await collateral.fill('0.000000000000000001');
  for (const [label, expected] of [['50%', '0.0000000000000012'], ['60%', '0.00000000000000144'], ['75%', '0.0000000000000018']]) {
    const button = targets.getByRole('button', { name: 'Target LTV ' + label });
    await button.click();
    await expect(debt).toHaveValue(expected);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
  await collateral.fill('1');
  await expect(targets.getByRole('button', { name: 'Target LTV 75%' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Risk', exact: true }).click();
  const terms = page.getByRole('region', { name: 'Borrowing details', exact: true });
  await expect(terms).toContainText('89%');
  await expect(terms.getByRole('link', { name: 'Rebalancing guide' })).toHaveAttribute('href', /rebalancing-the-position/);
  await expect(terms.getByText('66.67%')).toBeVisible();
  await page.getByRole('button', { name: 'Rates', exact: true }).click();
  await expect(terms).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Explore historical gross funding' })).toBeVisible();
  await expect(debt).toHaveValue('0.0000000000000018');
  await changeSnapshot(page, harness => { harness.prices = {}; });
  await expectDisabledPresets(targets);
  await expect(debt).toHaveValue('0.0000000000000018');
  expect(await page.evaluate(() => globalThis.__borrowHarness.plannerCount)).toBe(0);
});

test('Borrow risk, ticket and history retain their geometry through failure and retry', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => Object.assign(window, { __borrowLimitPending: true, __borrowFundingUnavailable: true, __borrowHistoryUnavailable: true }));
  const open = await styledWorkspace(page);
  for (const width of [320, 393]) {
    await open(width, 852);
    const form = page.getByTestId('borrow-workspace-card');
    const risk = form.getByRole('region', { name: 'Position risk' });
    const history = page.getByRole('region', { name: 'ETH borrow funding history' });
    const overview = page.getByRole('region', { name: 'fxUSD borrowing overview' });
    const regions = [overview, form, risk, history, page.getByRole('region', { name: 'Borrowing cost breakdown' })];
    const geometry = async () => {
      const boxes = await Promise.all(regions.map(async region => (await region.boundingBox())!));
      return boxes.flatMap(box => [box.y - boxes[0].y, box.height]);
    };
    await expect(risk.getByRole('status', { name: 'Loading pool limit' })).toBeVisible();
    const historyFallback = history.getByRole('img', { name: 'Funding history unavailable' });
    await expect(historyFallback).toHaveCSS('animation-name', 'none');
    await expect(history.getByRole('slider')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    const before = await geometry();
    const assertStable = async () => {
      const after = await geometry();
      after.forEach((value, index) => expect(Math.abs(value - before[index]), `geometry index ${index} at ${width}px`).toBeLessThanOrEqual(1));
    };
    await page.evaluate(() => {
      const harness = window as unknown as { __resolveBorrowLimit: (value: object) => void };
      harness.__resolveBorrowLimit({ source: 'fallback' });
    });
    const retry = risk.getByRole('button', { name: 'Retry borrowing limit' });
    await expect(retry).toBeEnabled();
    await assertStable();
    await page.evaluate(() => Object.assign(window, { __borrowLimitPending: false, __borrowHistoryUnavailable: false, __borrowFundingUnavailable: false }));
    await retry.click();
    await expect(risk).toContainText('85.5%');
    await history.getByRole('button', { name: 'Retry funding history' }).click();
    await expect(history.getByRole('slider')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(overview).toContainText('Net funding OFF');
    await assertStable();
  }
});

test('368px Borrow funding history keeps its title readable and labels the inspected rate', async ({ page }) => {
  const open = await styledWorkspace(page);
  await open(368, 844);
  const card = page.getByRole('region', { name: 'ETH borrow funding history' });
  const plot = card.getByRole('slider', { name: 'Explore historical gross funding' });
  await expect(plot).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const title = card.getByRole('heading').getByText('Avg Funding Cost (1Y)', { exact: true });
  const lineCount = await title.evaluate(element => {
    const text = document.createRange();
    text.selectNodeContents(element);
    return new Set(Array.from(text.getClientRects(), rect => rect.top)).size;
  });
  expect(lineCount).toBe(1);
  const titleBox = (await title.boundingBox())!;
  const periods = card.getByRole('group', { name: 'Funding history period' });
  expect((await periods.boundingBox())!.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);

  const expectRate = async (caption: string, value: string) => {
    const label = card.getByText(caption, { exact: true });
    await expect(label).toBeVisible();
    // Playwright also considers a clipped, one-pixel screen-reader label visible.
    expect((await label.boundingBox())!.height).toBeGreaterThan(1);
    await expect(card.locator('[data-active] strong')).toHaveText(value);
  };
  await expectRate('Latest rate', '7% APR');
  await plot.press('Home');
  await expectRate('Selected rate', '5.25% APR');
  await expect(card.locator('time')).toBeVisible();
  await plot.press('Escape');
  await expectRate('Latest rate', '7% APR');
  await expect(card.locator('time')).toHaveCount(0);
});

test('393px Borrow market overview fits the reference card dimensions with verified values', async ({ page }, info) => {
  const openWorkspace = await styledWorkspace(page);
  await openWorkspace(393, 852);
  await changeSnapshot(page, harness => {
    harness.prices = { ETH: 2234.30, fxUSD: 1 };
    harness.balances = { ETH: { status: 'ready', amount: '4.5' } };
  });
  await page.getByRole('textbox', { name: 'Collateral in ETH' }).fill('4.5');
  await page.getByRole('button', { name: 'Target LTV 60%' }).click();
  await expect(page.getByRole('button', { name: 'Borrow 6,032.61 fxUSD', exact: true })).toBeEnabled();
  const ticket = page.getByTestId('borrow-workspace-card');
  await expect(ticket.locator('.amount-control label')).toHaveText(['Supply Collateral', 'Borrow fxUSD']);
  await expectRiskFacts(ticket.getByRole('region', { name: 'Position risk' }), '60%');
  await expect(page.getByRole('group', { name: 'Borrow details' }).getByRole('button')).toHaveText(['Market', 'Rates', 'Risk']);
  await expect(page.getByRole('region', { name: 'ETH borrow funding history' }).getByText('Avg Funding Cost (1Y)', { exact: true })).toBeVisible();
  const breakdown = page.getByRole('region', { name: 'Borrowing cost breakdown' });
  await expect(breakdown.locator('h3')).toHaveText('Rate Breakdown');
  await expect(breakdown).not.toContainText(/Net funding off/i);
  await expect(breakdown.locator('dt:visible')).toHaveText(['30D average gross APR', '1Y average gross APR', 'Opening / Repayment Fee']);
  const fundingDisclosure = breakdown.locator('summary');
  await expect(fundingDisclosure).toHaveText('Funding Rate');
  await fundingDisclosure.press('Enter');
  await expect(breakdown.locator('details dt:visible')).toHaveText(['Gross funding (8h)', 'Net funding (8h)']);
  await fundingDisclosure.press('Space');
  await expect(breakdown.locator('details dt:visible')).toHaveCount(0);
  const marketRisk = page.getByRole('region', { name: 'Borrowing details', exact: true });
  await expect(marketRisk.locator('h3')).toHaveText('Market & Risk');
  await expect(marketRisk.locator('dt')).toHaveText(['Loan Asset', 'Collateral', 'Form borrowing limit', 'Max Origination LTV', 'Rebalance LTV', 'Oracle Price', 'Pool Utilization']);
  await expect(marketRisk.locator('dl[aria-label="Borrowing limits"] dd')).toHaveText(['83.79%', '85.5%', '89%']);
  const guides = marketRisk.getByRole('navigation', { name: 'Borrowing guides' }).getByRole('link');
  await expect(guides).toHaveText(['Rebalancing guide', 'Borrowing fees']);
  const [rebalanceGuide, feeGuide] = await guides.evaluateAll(links => links.map(link => link.getBoundingClientRect().toJSON()));
  expect(rebalanceGuide.height).toBeGreaterThanOrEqual(44);
  expect(feeGuide.height).toBeGreaterThanOrEqual(44);
  expect(feeGuide.y).toBe(rebalanceGuide.y);
  expect(Math.abs(rebalanceGuide.width - feeGuide.width)).toBeLessThanOrEqual(1);
  const historyCard = page.getByRole('region', { name: 'ETH borrow funding history', exact: true });
  const plot = historyCard.getByRole('slider', { name: 'Explore historical gross funding' });
  const title = historyCard.getByRole('heading', { name: /Avg Funding Cost/ });
  const headline = historyCard.getByTitle('5.25%', { exact: true });
  const download = historyCard.getByRole('button', { name: 'Download chart', exact: true });
  const periods = historyCard.getByRole('group', { name: 'Funding history period', exact: true });
  const periodButtons = periods.getByRole('button');
  await expect(plot).toBeVisible();
  await expect(download).toBeEnabled();
  await expect(periods).toBeVisible();
  await expect(periodButtons).toHaveText(['1M', '3M', '6M', '1Y', 'All']);
  await expect(headline).toHaveText('5.25%');
  const headlineLines = await headline.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return { lines: range.getClientRects().length, clipped: element.scrollWidth > element.clientWidth };
  });
  expect(headlineLines).toEqual({ lines: 1, clipped: false });
  const [label, value, trigger, row, risk, history, chart, fees, terms] = await Promise.all([
    title, headline, download, periods, ticket.getByRole('region', { name: 'Position risk' }),
    historyCard, plot, breakdown, marketRisk,
  ].map(async locator => (await locator.boundingBox())!));

  // The summary and range controls each get a row above the plot on phones.
  expect(label.x).toBeCloseTo(row.x, 0);
  expect(value.x).toBeCloseTo(chart.x, 0);
  expect(value.y).toBeGreaterThanOrEqual(label.y + label.height);
  expect(row.y).toBeGreaterThanOrEqual(value.y + value.height);
  expect(trigger.y).toBeGreaterThanOrEqual(chart.y + chart.height);
  const buttons = await periodButtons.evaluateAll(elements => elements.map(el => el.getBoundingClientRect().toJSON()));
  for (const target of [trigger, ...buttons]) {
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
  }
  for (const [index, button] of buttons.entries()) {
    expect(button.y).toBe(row.y);
    if (index > 0) expect(button.x).toBeGreaterThanOrEqual(buttons[index - 1].right);
  }
  const gapAbovePlot = chart.y - (row.y + row.height);
  expect(gapAbovePlot).toBeGreaterThanOrEqual(0);
  expect(gapAbovePlot).toBe(8);

  const borrowAction = (await ticket.getByRole('button', { name: 'Borrow 6,032.61 fxUSD' }).boundingBox())!;
  const gapToAction = borrowAction.y - (risk.y + risk.height);
  expect(gapToAction).toBeGreaterThanOrEqual(0);
  expect(gapToAction).toBeLessThanOrEqual(24);
  expect(fees.height).toBeCloseTo(222, 0);
  // Keep the 152px plot and its export row stable while inspecting.
  expect(chart.height).toBe(152);
  await info.attach('funding-chart-393-geometry', { contentType: 'application/json',
    body: JSON.stringify({ card: history, plot: chart, periods: row, download: trigger, buttons }) });
  expect(history.height).toBeCloseTo(369, 0);
  await plot.press('Home');
  await expect(historyCard.locator('[data-active=true] time')).toBeVisible();
  expect((await historyCard.boundingBox())!.height).toBe(history.height);
  await plot.press('Escape');
  expect(Math.round(fees.y - history.y - history.height)).toBe(12);
  expect(Math.round(terms.y - fees.y - fees.height)).toBe(12);
  expect(terms.y + terms.height - feeGuide.bottom).toBeCloseTo(8, 0);
  expect(chart.width).toBeLessThan(history.width);
  expect(risk.width).toBe(history.width);
  await ticket.getByRole('button', { name: 'Use borrowing maximum' }).press('Enter');
  const maxRisk = ticket.getByRole('region', { name: 'Position risk' });
  await expectRiskFacts(maxRisk, '83.79%');
  await expect(maxRisk).not.toContainText(/rebalance|drop from|form limit/i);
  const meter = maxRisk.getByRole('meter');
  await expect(meter.locator('span')).toHaveCSS('--fill', '98%');
  await page.getByTestId('borrow-workspace-card').screenshot({ path: info.outputPath('borrow-ticket-393.png') });
  await page.locator('#borrow-detail-panel').screenshot({ path: info.outputPath('borrow-market-393.png') });
});
