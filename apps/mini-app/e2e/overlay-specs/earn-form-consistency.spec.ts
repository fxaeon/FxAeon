import { FX_SAVE_TOKEN_ADDRESS } from '../../src/lib/fxSaveApy';
import { FX_SAVE_MARKET_KEY } from '../../src/lib/fxSavePublicCache';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { buildLabGlobalCss } from '../harness/portfolio-states-build';
import { enlargeFormText, expectMetadataRow, trackFormLandmarks } from '../harness/form-metric-geometry';
import type { FxSdk, FxSdkConfig } from '@aladdindao/fx-sdk';
import { custom, decodeFunctionData, encodeFunctionResult, formatUnits, parseAbi, type Hex } from 'viem';

const root = resolve(__dirname, '../..');
const esbuild = createRequire(createRequire(resolve(root, 'package.json')).resolve('tsx/package.json'))('esbuild') as {
  build: (options: Record<string, unknown>) => Promise<{ outputFiles: Array<{ path: string; text: string }> }>;
};
// Real Earn form, settings gear and summary CSS; local fixtures supply the
// protocol reads/planners and review shell. No wallet or transaction execution.
const mocks: Record<string, string> = {
  'next/link': `export default ({href,children,...props}) => <a href={href} {...props}>{children}</a>;`,
  'next/navigation': `export const useRouter = () => ({push:(href) => {history.pushState({},'',href);globalThis.__earnHarness.navigate();}});`,
  '@/components/ui': `export const AppShell = ({children}) => <><main style={{padding:'12px 16px 90px'}}>{children}</main><nav aria-label="Primary navigation" className="mobile-tabbar" style={{position:'fixed',zIndex:5,bottom:8,left:12,right:12,height:64,display:'flex',justifyContent:'space-around',alignItems:'center',borderRadius:22,background:'#16181d',color:'#a6a9b0'}}><span>Portfolio</span><span>Trade</span><span>Earn</span><span>Borrow</span><span>Move</span></nav></>;`,
  '@/components/ProductUI': `export const PageHeading = ({title}) => <h1 className="sr-only">{title}</h1>; export const ProductNav = () => <nav>Products</nav>; export const ProductSurface = ({children,...props}) => <section {...props}>{children}</section>; export const Disclosure = ({title,children}) => <section aria-label={title}>{children}</section>; export const MetricRows = ({rows}) => <dl>{rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>; export const StatusNotice = ({title,children}) => <div role="status">{title}{children}</div>; export { ChoiceCards } from 'real:components/ProductUI';`,
  '@/components/FxSaveHistory': `export { FxSaveHistory } from 'real:components/FxSaveHistory';`,
  '@/lib/fxSaveShareHistory': `export const HISTORY_DAY_MS = 86400000;
    export const FX_SAVE_SHARE_HISTORY_SOURCE = 'https://etherscan.io/address/${FX_SAVE_TOKEN_ADDRESS}#readContract';
    export async function fetchFxSaveShareHistory(signal, days) {
      const end = Math.floor(Date.now()/HISTORY_DAY_MS)*HISTORY_DAY_MS;
      // The same UTC day has the same NAV in both the 30D and 90D reads.
      return Array.from({length:days+31}, (_,i)=>{
        const daysAgo=days+30-i;
        return {timestamp:end-daysAgo*HISTORY_DAY_MS,price:(10240-2*daysAgo)/10000};
      });
    }`,
  '@/lib/fx/clients': `import { zeroAddress } from 'viem';
    const address = '0x' + '11'.repeat(20);
    const head = 22_080_000n;
    export const getEthereumClient = () => ({
      getBlock: async ({blockTag, blockHash}) => {
        if (blockTag === 'finalized') return {number:head + (globalThis.__activityHeadDelta ?? 0n)};
        if (blockHash) return {timestamp:1700000000n - (BigInt(blockHash.slice(2)) - 1n) * 12n};
        throw Error('Expected finalized head or block hash');
      },
    });
    export const getVaultActivityLogClient = (start, end) => ({
      getLogs: async ({fromBlock,toBlock,address:token,event,strict}) => {
        if (start !== fromBlock || end !== toBlock) throw Error('Transport selected for a different interval');
        if (fromBlock < 22_067_293n || toBlock > head + (globalThis.__activityHeadDelta ?? 0n) || toBlock - fromBlock >= 2000n || token !== '${FX_SAVE_TOKEN_ADDRESS}' || event.name !== 'Transfer' || !strict) throw Error('Incorrect transfer scan');
        if (globalThis.__activityFixture === 'retry') {
          await new Promise(resolve => { globalThis.__releaseActivity = resolve; });
          globalThis.__activityFixture = 'empty';
          throw Error('Log read failed');
        }
        (globalThis.__activityRanges ??= []).push([Number(fromBlock), Number(toBlock)]);
        if (toBlock === globalThis.__activityGateAt) await globalThis.__activityRangeGate;
        if (toBlock === globalThis.__activityFailAt) throw Error('Finalized interval unavailable');
        if (globalThis.__activityFixture === 'empty') return [];
        if (toBlock === head-4000n) await globalThis.__olderGate;
        if (globalThis.__activityFixture === 'olderFailure' && toBlock === head-4000n) {
          globalThis.__activityFixture = undefined;
          throw Error('Older blocks unavailable');
        }
        const recipient = '0x'+'22'.repeat(20);
        if (['sparseTransactions', 'denseTransactions'].includes(globalThis.__activityFixture)) {
          const logs = [];
          const add = (id, offset, kind, wei, index, from = address, to = recipient) => {
            const hash = '0x'+String(id).padStart(64,'0');
            logs.push({transactionHash:hash,blockHash:'0x'+String(offset+1).padStart(64,'0'),logIndex:index,
              blockNumber:head-BigInt(offset),removed:false,args:{from:kind==='Mint'?zeroAddress:from,
              to:kind==='Burn'?zeroAddress:to,value:wei}});
          };
          const unit = 10n**18n;
          // One net burn, then a routed transfer split between two recipients after a refund.
          for (let i=0;i<9;i++) add(1,0,i===0?'Mint':i===8?'Burn':'Transfer',BigInt(i+1)*unit,i);
          const router = '0x'+'Ab'.repeat(20);
          const moved = 7_500_123_456_789_012_345_678_901_234n;
          add(2,1800,'Transfer',moved+unit,0,address,router);
          add(2,1800,'Transfer',unit,1,router.toLowerCase(),address);
          add(2,1800,'Transfer',moved-unit,2,router,recipient);
          add(2,1800,'Transfer',unit,3,router,'0x'+'33'.repeat(20));
          const olderOffset = globalThis.__activityFixture === 'sparseTransactions' ? 8200 : 2200;
          add(3,olderOffset,'Mint',moved+1n,0);
          add(3,olderOffset,'Burn',moved,1);
          add(3,olderOffset,'Transfer',unit,2);
          add(4,olderOffset+12,'Transfer',unit,0);
          add(4,olderOffset+12,'Transfer',unit,1,recipient,address);
          add(5,olderOffset+24,'Transfer',unit,0,address,address);
          add(6,olderOffset+36,'Mint',unit,0);
          add(6,olderOffset+36,'Transfer',unit,1,recipient,address);
          add(6,olderOffset+36,'Burn',unit,2);
          add(6,olderOffset+36,'Transfer',2n*unit,3,address,router);
          for (let id=7;id<=18;id++) add(id,olderOffset+(id-3)*12,'Mint',BigInt(id)*unit,0);
          return logs.filter(log => log.blockNumber>=fromBlock && log.blockNumber<=toBlock).reverse();
        }
        const standardLogs = Array.from({length:28}, (_,i) => {
          const hash = '0x'+String(i+1).padStart(64,'0');
          return {transactionHash:hash,blockHash:hash,logIndex:i,blockNumber:head-BigInt(i*320),removed:i===27,
            args:{from:i%3 === 0 ? zeroAddress : address,to:i%3 === 2 ? zeroAddress : recipient,value:BigInt(i+1)*10n**18n}};
        });
        if (globalThis.__newestActivity) {
          const hash = '0x' + 'fe'.repeat(32);
          standardLogs.push({...standardLogs[0], transactionHash:hash, blockHash:'0x'+'30'.padStart(64,'0'), blockNumber:head+1n});
        }
        return standardLogs.filter(log => log.blockNumber >= fromBlock && log.blockNumber <= toBlock).reverse();
      },
    });`,
  '@/components/TokenIcon': `export { default, ChainIcon } from 'real:components/TokenIcon';`,
  '@/components/PriceProvider': `export const useUsdPrices = () => ({status:'ready',updatedAt:globalThis.__earnFreshPrices ? Date.now() : undefined,prices:{fxSAVE:1,fxUSDBasePool:1,fxUSD:1},refresh:async () => {}});`,
  '@/lib/displayPrices': `export { freshDisplayPrice } from 'real:lib/displayPrices'; export const freshDisplayPrices = snapshot => snapshot.prices;`,
  '@/lib/fxSaveApy': `import { fetchFxSaveApy as fetchOfficial } from 'real:lib/fxSaveApy';
    export const FX_SAVE_TOKEN_ADDRESS = ${JSON.stringify(FX_SAVE_TOKEN_ADDRESS)}; export const fetchFxSaveApy = async signal => {
    if (globalThis.__earnStartup) {
      globalThis.__earnShellReads = (globalThis.__earnShellReads ?? 0) + 1;
      return fetchOfficial(signal);
    }
    await globalThis.__earnMarketGate;
    return {apy:6.25,tvlUsd:12500000,...globalThis.__overviewFixture,observedAt:Date.now()};
  };`,
  '@/lib/telegram': `export const haptic = () => {}; export const openExternalLink = () => false;`,
  '@/lib/fx/gasFeePolicy': `export const fetchGasTierQuotes = async (chainId) => { globalThis.__settingsGasReads = (globalThis.__settingsGasReads ?? 0) + 1; if (globalThis.__settingsGasFailure) throw new Error('Fixture gas rates unavailable'); const price = globalThis.__settingsGasPriceWei ?? 1n; return {chainId,fetchedAt:Date.now(),validUntil:Date.now()+30000,tiers:{standard:{gasPriceWei:price},fast:{gasPriceWei:price*2n},rapid:{gasPriceWei:price*3n}}}; };`,
  '@/lib/wallet': `import React from 'react'; export const usePrivyWallet = () => { const [connected,setConnected] = React.useState(globalThis.__earnWalletConnected !== false); React.useEffect(() => { const update = () => setConnected(globalThis.__earnWalletConnected !== false); window.addEventListener('earn-wallet-change',update); return () => window.removeEventListener('earn-wallet-change',update); },[]); return {address:connected ? (globalThis.__earnWalletAddress ?? '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') : undefined,chainId:connected ? 1 : undefined,isEmbedded:true}; };`,
  '@/lib/earnPublicEstimate': `export const createEarnEstimateGuard = () => {let generation=0;return {next:() => ++generation,current:(request) => request === generation,invalidate:() => {generation++;}};};export const quotePublicFxSaveDeposit = async (_token, amount) => {globalThis.__earnQuoteCalls=(globalThis.__earnQuoteCalls ?? 0)+1;await globalThis.__earnQuoteGate;if(globalThis.__earnQuoteFailOnce && globalThis.__earnQuoteCalls===1)throw new Error('Fixture public read unavailable');return amount * 2n;};`,
  '@/components/WalletDataProvider': `const refresh = async () => {}; export const useFxSaveClaimable = () => ({status:'ready',data:{hasPendingRedeem:false},refresh});`,
  '@/components/ProtocolForm': `export { AmountField } from 'real:components/AmountField'; export const TokenSelect = ({value,onChange,options}) => <select aria-label="Earn asset" value={value} onChange={event => onChange(event.target.value)}>{options.map(token => <option key={token} value={token}>{token}</option>)}</select>; export const Segmented = ({options,onChange}) => <div className="segmented">{options.map(option => <button className="segmented-option" key={option.value} onClick={() => onChange(option.value)}>{option.label}</button>)}</div>; const refresh = async () => {}; const balancesFor = () => {const zero = new URLSearchParams(location.search).has('fixtureNoExternal'); const amount = zero ? '0' : '1000'; return {fxUSD:{status:'ready',amount},usdc:{status:'ready',amount},fxUSDBasePool:{status:'ready',amount}};}; export const useWalletTokenBalances = () => ({status:'ready',balances:balancesFor(),refresh});`,
  '@/components/ActionReview': `import React from 'react';import {usePrivyWallet} from '@/lib/wallet'; export const ActionReview = ({editor,planBuilder,resumeReview,onStageChange,label,triggerLabel,blocker,retryUnavailableReads}) => {
    const wallet=usePrivyWallet();
    const [review,setReview] = React.useState(false); const resumed = React.useRef(false);
    const open = async () => {if (!planBuilder || blocker) return; const plan=await planBuilder();globalThis.__earnHarness.minimumFxSP=plan?.minimumFxSP;setReview(true);onStageChange('review');};
    React.useEffect(() => {if(resumeReview && planBuilder && !resumed.current){resumed.current=true;void open();}},[resumeReview,planBuilder]);
    return review ? <section aria-label="Earn review"><p>Review slippage: {globalThis.__earnHarness.plans.at(-1)?.slippage}%</p>{globalThis.__earnHarness.minimumFxSP !== undefined && <p>Minimum fxSP: {globalThis.__earnHarness.minimumFxSP}</p>}<button onClick={() => {setReview(false);onStageChange('input');}}>Edit</button></section> : <>{editor}<div className="reviewTrigger"><button className="button-primary" style={{minHeight:52,width:'100%',borderRadius:26,background:'#2868f0',color:'#fff'}} disabled={Boolean(wallet.address) && ((!planBuilder && !retryUnavailableReads) || Boolean(blocker))} onClick={wallet.address ? retryUnavailableReads ?? open : () => globalThis.__earnHarness.connect()}>{wallet.address ? blocker || (retryUnavailableReads && 'Retry check') || (planBuilder && triggerLabel) || label : 'Connect wallet'}</button></div></>;
  };`,
  '@/lib/fx': `
    // Wallet asset formatting needs real address/token identities, not live balances.
    export { assertAddress } from 'real:lib/fx/validation';
    export { resolveBridgeApprovalTokenAddress, resolveBridgeTokenAddress } from 'real:lib/fx/bridge';
    export const getPublicClient = () => { throw new Error('Live balance reads are outside the Earn form fixture'); };
    export const assertWalletAddress = () => {}; export const assertPublicClientChain = async () => {}; export const getEthereumClient = () => ({}); export const MAX_FX_SLIPPAGE_PERCENT = 2; export const assertConfiguredPublicClientChain = async () => {}; export const withReadDeadline = promise => promise;
    import {createPublicClient, erc20Abi, http} from 'viem';
    let configReads = 0;
    export const getFxReadFacade = () => ({getFxSaveConfig:async () => {
      await globalThis.__earnConfigGate;
      if (new URLSearchParams(location.search).has('fixtureConfigFailure') && ++configReads === 1) throw new Error('Fixture vault read unavailable');
      const totalSupplyWei = globalThis.__earnRpc ? await createPublicClient({transport:http(location.origin + '/fixture-rpc',{retryCount:0})}).readContract({address:'${FX_SAVE_TOKEN_ADDRESS}',abi:erc20Abi,functionName:'totalSupply'}) : (globalThis.__overviewFixture?.supply ?? 1000n)*10n**18n;
      return {cooldownPeriodSeconds:3600n,instantRedeemFeeRatio:10000000000000000n,expenseRatio:0n,harvesterRatio:100000n,threshold:100n*10n**18n,totalAssetsWei:1000n*10n**18n,totalSupplyWei,...globalThis.__vaultConfigFixture};
    },getFxSaveBalance:async ({userAddress}) => {
      await globalThis.__earnBalanceGate;
      const balanceWei = userAddress === '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' ? 2n*10n**18n : BigInt(new URLSearchParams(location.search).get('fixtureShares') ?? 600n*10n**18n);
      return {balanceWei,assetsWei:62045n*10n**16n};
    },getFxSaveRedeemStatus:async () => ({hasPendingRedeem:false})});
    export const signatureDraftIdFromSearch = search => new URLSearchParams(search).get('fxDraft');
    export const restoreSignatureRequiredDraftFromSearch = (search,scope) => new URLSearchParams(search).has('fxDraft') && scope.actionKey === (new URLSearchParams(search).get('fixtureMode') === 'deposit' ? 'earn:deposit' : 'earn:withdraw') ? ({draft:{resumePath:'/earn'},formState:{mode:new URLSearchParams(search).get('fixtureMode') === 'deposit' ? 'deposit' : 'withdraw',token:new URLSearchParams(search).get('fixtureToken') ?? 'fxUSD',amount:'10',shares:'10',instant:new URLSearchParams(search).get('fixtureInstant') !== 'false',slippage:new URLSearchParams(search).get('fixtureSlippage') ?? '2'}}) : undefined;
    export const planDepositFxSave = async input => {globalThis.__earnHarness.plans.push(input);return globalThis.__quoteDepositFixture && input.tokenIn ? globalThis.__quoteDepositFixture({tokenIn:input.tokenIn,amount:String(input.amount),slippage:input.slippage}) : {};}; export const planWithdrawFxSave = planDepositFxSave; export const planRedeem = planDepositFxSave;`,
};
let script = '';
let css = '';
let globalCss = '';

test.beforeAll(async () => {
  test.setTimeout(120_000);
  globalCss = await buildLabGlobalCss();
  const result = await esbuild.build({
    stdin: {contents:`import React from 'react';import {createRoot,hydrateRoot} from 'react-dom/client';import {renderToString} from 'react-dom/server';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';import EarnPage from './src/app/earn/page';import {TransactionSettings} from './src/components/TransactionSettings';import {WalletProviderModeContext} from './src/lib/wallet/providerMode';
      import { warmEarnActivity } from './src/lib/fxSaveActivityQuery';
      if (globalThis.__preloadActivity) warmEarnActivity(new AbortController().signal);
      import {EarnSilhouette} from './src/components/ProviderRouteSilhouettes';
      const container = document.getElementById('root');
      let root;
      if (globalThis.__earnStartup) {
        const shell = <EarnSilhouette />;
        container.innerHTML = renderToString(shell);
        globalThis.__hydrationErrors = [];
        globalThis.__hydrateEarn = () => { root = hydrateRoot(container, shell, {onRecoverableError: e => globalThis.__hydrationErrors.push(String(e))}); };
      } else root = createRoot(container);
      // This fixture models an embedded wallet, including its app-managed gas settings.
      const client = new QueryClient();
      globalThis.__refetchActivity = () => client.refetchQueries({queryKey:['fxsave-finalized-share-events']});
      const render = content => root.render(<QueryClientProvider client={client}><WalletProviderModeContext.Provider value="privy">{content}</WalletProviderModeContext.Provider></QueryClientProvider>);
      const settingsTree = <WalletProviderModeContext.Provider value="privy"><TransactionSettings slippage /></WalletProviderModeContext.Provider>;
      globalThis.__earnHarness = {plans:[],connect:() => {globalThis.__earnWalletConnected=true;window.dispatchEvent(new Event('earn-wallet-change'));},disconnect:() => {globalThis.__earnWalletConnected=false;window.dispatchEvent(new Event('earn-wallet-change'));},showUncontrolled:() => render(<TransactionSettings slippage />),hydrateSettings:() => {const container=document.createElement('div');container.dataset.testid='settings-hydration-root';container.dataset.hydrationErrors='0';const saved=localStorage.getItem('fxaeon.settings.v1');localStorage.removeItem('fxaeon.settings.v1');container.innerHTML=renderToString(settingsTree);container.dataset.serverSummary=container.querySelector('button')?.getAttribute('aria-label') ?? '';if(saved!==null)localStorage.setItem('fxaeon.settings.v1',saved);document.body.append(container);const errors=[];hydrateRoot(container,settingsTree,{onRecoverableError:error=>{errors.push(String(error));container.dataset.hydrationErrors=String(errors.length);}});return {container,errors};},navigate:() => render(<button onClick={() => {history.pushState({},'', '/earn');render(<EarnPage />);}}>Return to Earn</button>)};
      if (globalThis.__earnStartup) globalThis.__mountEarn = () => render(<EarnPage />);
      else render(<EarnPage />);`,loader:'tsx',resolveDir:root},
    bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',jsx:'automatic',
    outdir:resolve(root,'test-results','earn-form-harness'),absWorkingDir:root,loader:{'.module.css':'local-css'},
    plugins:[{name:'earn-fixtures',setup(build:{
      onResolve:(options:{filter:RegExp},callback:(args:{path:string}) => unknown) => void;
      onLoad:(options:{filter:RegExp;namespace:string},callback:(args:{path:string}) => unknown) => void;
    }) {
      build.onResolve({filter:/^(@\/|next\/)/},({path}) => {
        if(mocks[path]) return {path,namespace:'fixture'};
        const base=resolve(root,'src',path.slice(2));
        return {path:[base,`${base}.ts`,`${base}.tsx`].find(existsSync) ?? base};
      });
      // A fixture re-exports a real module by a fixed alias, never by a path spliced into its source.
      build.onResolve({filter:/^real:/},({path}) => {
        const base=resolve(root,'src',path.slice('real:'.length));
        return {path:[`${base}.tsx`,`${base}.ts`].find(existsSync) ?? base};
      });
      build.onLoad({filter:/.*/,namespace:'fixture'},({path}) => ({contents:mocks[path],loader:'tsx',resolveDir:root}));
    }}],
  });
  script=result.outputFiles.find(file => file.path.endsWith('.js'))!.text;
  css=result.outputFiles.find(file => file.path.endsWith('.css'))!.text;
});

async function mount(page:Page,resume=true,slippage='2',mode:'withdraw'|'deposit'='withdraw',fixture:{token?:string;instant?:boolean;shares?:string;noExternal?:boolean;configFailure?:boolean;productStyles?:boolean}={}) {
  await page.route('http://earn.test/**',route => route.request().resourceType() !== 'document' ? route.fallback() : route.fulfill({body:'<!doctype html><html><head></head><body><div id="root"></div></body></html>',contentType:'text/html'}));
  await page.route(/\/token-icons\/[a-z0-9-]+\.(?:png|svg)$/, route => route.fulfill({ path: resolve(root, 'public', new URL(route.request().url()).pathname.slice(1)) }));
  const shares = fixture.shares !== undefined ? `fixtureShares=${fixture.shares}` : '';
  const external = [fixture.noExternal ? 'fixtureNoExternal=1' : '', fixture.configFailure ? 'fixtureConfigFailure=1' : ''].filter(Boolean).join('&');
  await page.goto(`http://earn.test/earn${resume ? `?fxDraft=fixture${mode === 'deposit' ? '&fixtureMode=deposit' : ''}${slippage === '2' ? '' : `&fixtureSlippage=${slippage}`}${fixture.token ? `&fixtureToken=${fixture.token}` : ''}${fixture.instant === false ? '&fixtureInstant=false' : ''}${shares ? `&${shares}` : ''}${external ? `&${external}` : ''}` : shares || external ? `?${[shares, external].filter(Boolean).join('&')}` : ''}`);
  await page.evaluate(() => localStorage.setItem('fxaeon.settings.v1',JSON.stringify({slippageBps:50,gasTier:'standard'})));
  const font = readFileSync(resolve(root, 'src/app/fonts/inter-latin.woff2')).toString('base64');
  if (fixture.productStyles) {
    await page.addStyleTag({ content: globalCss + '\n' + css });
  } else {
    await page.addStyleTag({content:`@font-face{font-family:Inter;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900;font-display:swap}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}*{box-sizing:border-box}body{margin:0;background:#0b0d10;color:#f5f6f8;font-family:Inter,Arial,sans-serif;--font-sans:Inter,Arial,sans-serif;--fs-small:14px;--fs-caption:12px;--text:#f5f6f8;--mut:#a6a9b0;--surface:#16181d;--surface-2:#20232a;--surface-3:#242832;--line:#2b2e36;--bg:#0b0d10;--success:#44c592;--accent:#4f86ff;--mint:#4f86ff;--mint-text:#7aa3ff;--focus-ring:#9abaff;--radius-sm:8px;--dur-fast:0ms}button{font:inherit;border:0;padding:0;cursor:pointer;background:transparent;color:inherit}.amount-control{background:#16181d;border:1px solid #2b2e36;border-radius:18px;padding:12px}.amount-control input{display:block;width:100%;min-height:44px;background:transparent;color:inherit;border:0;font-size:26px}.amount-control small{display:block;margin-top:8px;color:#a6a9b0}.segmented{display:flex;min-height:44px;flex:1;border-radius:14px;background:#16181d}.segmented-option{flex:1;min-height:44px;border-radius:12px;color:inherit}${css}`});
  }
  await page.addScriptTag({content:script});
  if(resume) await expect(page.getByRole('region',{name:'Earn review'})).toContainText(`Review slippage: ${fixture.token === 'fxUSDBasePool' || mode === 'withdraw' && fixture.instant === false ? '' : slippage}%`);
  else await expect(page.getByRole('textbox', { name: /^Amount in / })).toBeVisible();
}
async function openSettings(page:Page,percent:string) {
  await page.getByRole('button',{name:`Transaction settings, ${percent}% slippage`,exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Transaction settings',exact:true});
  await expect(dialog.getByRole('textbox',{name:'Slippage tolerance percentage'})).toHaveValue(percent);
  // The dialog places its initial focus a frame after it paints; let that land
  // before typing, as a person would, so every run starts from the same state.
  await expect(dialog.getByRole('button',{name:'Close transaction settings',exact:true})).toBeFocused();
  return dialog;
}
async function storedSlippage(page:Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('fxaeon.settings.v1')!).slippageBps);
}

test('disconnected Earn keeps share-denominated vault assets in details, not the USD overview', async ({ page }) => {
  await page.addInitScript(() => {
    const state = globalThis as typeof globalThis & { __earnConfigGate?: Promise<void>; __releaseEarnConfig?: () => void };
    state.__earnConfigGate = new Promise<void>(resolve => { state.__releaseEarnConfig = resolve; });
  });
  await mount(page, false);
  await page.evaluate(() => (globalThis as any).__earnHarness.disconnect());
  const overview = page.getByRole('region', { name: 'fxSAVE vault overview', exact: true });
  await expect(page.getByRole('region', { name: 'Your fxSAVE earnings', exact: true })).toHaveCount(0);
  await expect(overview.getByText('Total Deposits', { exact: true })).toBeVisible();
  const total = overview.getByRole('heading', { name: '$12.5M', exact: true });
  await expect(total).toBeVisible();
  await page.evaluate(() => (globalThis as any).__releaseEarnConfig());
  await expect(overview.locator('small').filter({ hasText: 'fxSP' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Configuration', exact: true }).click();
  const details = page.getByRole('region', { name: 'Vault details & transparency', exact: true });
  const assets = details.locator('dl > div').filter({ hasText: 'Total vault assets' });
  await expect(assets).toContainText('1,000 fxSP');
  await expect(assets.locator('dd span')).toHaveAttribute('title', '1000 fxSP');
  await expect(total).toBeVisible();
});

for (const phase of ['cold', 'pending at handoff', 'warm'] as const) {
  test(`Earn provider shell shares the public quote with the page: ${phase}`, async ({ page }, info) => {
    const observedAt = Date.now();
    await page.clock.setFixedTime(observedAt);
    await page.setViewportSize({ width: 368, height: 800 });
    const host = 'https://fxaeon.pages.dev';
    const feed: import('@playwright/test').Route[] = [];
    // Exercise the deployed preload URL, credentials and JSON transport. All
    // responses are local fixtures, and provider readiness is controlled independently.
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === host + '/earn') return route.fulfill({ contentType: 'text/html',
        headers: { Link: '</api/fxsave-apy>; rel=preload; as=fetch; crossorigin=anonymous' },
        body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>' });
      if (url === host + '/api/fxsave-apy') { feed.push(route); return; }
      return route.abort();
    });
    await page.goto(host + '/earn', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => feed.length).toBe(1);
    await page.evaluate(({ warm, observedAt, key }) => {
      (window as any).__earnStartup = true;
      if (warm) localStorage.setItem(key, JSON.stringify({ apy: 0, tvlUsd: 0, observedAt: observedAt - 10_000 }));
    }, { warm: phase === 'warm', observedAt, key: FX_SAVE_MARKET_KEY });
    await page.addStyleTag({ content: globalCss + '\n' + css });
    await page.addScriptTag({ content: script });
    const figures = page.locator('[class*="balanceTop"]');
    const apy = figures.locator('strong');
    const tvl = figures.locator('h2');
    const overview = page.getByRole('region', { name: 'fxSAVE vault overview' });
    await expect(figures.locator('.skeleton')).toHaveCount(2);
    const measure = async () => {
      const heights = [];
      for (const width of [320, 368, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        heights.push((await figures.boundingBox())!.height);
      }
      await page.setViewportSize({ width: 368, height: 800 });
      return heights;
    };
    const before = await measure();
    const warm = phase === 'warm';
    const apyText = warm ? '0.00%' : '6.25%';
    const tvlText = warm ? '$0' : '$12.5M';
    await page.evaluate(() => (window as any).__hydrateEarn());
    const fulfill = () => feed[0].fulfill({ headers: { 'Cache-Control': 'no-store' },
      json: { apy: 6.25, tvlUsd: 12_500_000, observedAt } });
    if (phase === 'cold') await fulfill();
    if (phase !== 'pending at handoff') {
      await expect(apy).toHaveText(apyText);
      await expect(tvl).toHaveText(tvlText);
      await expect(overview).toHaveCount(0);
      const after = await measure();
      after.forEach((height, i) => expect(Math.abs(height - before[i])).toBeLessThanOrEqual(1));
    } else {
      await expect(figures.locator('.skeleton')).toHaveCount(2);
      // Wait until the shell's consumer has actually joined the preload.
      await expect.poll(() => page.evaluate(() => (window as any).__earnShellReads ?? 0)).toBe(1);
    }
    await page.evaluate(() => (window as any).__mountEarn());
    if (phase === 'pending at handoff') {
      await expect(overview.getByRole('status', { name: 'Loading fxSAVE APY' })).toBeAttached();
      await fulfill();
    }
    await expect(overview.getByText(apyText, { exact: true })).toBeVisible();
    await expect(overview.getByText(tvlText, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as any).__hydrationErrors)).toEqual([]);
    expect(await page.evaluate(() => (window as any).__earnShellReads ?? 0)).toBe(warm ? 0 : 1);
    expect(feed).toHaveLength(1);
    await info.attach('quote-handoff', { contentType: 'application/json',
      body: JSON.stringify({ phase, providerFigureHeights: before, quoteRequests: feed.length }) });
  });
}

test('Earn reload restores public figures while a different wallet and live vault terms are pending', async ({ page }) => {
  const start = Date.now();
  await page.clock.setFixedTime(start);
  await mount(page, false);
  const summary = page.getByRole('region', { name: 'fxSAVE vault overview' });
  const supply = summary.getByRole('definition');
  const withdraw = page.getByRole('button', { name: 'Withdraw', exact: true }).first();
  await expect(supply).toHaveText('1,000 fxSAVE');
  await expect(summary).toContainText('6.25%');
  await withdraw.click();
  await expect(page.locator('.amount-control [title="600 fxSAVE"]')).toBeVisible();

  await page.addInitScript(() => {
    const fixture = window as any;
    fixture.__earnWalletAddress = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    fixture.__overviewFixture = { apy: 0, tvlUsd: 0, supply: 987n };
    fixture.__earnConfigGate = new Promise(resolve => { fixture.__releaseConfig = resolve; });
    fixture.__earnBalanceGate = new Promise(resolve => { fixture.__releaseBalance = resolve; });
    fixture.__earnMarketGate = new Promise(resolve => { fixture.__releaseMarket = resolve; });
  });
  await page.clock.setFixedTime(start + 65_000);
  await page.reload();
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: script });
  await expect(summary).toContainText('6.25%');
  await expect(summary.getByRole('heading', { name: '$12.5M' })).toBeVisible();
  await expect(supply).toHaveText('1,000 fxSAVE');
  await withdraw.click();
  const amount = page.getByRole('textbox', { name: 'Amount in fxSAVE' });
  await amount.fill('1');
  const submit = page.locator('.reviewTrigger button');
  await expect(page.locator('.amount-control [title="600 fxSAVE"]')).toHaveCount(0);
  await expect(submit).toBeDisabled();
  await page.evaluate(() => (window as any).__releaseBalance());
  await expect(page.locator('.amount-control [title="2 fxSAVE"]')).toBeVisible();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => (window as any).__releaseMarket());
  await expect(summary).toContainText('0.00%');
  await expect(summary.getByRole('heading', { name: '$0', exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();
  await expect(supply).toHaveText('1,000 fxSAVE');
  await page.evaluate(() => (window as any).__releaseConfig());
  await expect(supply).toHaveText('987 fxSAVE');
  await expect(submit).toBeEnabled();
  await submit.click();
  expect(await page.evaluate(() => (window as any).__earnHarness.plans.map((p: { userAddress: string }) => p.userAddress)))
    .toEqual(['0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb']);
});

test('failed revalidation never extends cached Earn figures or enables review', async ({ page }) => {
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 10_000);
  await mount(page, false);
  const summary = page.getByRole('region', { name: 'fxSAVE vault overview' });
  await expect(summary.getByRole('definition')).toHaveText('1,000 fxSAVE');
  await expect(summary).toContainText('6.25%');
  // Jump without firing the first page's refresh timers. Both stored reads
  // have one second left when the next page starts.
  await page.clock.setSystemTime(start + 309_000);
  // Use fixed rejected reads so recovery and explicit retry cannot mint another observation.
  await page.addInitScript(() => {
    const fail = { then: (_resolve: unknown, reject: (e: Error) => void) => reject(new Error('Fixture unavailable')) };
    (window as any).__earnMarketGate = fail;
    (window as any).__earnConfigGate = fail;
  });
  await page.reload();
  await page.addScriptTag({ content: script });
  await expect(summary.getByRole('definition')).toHaveText('1,000 fxSAVE');
  await page.getByRole('textbox', { name: 'Amount in fxUSD' }).fill('1');
  await expect(page.getByRole('button', { name: 'Retry check', exact: true })).toBeEnabled();
  await page.clock.fastForward(1_000);
  await expect(summary.getByRole('status', { name: 'fxSAVE APY unavailable' })).toBeAttached();
  await expect(summary.getByRole('status', { name: 'Total supply unavailable' })).toBeAttached();
  await expect(summary.getByRole('heading', { name: '$12.5M' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry check', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__earnHarness.plans)).toEqual([]);
});

for (const mode of ['deposit', 'withdraw'] as const) {
  test(`Pending and failed vault reads keep ${mode} controls anchored and block planning`, async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 900 });
    await page.addInitScript(() => { (window as any).__earnRpc = true; });
    const calls: import('@playwright/test').Route[] = [];
    await page.route('**/fixture-rpc', route => { calls.push(route); });
    await mount(page, false);
    const globals = await page.addStyleTag({ content: globalCss });
    await globals.evaluate(node => document.head.prepend(node));
    if (mode === 'withdraw') await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    const input = page.getByRole('textbox', { name: /^Amount in / });
    const submit = page.locator('.reviewTrigger button');
    const chart = page.getByRole('region', { name: 'fxSAVE performance' });
    await input.fill('12');
    await expect.poll(() => calls.length).toBe(1);
    const overview = page.getByRole('region', { name: 'fxSAVE vault overview' });
    await expect(overview.getByRole('status', { name: 'Loading total supply' })).toBeAttached();
    await expect(submit).toBeDisabled();
    if (mode === 'deposit') await expect(page.getByRole('region', { name: 'Deposit outcome' })).toContainText('24 fxSAVE');
    await page.evaluate(() => document.fonts.ready);
    const record = trackFormLandmarks(page, info, {
      input, submit, chartHeader: chart.locator('header'),
      metric: chart.getByRole('group', { name: 'Performance metric' }),
      range: chart.getByRole('group', { name: 'Performance range' }),
    });
    await record('loading');
    const check = async (phase: 'failed' | 'retry' | 'recovered') => {
      await record(phase);
      await expect(input).toHaveValue('12');
      expect(await page.evaluate(() => (window as any).__earnHarness.plans.length)).toBe(0);
    };
    const call = calls[0].request().postDataJSON();
    expect(call.method).toBe('eth_call');
    expect(call.params[0].to.toLowerCase()).toBe(FX_SAVE_TOKEN_ADDRESS.toLowerCase());
    expect(call.params[0].data).toBe('0x18160ddd');
    expect(call.params[1]).toBe('latest');
    await calls[0].fulfill({ json: { jsonrpc: '2.0', id: call.id, error: { code: -32000, message: 'Archive read timed out' } } });
    await expect(overview.getByRole('status', { name: 'Total supply unavailable' })).toBeAttached();
    await expect(submit).toHaveText('Retry check');
    await check('failed');
    await submit.press('Enter');
    await expect.poll(() => calls.length).toBe(2);
    await expect(submit).toBeDisabled();
    await check('retry');
    const recovery = calls[1].request().postDataJSON();
    await calls[1].fulfill({ json: { jsonrpc: '2.0', id: recovery.id, result: '0x' + (1234n * 10n**18n).toString(16).padStart(64, '0') } });
    await expect(overview.getByRole('definition')).toHaveText('1,234 fxSAVE');
    await expect(submit).toBeEnabled();
    await check('recovered');
  });
}

test('missing withdrawal terms have one retry and recover without losing the amount', async ({ page }) => {
  await mount(page, false, '2', 'withdraw', { configFailure: true });
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('12.3456789');
  await expect(page.getByText('Vault configuration unavailable', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Cooldown and fee unavailable.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Cooldown unavailable', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /^Instant/ })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Instant fee unavailable' })).toBeAttached();
  await expect(page.getByRole('region', { name: 'Withdrawal outcome' }).getByRole('button', { name: /retry/i })).toHaveCount(0);
  const retry = page.getByRole('button', { name: 'Retry check', exact: true });
  await expect(retry).toHaveCount(1);
  await retry.click();
  await expect(page.getByRole('radio', { name: /After cooldown.*1h/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Instant/ })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ })).toHaveValue('12.3456789');
  await expect(retry).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Review withdrawal', exact: true })).toBeEnabled();
});

test('missing vault configuration keeps its values unknown until the header retry succeeds', async ({ page }) => {
  await mount(page, false, '2', 'deposit', { configFailure: true });
  await page.getByRole('button', { name: 'Configuration', exact: true }).click();
  const details = page.getByRole('region', { name: 'Vault details & transparency', exact: true });
  const rate = details.locator('dl > div').filter({ hasText: 'Exchange Rate' }).locator('dd');
  await expect(rate.getByRole('status', { name: 'Exchange Rate unavailable' })).toBeAttached();
  await expect(page.getByText('Vault configuration unavailable', { exact: true })).toHaveCount(0);
  const retry = details.locator('header').getByRole('button', { name: 'Retry vault configuration' });
  await retry.press('Enter');
  await expect(rate).toContainText('1 fxSAVE ≈');
  await expect(retry).toHaveCount(0);
});

test('routed deposits offer and forward slippage; direct fxSP deposits do not', async ({ page }) => {
  await mount(page, false);
  for (const token of ['fxUSD', 'usdc', 'fxUSDBasePool']) {
    await page.getByLabel('Earn asset', { exact: true }).selectOption(token);
    // The SDK's deposit floor is stated in the review; the form adds no helper copy for it.
    await expect(page.getByText(/slippage|share minimum/i)).toHaveCount(0);
    await page.getByRole('button', { name: token === 'fxUSDBasePool' ? 'Transaction settings, Standard speed' : 'Transaction settings, 0.5% slippage', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Transaction settings', exact: true });
    if (token === 'fxUSDBasePool') await expect(dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' })).toHaveCount(0);
    else await expect(dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' })).toHaveValue('0.5');
    await dialog.getByRole('button', { name: 'Close transaction settings' }).click();
    await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('10');
    await page.getByRole('button', { name: 'Review deposit', exact: true }).click();
    const plan = await page.evaluate(() => {
      const harness = globalThis as typeof globalThis & { __earnHarness: { plans: Array<{ slippage?: number; tokenIn: string }> } };
      return harness.__earnHarness.plans.at(-1);
    });
    expect(plan?.tokenIn).toBe(token);
    if (token === 'fxUSDBasePool') expect(plan).not.toHaveProperty('slippage');
    else expect(plan?.slippage).toBe(0.5);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
  }
  expect(await storedSlippage(page)).toBe(50);
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(page.getByRole('radio', { name: /After cooldown/ })).toBeChecked();
  await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
  await openSettings(page, '0.5');
});

test('a resumed routed deposit retains its precise selected slippage', async ({ page }) => {
  await mount(page, true, '0.291', 'deposit');
  expect(await latestPlan(page)).toMatchObject({ tokenIn: 'fxUSD', slippage: 0.291 });
});

test('Earn shows disabled deposit and withdrawal presets until a balance is available and preserves the entered amount', async ({ page }) => {
  await mount(page, false);
  await page.evaluate(() => (globalThis as typeof globalThis & { __earnHarness: { disconnect: () => void } }).__earnHarness.disconnect());
  await expect(page.getByRole('button', { name: 'Connect wallet', exact: true })).toBeVisible();
  const shortcuts = page.getByRole('group', { name: 'Amount shortcuts' });
  const buttons = shortcuts.getByRole('button');
  await expect(buttons).toHaveText(['25%', '50%', '75%', 'Max']);
  await expect(shortcuts.getByRole('button', { disabled: true })).toHaveCount(4);
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Amount in fxSAVE' })).toBeVisible();
  await expect(buttons).toHaveText(['25%', '50%', '75%', 'Max']);
  await expect(shortcuts.getByRole('button', { disabled: true })).toHaveCount(4);
  await expect(shortcuts.getByRole('button', { name: 'Use all' })).toBeDisabled();
  await page.getByRole('button', { name: 'Deposit', exact: true }).click();
  await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('12');
  const outcome = page.getByRole('region', { name: 'Deposit outcome' });
  await expect(outcome.getByText('Estimated output', { exact: true })).toBeVisible();
  await expect(outcome.getByText('24 fxSAVE', { exact: true })).toBeVisible();
  await expect(page.getByText(/No fxUSD available|No fxSAVE yet/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Connect wallet', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ })).toHaveValue('12');
  await expect(outcome).toContainText('24 fxSAVE');
  await expect(page.getByRole('button', { name: 'Review deposit', exact: true })).toBeEnabled();
  await expect(shortcuts.getByRole('button', { disabled: false })).toHaveCount(4);
  await shortcuts.getByRole('button', { name: '25%' }).click();
  await expect(shortcuts.getByRole('button', { name: '25%' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'Amount in fxUSD' })).toHaveValue('250');
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(shortcuts.getByRole('button', { disabled: false })).toHaveCount(4);
  await shortcuts.getByRole('button', { name: 'Use all' }).click();
  await expect(shortcuts.getByRole('button', { name: 'Use all' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'Amount in fxSAVE' })).toHaveValue('600');
});

test('disconnected Earn retries one failed public quote for the same amount without planning', async ({ page }) => {
  await page.clock.install();
  await mount(page, false);
  await page.evaluate(() => {
    const app = globalThis as typeof globalThis & { __earnHarness: { disconnect: () => void }; __earnQuoteFailOnce: boolean; __earnQuoteCalls: number };
    app.__earnHarness.disconnect();
    app.__earnQuoteFailOnce = true;
    app.__earnQuoteCalls = 0;
  });
  await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('12');
  await page.clock.runFor(250);
  await expect(page.getByRole('region', { name: 'Deposit outcome' }).getByRole('status', { name: 'Deposit estimate unavailable' })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Connect wallet', exact: true })).toBeVisible();
  await page.clock.runFor(15_100);
  await expect(page.getByRole('region', { name: 'Deposit outcome' })).toContainText('24 fxSAVE');
  await expect(page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ })).toHaveValue('12');
  const state = await page.evaluate(() => {
    const app = globalThis as typeof globalThis & { __earnHarness: { plans: unknown[] }; __earnQuoteCalls: number };
    return { quoteCalls: app.__earnQuoteCalls, plans: app.__earnHarness.plans.length };
  });
  expect(state).toEqual({ quoteCalls: 2, plans: 0 });
});

test('pending deposit keeps the exact input and a quiet empty estimate, then shows the full quote in either unit', async ({ page }) => {
  await page.addInitScript(() => {
    const app = window as any;
    app.__earnFreshPrices = true;
    app.__earnQuoteGate = new Promise<void>(resolve => { app.__releaseQuote = resolve; });
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await mount(page, false, '2', 'deposit');
  const input = page.getByRole('textbox', { name: 'Amount in fxUSD' });
  const form = page.locator('[data-flow-stage]').first();
  const outcome = form.getByRole('region', { name: 'Deposit outcome' });
  await input.fill('12.000000000000000001');
  await expect.poll(() => page.evaluate(() => (window as any).__earnQuoteCalls)).toBe(1);
  await expect(input).toHaveValue('12.000000000000000001');
  await expect(outcome.getByRole('status', { name: 'Loading deposit estimate' })).toBeAttached();
  await expect(outcome).not.toContainText(/Estimate unavailable|0 fxSAVE/);
  await page.evaluate(() => (window as any).__releaseQuote());
  await expect(outcome).toContainText('24.000000000000000002 fxSAVE');
  await expect(outcome.getByRole('button', { name: /Estimated USD value/ })).toBeVisible();
  await outcome.getByRole('button', { name: /Estimated USD value/ }).click();
  await expect(outcome.locator('[data-amount-unit="usd"]')).toContainText('$24.00');
  await expect(outcome.getByRole('button', { name: '24.000000000000000002 fxSAVE' })).toBeVisible();
  await expect(form).not.toContainText('≈');
  expect(await form.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('resumed stable deposits apply selected slippage to the reviewed fxSP minimum', async ({ page }) => {
  const requireSdk = createRequire(resolve(root, 'package.json'));
  const sdkDirectory = process.env.FXSAVE_TEST_SDK_DIST ?? dirname(requireSdk.resolve('@aladdindao/fx-sdk'));
  const { FxSdk: Sdk } = requireSdk(resolve(sdkDirectory, 'index.cjs')) as { FxSdk: typeof FxSdk };
  const abi = parseAbi([
    'function allowance(address owner,address spender) view returns (uint256)',
    'function queryConvert(uint256 amount,uint256 encoding,uint256[] routes) view returns (uint256)',
    'function previewDeposit(address token,uint256 amount) view returns (uint256)',
    'function convertToAssets(uint256 shares) view returns (uint256)',
    'function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[] returnData)',
    'function depositToFxSave((address tokenIn,uint256 amount,address target,bytes data,uint256 minOut,bytes signature) params,address tokenOut,uint256 minShares,address receiver)',
  ]);
  function read(data: Hex): Hex {
    const decoded = decodeFunctionData({ abi, data });
    switch (decoded.functionName) {
      case 'aggregate3': return encodeFunctionResult({ abi, functionName: 'aggregate3', result: decoded.args[0].map(call => ({ success: true, returnData: read(call.callData) })) });
      case 'allowance': return encodeFunctionResult({ abi, functionName: 'allowance', result: 1000n * 10n ** 18n });
      case 'queryConvert': return encodeFunctionResult({ abi, functionName: 'queryConvert', result: 0n });
      case 'previewDeposit': return encodeFunctionResult({ abi, functionName: 'previewDeposit', result: 10n * 10n ** 18n });
      case 'convertToAssets': return encodeFunctionResult({ abi, functionName: 'convertToAssets', result: 10n ** 18n });
      default: throw new Error(`Unexpected fixture read: ${decoded.functionName}`);
    }
  }
  const sdk = new Sdk({ chainId: 1, rpcUrl: 'https://example.invalid', rpcTransport: custom({
    request: async ({ method, params }) => {
      if (method === 'eth_getTransactionCount') return '0x4';
      if (method === 'eth_call') return read((params as [{ data: Hex }])[0].data);
      throw new Error(`Unexpected fixture RPC: ${method}`);
    },
  }, { retryCount: 0 }) as unknown as FxSdkConfig['rpcTransport'] });
  // The review shell is a fixture, but its displayed floor comes from actual
  // installed SDK calldata, with all chain reads supplied in memory.
  await page.exposeFunction('__quoteDepositFixture', async (input: { tokenIn: 'fxUSD'; amount: string; slippage: number }) => {
    const plan = await sdk.depositFxSave({ userAddress: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', tokenIn: input.tokenIn, amount: BigInt(input.amount), slippage: input.slippage });
    const decoded = decodeFunctionData({ abi, data: plan.txs.at(-1)!.data as Hex });
    if (decoded.functionName !== 'depositToFxSave') throw new Error('Expected routed deposit');
    return { minimumFxSP: formatUnits(decoded.args[2], 18) };
  });
  await mount(page, true, '2', 'deposit');
  await expect(page.getByRole('region', { name: 'Earn review' })).toContainText('Minimum fxSP: 9.8');
  expect(await storedSlippage(page)).toBe(50);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = await openSettings(page, '2');
  await dialog.getByRole('radio', { name: '0.5%', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close transaction settings' }).click();
  await page.getByRole('button', { name: 'Review deposit', exact: true }).click();
  const review = page.getByRole('region', { name: 'Earn review' });
  await expect(review).toContainText('Review slippage: 0.5%');
  await expect(review).toContainText('Minimum fxSP: 9.95');
  expect(await storedSlippage(page)).toBe(50);
});

test('resumed slippage is displayed, preserved by gas edits and used by review',async ({page}) => {
  await mount(page);
  await expect(page).toHaveURL('http://earn.test/earn');
  expect(await storedSlippage(page)).toBe(50);
  await page.getByRole('button',{name:'Edit',exact:true}).click();
  let dialog=await openSettings(page,'2');
  await expect(dialog.getByRole('radio',{name:'2%',exact:true})).toHaveAttribute('aria-checked','true');
  await dialog.getByRole('textbox',{name:'Slippage tolerance percentage'}).focus();
  await dialog.getByRole('radio',{name:/Fast/}).click();
  expect(await storedSlippage(page)).toBe(50);
  await expect(dialog.getByRole('textbox',{name:'Slippage tolerance percentage'})).toHaveValue('2');
  await dialog.getByRole('button',{name:'Close transaction settings'}).click();
  await page.getByRole('button',{name:'Review withdrawal',exact:true}).click();
  await expect(page.getByRole('region',{name:'Earn review'})).toContainText('Review slippage: 2%');
  expect(await storedSlippage(page)).toBe(50);
  await page.getByRole('button',{name:'Edit',exact:true}).click();
  dialog=await openSettings(page,'2');
  // An explicit choice must apply even when it matches the saved preference.
  await dialog.getByRole('radio',{name:'0.5%',exact:true}).click();
  await expect(dialog.getByRole('textbox',{name:'Slippage tolerance percentage'})).toHaveValue('0.5');
  await dialog.getByRole('button',{name:'Close transaction settings'}).click();
  await page.getByRole('button',{name:'Review withdrawal',exact:true}).click();
  await expect(page.getByRole('region',{name:'Earn review'})).toContainText('Review slippage: 0.5%');
});

test('transaction settings stay beside the form; explicit custom edits persist',async ({page}) => {
  await mount(page);
  await page.getByRole('button',{name:'Edit',exact:true}).click();
  const dialog=await openSettings(page,'2');
  await expect(dialog.getByRole('link')).toHaveCount(0);
  await dialog.getByRole('button',{name:'Close transaction settings'}).click();
  // Viewing and closing settings does not save the resumed draft's 2% value.
  expect(await storedSlippage(page)).toBe(50);
  const editDialog=await openSettings(page,'2');
  const input=editDialog.getByRole('textbox',{name:'Slippage tolerance percentage'});
  await input.fill('0.75'); await input.press('Enter');
  await expect(input).toHaveValue('0.75');
  expect(await storedSlippage(page)).toBe(75);
  await editDialog.getByRole('button',{name:'Close transaction settings'}).click();
  await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('10');
  await page.getByRole('button',{name:'Review withdrawal',exact:true}).click();
  await expect(page.getByRole('region',{name:'Earn review'})).toContainText('Review slippage: 0.75%');
});

test('withdrawals compare the exact fxSAVE balance, and vault details read in their own units',async ({page}) => {
  await mount(page,false,'2','withdraw',{shares:'600123456789000000000'});
  await page.getByRole('button',{name:'Withdraw',exact:true}).click();
  // The field gets the exact share balance: it rounds its own figure down, and
  // its over-balance check must agree with the review's exact limit.
  const amount=page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ });
  await expect(page.locator('.amount-control [title="600.123456789 fxSAVE"]')).toBeVisible();
  await amount.fill('600.123456789');
  await expect(page.getByRole('button',{name:'Review withdrawal',exact:true})).toBeEnabled();
  await amount.fill('600.12345679');
  await expect(page.locator('.reviewTrigger').getByRole('button', { name: 'Insufficient fxSAVE', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Configuration', exact: true }).click();
  const vault=page.getByRole('region',{name:'Vault details & transparency'});
  await expect(vault.locator('dt')).toHaveText([
    'Vault Contract', 'Exchange Rate', 'Total vault assets', 'Total Supply', 'Batch Deposit Threshold',
    'Performance fee', 'Harvester bounty', 'Queued Withdrawal Cooldown', 'Instant Withdrawal Fee',
  ]);
  // fxSAVE's harvester ratio has 1e9 precision: 100000 is 0.01%, not 0%.
  await expect(vault).toContainText('Harvester bounty0.01%');
  await expect(vault).toContainText('Batch Deposit Threshold100 fxSP');
  await expect(vault).not.toContainText(/raw units|Instant-redemption fee/);
  const holdings = page.getByText('Total Deposits', { exact: true });
  await expect(holdings).toHaveCount(1);
  const help = page.getByRole('button', { name: 'About Total Deposits' });
  const [labelBox, helpBox] = await Promise.all([holdings.boundingBox(), help.boundingBox()]);
  expect(helpBox!.x).toBeGreaterThanOrEqual(labelBox!.x + labelBox!.width - 1);
  const holdingsValue = page.locator('[class*="balanceCopy"]').filter({ has: holdings }).locator('h2');
  await expect(holdingsValue).toHaveText('$12.5M');
  await expect(holdingsValue).toBeVisible();
  await expect(vault.getByText('Total Deposits', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Total fxSAVE vault value', { exact: true })).toHaveCount(0);
});

test('the settings popover fits a 320px phone without clipping a row',async ({page}) => {
  await page.setViewportSize({width:320,height:640});
  await mount(page,false);
  await page.getByRole('button',{name:'Withdraw',exact:true}).click();
  await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
  const dialog=await openSettings(page,'0.5');
  await expect(dialog.getByRole('radiogroup',{name:'Network speed'})).toBeVisible();
  const clipped=await dialog.evaluate((panel) => {
    const edge=panel.getBoundingClientRect().right;
    return [...panel.querySelectorAll('h3,p,button,input,label')].filter((element) => element.getBoundingClientRect().right > edge + 1).map((element) => element.textContent || element.tagName);
  });
  expect(clipped).toEqual([]);
});

test('transaction setting radio groups support arrow, Home and End keys with one tab stop', async ({ page }) => {
  await mount(page, false);
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
  const dialog = await openSettings(page, '0.5');
  const slippage = dialog.getByRole('radiogroup', { name: 'Max slippage' });
  const slippageValues = ['0.1%', '0.5%', '1%', '2%'];
  const selectedSlippage = (value: string) => slippage.getByRole('radio', { name: value, exact: true });

  await expect(selectedSlippage('0.5%')).toHaveAttribute('tabindex', '0');
  for (const value of ['0.1%', '1%', '2%']) await expect(selectedSlippage(value)).toHaveAttribute('tabindex', '-1');
  await selectedSlippage('0.5%').focus();
  await page.keyboard.press('ArrowRight');
  await expect(selectedSlippage('1%')).toBeFocused();
  await expect(selectedSlippage('1%')).toHaveAttribute('aria-checked', 'true');
  await expect(selectedSlippage('1%')).toHaveAttribute('tabindex', '0');
  await page.keyboard.press('End');
  await expect(selectedSlippage('2%')).toBeFocused();
  await expect(selectedSlippage('2%')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Home');
  await expect(selectedSlippage('0.1%')).toBeFocused();
  await expect(selectedSlippage('0.1%')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(selectedSlippage('2%')).toBeFocused();
  await expect(selectedSlippage('2%')).toHaveAttribute('aria-checked', 'true');

  const speed = dialog.getByRole('radiogroup', { name: 'Network speed' });
  const selectedSpeed = (value: string) => speed.getByRole('radio', { name: new RegExp(`^${value}\\b`) });
  await expect(selectedSpeed('Standard')).toHaveAttribute('tabindex', '0');
  await selectedSpeed('Standard').focus();
  await page.keyboard.press('ArrowRight');
  await expect(selectedSpeed('Fast')).toBeFocused();
  await expect(selectedSpeed('Fast')).toHaveAttribute('aria-checked', 'true');
  await expect(selectedSpeed('Fast')).toHaveAttribute('tabindex', '0');
  await page.keyboard.press('End');
  await expect(selectedSpeed('Rapid')).toBeFocused();
  await expect(selectedSpeed('Rapid')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Home');
  await expect(selectedSpeed('Standard')).toBeFocused();
  await expect(selectedSpeed('Standard')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(selectedSpeed('Rapid')).toBeFocused();
  await expect(selectedSpeed('Rapid')).toHaveAttribute('aria-checked', 'true');

  expect(slippageValues).toHaveLength(await slippage.getByRole('radio').count());
  expect(await speed.getByRole('radio').evaluateAll((radios) => radios.filter((radio) => radio.tabIndex === 0).length)).toBe(1);
  expect(await slippage.getByRole('radio').evaluateAll((radios) => radios.filter((radio) => radio.tabIndex === 0).length)).toBe(1);
});

test('vault total supply remains readable below both figures at regular and enlarged text sizes', async ({ page }, info) => {
  await page.addInitScript(() => { (window as any).__overviewFixture = { apy: 6.71, tvlUsd: 25_550_000, supply: 22_531_270n }; });
  await mount(page, false);
  const overview = page.getByRole('region', { name: 'fxSAVE vault overview' });
  const supply = overview.getByRole('definition');
  await expect(supply).toHaveText('22,531,270 fxSAVE');
  await expect(overview.getByRole('term')).toHaveText('Total supply');
  const deposits = overview.getByRole('heading', { name: '$25.55M' });
  await expect(overview.getByText('6.71%', { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 482, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const top = await deposits.boundingBox();
    expect((await supply.boundingBox())!.y).toBeGreaterThan(top!.y + top!.height);
    for (const enlarged of [false, true]) {
      const geometry = await supply.evaluate((element, enlarge) => {
        element.style.fontSize = enlarge ? '24px' : '';
        const range = document.createRange();
        range.selectNodeContents(element);
        const lines = [...range.getClientRects()];
        const column = element.parentElement!.getBoundingClientRect();
        const label = element.getBoundingClientRect();
        return {
          lines: lines.length,
          contained: lines.every(line => line.left >= column.left - 1 && line.right <= column.right + 1
            && line.top >= label.top - 1 && line.bottom <= label.bottom + 1),
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      }, enlarged);
      if (!enlarged) expect(geometry.lines, `supply caption at ${width}px`).toBe(1);
      expect(geometry.contained).toBe(true);
      expect(geometry.overflow).toBe(false);
      if (!enlarged) await overview.screenshot({ path: info.outputPath(`overview-${width}.png`) });
    }
  }
});

test('APY history has a 44px click target beside its independent help control', async ({ page }) => {
  await mount(page, false);
  const overview = page.getByRole('region', { name: 'fxSAVE vault overview' });
  const history = overview.getByRole('button', { name: 'View yield history' });
  const help = overview.getByRole('button', { name: 'About APY' });
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await history.scrollIntoViewIfNeeded();
    const bounds = await history.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const hit = (x: number) => button.contains(document.elementFromPoint(x, rect.top + rect.height / 2));
      return { width: rect.width, height: rect.height, right: rect.right, hitEdges: hit(rect.left + 1) && hit(rect.right - 1) };
    });
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.hitEdges).toBe(true);
    expect(bounds.right).toBeLessThanOrEqual((await help.boundingBox())!.x + 1);
  }
  await history.click();
  await expect(page.getByRole('button', { name: 'Performance', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('Earn summary keeps two normal columns and separates enlarged APY and balance figures', async ({ page }, info) => {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 770 });
    await mount(page, false);
    const summary = page.locator('[class*="balanceTop"]');
    const geometry = () => summary.evaluate(element => {
      const columns = [...element.children].map(child => child.getBoundingClientRect());
      const figures = [...element.querySelectorAll('strong,h2')].map(figure => {
        const range = document.createRange(); range.selectNodeContents(figure);
        return [...range.getClientRects()].map(rect => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }));
      });
      return { sameRow: Math.abs(columns[0].top - columns[1].top) < 1,
        stacked: columns[0].bottom <= columns[1].top,
        overlap: figures[0].some(a => figures[1].some(b => Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)),
        overflow: element.scrollWidth > element.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth };
    });
    expect(await geometry()).toEqual({ sameRow: true, stacked: false, overlap: false, overflow: false });
    await summary.screenshot({ path: info.outputPath(`earn-summary-${width}.png`) });
    if (width === 1280) continue;
    await summary.locator('*').evaluateAll(nodes => {
      const text = nodes.filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
        .map(element => ({ element: element as HTMLElement, size: Number.parseFloat(getComputedStyle(element).fontSize) }));
      for (const { element, size } of text) element.style.setProperty('font-size', `${size * 2}px`, 'important');
    });
    expect(await geometry()).toEqual({ sameRow: false, stacked: true, overlap: false, overflow: false });
    await summary.screenshot({ path: info.outputPath(`earn-summary-${width}-text200.png`) });
  }
});

test('Earn contract actions and metadata fit one row including after copying and enlarging text', async ({ page }) => {
  await mount(page, false);
  const header = page.locator('header').filter({ has: page.getByRole('heading', { name: 'fxSAVE', exact: true }) });
  const copy = header.getByRole('button', { name: 'Copy fxSAVE vault contract address', exact: true });
  const explorer = header.getByRole('link', { name: 'View fxSAVE vault contract on Etherscan (opens in a new tab)', exact: true });
  const items = [copy, explorer, header.getByText('Ethereum', { exact: true }), header.getByText('Stability Pool', { exact: true })];
  await expect(explorer).toHaveAttribute('href', `https://etherscan.io/address/${FX_SAVE_TOKEN_ADDRESS}`);
  await expect(explorer).toHaveAttribute('target', '_blank');
  await expect(copy).toHaveAttribute('title', FX_SAVE_TOKEN_ADDRESS);
  await expect(page.locator('[class*="balanceTop"]')).toHaveCSS('border-top-width', '0px');
  for (const width of [1280, 362, 319]) {
    await page.setViewportSize({ width, height: 852 });
    await expectMetadataRow(items);
    for (const label of items.slice(2)) {
      expect((await label.boundingBox())!.height, `${await label.innerText()} should fit one line at ${width}px`).toBeLessThan(24);
    }
  }
  // This HTTP harness uses the textarea clipboard fallback.
  await page.evaluate(() => { document.execCommand = command => {
    if (command !== 'copy' || !(document.activeElement instanceof HTMLTextAreaElement)) return false;
    document.body.dataset.copied = document.activeElement.value;
    return true;
  }; });
  await copy.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-copied', FX_SAVE_TOKEN_ADDRESS);
  await expect(header.getByRole('status')).toHaveText('Copied');
  await expectMetadataRow(items);
  await enlargeFormText(page);
  await expectMetadataRow(items);
});

test('Earn places the summary above the form and the detail tabs below it on phones or beside it on desktop', async ({ page }, info) => {
  test.setTimeout(90_000);
  for (const viewport of [{ width: 320, height: 568 }, { width: 393, height: 852 }, { width: 1024, height: 900 }, { width: 1280, height: 900 }]) {
    const { width, height } = viewport;
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mount(page, false, '2', 'deposit', { noExternal: width < 840 });
    const summary = page.getByRole('region', { name: 'fxSAVE vault overview' });
    const duplicateBalance = page.getByText('Your fxSAVE value', { exact: true });
    const form = page.locator('[data-flow-stage]').first();
    const header = page.locator('header').filter({ has: page.getByRole('heading', { name: 'fxSAVE', exact: true }) });
    const address = header.getByRole('button', { name: 'Copy fxSAVE vault contract address' });
    const [titleBox, addressBox, networkBox, poolBox, refreshBox] = await Promise.all([
      header.getByRole('heading').boundingBox(), address.boundingBox(),
      header.getByText('Ethereum', { exact: true }).boundingBox(), header.getByText('Stability Pool', { exact: true }).boundingBox(),
      header.getByRole('button', { name: 'Refresh fxSAVE state' }).boundingBox(),
    ]);
    await expect(header.getByText('ERC-4626 Vault')).toBeVisible();
    await expect(header.getByRole('link', { name: 'View fxSAVE vault contract on Etherscan (opens in a new tab)' })).toHaveAttribute('href', `https://etherscan.io/address/${FX_SAVE_TOKEN_ADDRESS}`);
    expect(addressBox!.y).toBeGreaterThanOrEqual(titleBox!.y + titleBox!.height - 1);
    expect(addressBox!.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(networkBox!.y - poolBox!.y)).toBeLessThan(2);
    const standard = await header.getByText('ERC-4626 Vault').boundingBox();
    expect(Math.abs(titleBox!.y + titleBox!.height / 2 - standard!.y - standard!.height / 2)).toBeLessThan(2);
    expect(refreshBox!.height).toBeGreaterThanOrEqual(44);
    await expect(form.locator('label').filter({ hasText: /^Deposit$/ })).toBeVisible();
    if (width === 393) {
      const switcher = form.locator('.segmented');
      const segments = await switcher.locator('.segmented-option').evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().width));
      expect(Math.abs(segments[0] - segments[1])).toBeLessThan(1);
      expect((await switcher.boundingBox())!.height).toBeCloseTo(44, 0);
      expect((await form.getByRole('region', { name: 'Deposit outcome' }).boundingBox())!.height).toBeCloseTo(40, 0);
    }
    const history = page.getByRole('region', { name: 'fxSAVE performance' });
    const [summaryBox, formBox, historyBox] = await Promise.all([summary.boundingBox(), form.boundingBox(), history.boundingBox()]);
    expect(summaryBox).not.toBeNull(); expect(formBox).not.toBeNull(); expect(historyBox).not.toBeNull();
    await expect(duplicateBalance).toHaveCount(0);
    expect(historyBox!.y).toBeGreaterThanOrEqual(summaryBox!.y + summaryBox!.height - 1);
    if (width < 840) expect(historyBox!.y).toBeGreaterThanOrEqual(formBox!.y + formBox!.height - 1);
    const order = await page.evaluate(() => {
      const history = document.querySelector('[aria-label="fxSAVE performance"]')!;
      const form = document.querySelector('[data-flow-stage]')!;
      return Boolean(form.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(order).toBe(true);
    expect(addressBox!.y + addressBox!.height).toBeLessThanOrEqual(formBox!.y + 1);
    expect(summaryBox!.y + summaryBox!.height).toBeLessThanOrEqual(formBox!.y + 1);
    if (width >= 840) {
      expect(Math.abs(summaryBox!.x - formBox!.x)).toBeLessThanOrEqual(2);
      expect(historyBox!.x + historyBox!.width).toBeLessThanOrEqual(formBox!.x);
      expect(Math.abs(historyBox!.x - (await header.boundingBox())!.x)).toBeLessThanOrEqual(2);
    } else {
      expect(addressBox!.y + addressBox!.height).toBeLessThanOrEqual(summaryBox!.y + 1);
      const gap = formBox!.y - summaryBox!.y - summaryBox!.height;
      expect(gap).toBeGreaterThanOrEqual(-1);
      expect(gap).toBeLessThanOrEqual(12);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (width < 840) {
      await history.scrollIntoViewIfNeeded();
      const chart = history.getByRole('slider', { name: 'Explore fxSAVE historical APY', exact: true });
      await expect(chart).toBeVisible();
      const chartHeight = await chart.evaluate(element => element.getBoundingClientRect().height);
      expect(chartHeight, 'Phone chart fits the approved recessed plot').toBeLessThanOrEqual(152);
      const funding = page.getByText('Receive assets on Ethereum', { exact: true });
      await expect(funding).toBeVisible();
      await expect(page.getByText('No fxUSD available', { exact: true })).toHaveCount(0);
      await page.screenshot({ path: info.outputPath(`earn-deposit-${width}x${height}-overview.png`), animations: 'disabled' });
      const amount = page.getByLabel('Amount in fxUSD', { exact: true });
      await amount.scrollIntoViewIfNeeded();
      await expect(amount).toBeInViewport();
      const primary = page.locator('.reviewTrigger .button-primary');
      await primary.evaluate(element => element.scrollIntoView({ block: 'center' }));
      const clearance = await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>('.reviewTrigger .button-primary')!;
        const navigation = document.querySelector<HTMLElement>('nav.mobile-tabbar[aria-label="Primary navigation"]')!;
        return { buttonBottom: button.getBoundingClientRect().bottom, navTop: navigation.getBoundingClientRect().top,
          buttonHeight: button.getBoundingClientRect().height };
      });
      expect(clearance.buttonHeight).toBeGreaterThanOrEqual(44);
      expect(clearance.buttonBottom, 'Primary action clears the fixed phone navigation after scrolling into view').toBeLessThanOrEqual(clearance.navTop + 1);
      await expect(page.locator('.reviewTrigger').getByRole('button', { name: 'Deposit', exact: true })).toBeDisabled();
      await page.screenshot({ path: info.outputPath(`earn-deposit-${width}x${height}-editor.png`), animations: 'disabled' });
      await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await expect(form.locator('label').filter({ hasText: /^Withdraw$/ })).toBeVisible();
      await expect(form.getByRole('textbox', { name: 'Amount in fxSAVE', exact: true })).toBeVisible();
      const methods = page.getByRole('group', { name: 'Withdrawal method' });
      const instant = methods.getByRole('radio', { name: 'Instant 1% fee', exact: true });
      await expect(instant).toBeVisible();
      const instantCard = methods.locator('label').filter({ hasText: 'Instant' });
      await instantCard.evaluate(element => element.scrollIntoView({ block: 'center' }));
      await instantCard.click();
      await expect(instant).toBeChecked();
      await page.screenshot({ path: info.outputPath(`earn-withdraw-${width}x${height}.png`), animations: 'disabled', fullPage: true });
      const targets = await methods.locator('label').evaluateAll(labels => labels.map(label => label.getBoundingClientRect().height));
      expect(targets.every(target => target >= 44)).toBe(true);
    } else {
      await page.screenshot({ path: info.outputPath(`earn-layout-${width}.png`), animations: 'disabled' });
    }
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test('desktop Earn review remains one focused row', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mount(page);
  const layout = page.locator('[class*="vaultLayout"][data-review="true"]');
  await expect(page.getByRole('region', { name: 'Earn review' })).toBeVisible();
  await expect(layout).toHaveCSS('grid-template-rows', /^\d+(?:\.\d+)?px$/);
  await expect(page.getByRole('group', { name: 'Earn details' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'fxSAVE performance' })).toHaveCount(0);
});

test('changed stored slippage reaches a restored form while unrelated storage changes do not', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.evaluate(() => {
    localStorage.setItem('fxaeon.settings.v1', JSON.stringify({ slippageBps: 50, gasTier: 'rapid' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'fxaeon.settings.v1' }));
  });
  await expect(page.getByRole('button', { name: 'Transaction settings, 2% slippage', exact: true })).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('fxaeon.settings.v1', JSON.stringify({ slippageBps: 75 }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated-setting' }));
  });
  await expect(page.getByRole('button', { name: 'Transaction settings, 2% slippage', exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'fxaeon.settings.v1' })));
  const dialog = await openSettings(page, '0.75');
  const input = dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' });
  await input.fill('3');
  await input.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Enter 0.1% to 2% in steps of 0.01%.');
  await expect(input).toHaveValue('3');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(await storedSlippage(page)).toBe(75);
  await dialog.getByRole('button', { name: 'Close transaction settings' }).click();
  await page.getByRole('button', { name: 'Review withdrawal', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Earn review' })).toContainText('Review slippage: 0.75%');
});

for (const percent of ['0.29', '0.14', '0.57', '1.1', '0.291', '0.101']) {
  test(`restored ${percent}% remains unchanged by focus, blur and gas selection`, async ({ page }) => {
    await mount(page, true, percent);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const dialog = await openSettings(page, percent);
    const input = dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' });
    await input.focus();
    await input.blur();
    await expect(input).toHaveValue(percent);
    await expect(input).toHaveAttribute('aria-invalid', 'false');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    expect(await storedSlippage(page)).toBe(50);
    await input.focus();
    await dialog.getByRole('radio', { name: /Fast/ }).click();
    await expect(input).toHaveValue(percent);
    await expect(input).toHaveAttribute('aria-invalid', 'false');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    expect(await storedSlippage(page)).toBe(50);
    await dialog.getByRole('button', { name: 'Close transaction settings' }).click();
    await page.getByRole('button', { name: 'Review withdrawal', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Earn review' })).toContainText(`Review slippage: ${percent}%`);
  });
}


test('uncontrolled settings still announce an explicit saved-value commit', async ({ page }) => {
  await mount(page, false);
  await page.evaluate(() => {
    const harness = globalThis as typeof globalThis & { __earnHarness: { showUncontrolled: () => void } };
    harness.__earnHarness.showUncontrolled();
    document.documentElement.dataset.settingsUpdates = '0';
    window.addEventListener('fxaeon:settings-updated', () => {
      const root = document.documentElement;
      root.dataset.settingsUpdates = String(Number(root.dataset.settingsUpdates) + 1);
    });
  });
  const dialog = await openSettings(page, '0.5');
  const input = dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' });
  await input.focus();
  await input.blur();
  await expect(page.locator('html')).toHaveAttribute('data-settings-updates', '1');
  expect(await storedSlippage(page)).toBe(50);
});

test('shared settings reset visible preferences and report blocked storage without changing active values', async ({ page }) => {
  await mount(page, true, '0.291');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = await openSettings(page, '0.291');
  await dialog.getByRole('radio', { name: /Fast/ }).click();
  await expect(dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' })).toHaveValue('0.291');
  await dialog.getByRole('button', { name: 'Reset defaults' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' })).toHaveValue('0.5');
  await expect(dialog.getByRole('radio', { name: /Standard/ })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('radio', { name: /Standard/ })).toContainText('<0.001 gwei');
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('Storage blocked by fixture'); }; });
  await dialog.getByRole('radio', { name: '1%', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('could not save');
  await expect(dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' })).toHaveValue('0.5');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Transaction settings, 0.5% slippage', exact: true })).toBeFocused();
});

test('Done preserves an invalid custom draft and its accessible error until corrected', async ({ page }) => {
  await mount(page, false);
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
  const dialog = await openSettings(page, '0.5');
  const input = dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' });
  await input.fill('2.01');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(input).toHaveValue('2.01');
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  const error = dialog.getByRole('alert');
  await expect(error).toContainText('Enter 0.1% to 2% in steps of 0.01%.');
  await expect(input).toHaveAttribute('aria-errormessage', (await error.getAttribute('id'))!);
  await expect(input).toHaveAccessibleDescription(/Enter 0.1% to 2%/);
  expect(await storedSlippage(page)).toBe(50);
  await input.fill('0.75');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await storedSlippage(page)).toBe(75);
  await expect(page.getByRole('button', { name: 'Transaction settings, 0.75% slippage', exact: true })).toBeFocused();
});

test('failed custom preference storage keeps the draft and Done open until saving recovers', async ({ page }) => {
  await mount(page, false);
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
  const dialog = await openSettings(page, '0.5');
  const input = dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' });
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Object.assign(window, { __restoreSettingsStorage: () => { Storage.prototype.setItem = original; } });
    Storage.prototype.setItem = () => { throw new Error('Storage blocked by fixture'); };
  });
  await input.fill('0.75');
  await input.blur();
  await expect(dialog.getByRole('alert')).toContainText('could not save');
  await expect(input).toHaveValue('0.75');
  expect(await storedSlippage(page)).toBe(50);
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(input).toHaveValue('0.75');
  await expect(input).toBeFocused();
  await expect(dialog.getByRole('alert')).toContainText('previous value is still active');
  expect(await storedSlippage(page)).toBe(50);
  await page.evaluate(() => (window as typeof window & { __restoreSettingsStorage: () => void }).__restoreSettingsStorage());
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await storedSlippage(page)).toBe(75);
  await expect(page.getByRole('button', { name: 'Transaction settings, 0.75% slippage', exact: true })).toBeFocused();
});

test('settings help stays compact and Escape closes only the nested explanation first', async ({ page }) => {
  await mount(page, false);
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
  const dialog = await openSettings(page, '0.5');
  const trigger = dialog.getByRole('button', { name: 'About Max slippage', exact: true });
  await trigger.focus();
  await trigger.press('Enter');
  const help = page.getByRole('dialog', { name: 'Max slippage', exact: true });
  await expect(help).toBeVisible();
  await expect(help).toBeFocused();
  await expect(help.getByRole('button')).toHaveCount(0);
  await expect(help).toHaveAccessibleDescription(/Raising it permits a larger difference/);
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Transaction settings, 0.5% slippage', exact: true })).toBeFocused();
});

test('expired gas estimates disappear while hidden and recover on foreground and online events', async ({ page }) => {
  await page.clock.install();
  await mount(page, false);
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
  const dialog = await openSettings(page, '0.5');
  const standard = dialog.getByRole('radiogroup', { name: 'Network speed' }).getByRole('radio', { name: /Standard/ });
  await expect(standard).toContainText('<0.001 gwei');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.fastForward(30_001);
  await expect(standard).not.toContainText('gwei');
  await expect(standard.getByLabel('standard gas price unavailable')).toHaveText('');
  await page.evaluate(() => {
    Object.assign(window, { __settingsGasFailure: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(standard.getByLabel('standard gas price unavailable')).toHaveText('');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    window.dispatchEvent(new Event('offline'));
    Object.assign(window, { __settingsGasFailure: false, __settingsGasPriceWei: 1000000000n });
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    window.dispatchEvent(new Event('online'));
  });
  await expect(standard).toContainText('1.00 gwei');
  await expect(standard).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByText('Live gas rates are unavailable', { exact: false })).toHaveCount(0);
});

test('saved non-default settings hydrate without mismatch and restore the settings summary', async ({ page }) => {
  await mount(page, false);
  const result = await page.evaluate(() => {
    localStorage.setItem('fxaeon.settings.v1', JSON.stringify({ slippageBps: 75, gasTier: 'rapid' }));
    const harness = globalThis as typeof globalThis & { __earnHarness: { hydrateSettings: () => { container: HTMLElement; errors: string[] } } };
    harness.__earnHarness.hydrateSettings();
    return true;
  });
  expect(result).toBe(true);
  const hydrated = page.locator('[data-testid="settings-hydration-root"]');
  await expect(hydrated).toHaveAttribute('data-server-summary', 'Transaction settings, 0.5% slippage');
  const summary = hydrated.getByRole('button', { name: /Transaction settings,/ });
  await expect(summary).toContainText('0.75% slippage');
  await expect(summary).toContainText('Rapid');
  await expect(hydrated).toHaveAttribute('data-hydration-errors', '0');
});


test('editing a finer restored percentage still requires whole-basis-point preferences', async ({ page }) => {
  await mount(page, true, '0.291');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = await openSettings(page, '0.291');
  const input = dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' });
  await input.fill('0.292');
  await input.blur();
  await expect(input).toHaveValue('0.292');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByRole('alert')).toContainText('steps of 0.01%');
  expect(await storedSlippage(page)).toBe(50);
  await input.fill('0.29');
  await input.blur();
  await expect(input).toHaveValue('0.29');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  expect(await storedSlippage(page)).toBe(29);
  await dialog.getByRole('button', { name: 'Close transaction settings' }).click();
  await page.getByRole('button', { name: 'Review withdrawal', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Earn review' })).toContainText('Review slippage: 0.29%');
});

async function latestPlan(page: Page) {
  return page.evaluate(() => {
    const harness = globalThis as typeof globalThis & { __earnHarness: { plans: Array<{ tokenOut: string; amount: bigint; instant: boolean; slippage?: number }> } };
    const plan = harness.__earnHarness.plans.at(-1);
    return plan && { ...plan, amount: String(plan.amount) };
  });
}

async function gasOnlySettings(page: Page) {
  await page.getByRole('button', { name: /^Transaction settings,/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Transaction settings', exact: true });
  await expect(dialog.getByRole('heading', { name: 'Max slippage' })).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: 'Slippage tolerance percentage' })).toHaveCount(0);
  await expect(dialog.getByRole('radiogroup', { name: 'Network speed' })).toBeVisible();
  await dialog.getByRole('radio', { name: /Fast/ }).click();
  expect(await storedSlippage(page)).toBe(50);
  await dialog.getByRole('button', { name: 'Close transaction settings' }).click();
}

test('queued stable and direct base-pool withdrawals hide unused settings and preserve active tolerance', async ({ page }) => {
  await mount(page, true, '0.291');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  for (const token of ['fxUSD', 'usdc']) {
    await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
    await page.getByLabel('Earn asset', { exact: true }).selectOption(token);
    await page.getByRole('radio', { name: /After cooldown/ }).locator('..').click();
    const outcome = page.getByRole('region', { name: 'Withdrawal outcome', exact: true });
    await expect(outcome.getByText('Claim assets', { exact: true })).toBeVisible();
    await expect(outcome.getByText('fxUSD / USDC', { exact: true })).toBeVisible();
    await gasOnlySettings(page);
    await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('10.000000000000000001');
    // Open the review unless the restored draft already resumed it. Whether a draft
    // should resume again after an asset change is not this test's claim.
    const review = page.getByRole('region', { name: 'Earn review' });
    await expect(async () => {
      if (await review.isVisible()) return;
      await page.getByRole('button', { name: 'Review withdrawal', exact: true }).click({ timeout: 1_000 });
      await expect(review).toBeVisible({ timeout: 1_000 });
    }).toPass();
    expect(await latestPlan(page)).toMatchObject({ tokenOut: token, amount: '10000000000000000001', instant: false });
    expect((await latestPlan(page))?.slippage).toBeUndefined();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
    const dialog = await openSettings(page, '0.291');
    await dialog.getByRole('button', { name: 'Close transaction settings' }).click();
    await page.getByRole('button', { name: 'Review withdrawal', exact: true }).click();
    expect(await latestPlan(page)).toMatchObject({ tokenOut: token, amount: '10000000000000000001', instant: true, slippage: 0.291 });
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
  }
  await page.getByRole('radio', { name: /^fxSP/ }).locator('..').click();
  await expect(page.getByRole('radio', { name: /^fxSP/ })).toBeChecked();
    await expect(page.getByLabel('Earn asset', { exact: true })).toHaveCount(0);
  await expect(page.getByText('No cooldown or claim', { exact: true })).toBeVisible();
  await expect(page.getByText(/A queued withdrawal is claimed later/)).toHaveCount(0);
  await gasOnlySettings(page);
  await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('10.000000000000000001');
  await page.getByRole('button', { name: 'Review withdrawal', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Earn review' })).toBeVisible();
  expect(await latestPlan(page)).toMatchObject({ tokenOut: 'fxUSDBasePool', amount: '10000000000000000001', instant: false });
  expect((await latestPlan(page))?.slippage).toBeUndefined();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
  const dialog = await openSettings(page, '0.291');
  await dialog.getByRole('button', { name: 'Close transaction settings' }).click();
  expect(await storedSlippage(page)).toBe(50);
});

test('hiding unused controls does not enable missing or invalid withdrawal amounts', async ({ page }) => {
  await mount(page, false);
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  for (const method of [/After cooldown/, /^Instant/, /^fxSP/]) {
    await page.getByRole('radio', { name: method }).locator('..').click();
    await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('');
    const review = page.locator('.reviewTrigger').getByRole('button');
    await expect(review).toBeDisabled();
    await expect(review).toHaveText('Enter an amount');
    if (method.source !== '^Instant') await gasOnlySettings(page);
    for (const amount of ['0', '-1', 'bad', '601', '1.0000000000000000001']) {
      await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill(amount);
      await expect(review).toBeDisabled();
    }
    await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('600');
    await expect(review).toBeEnabled();
  }
  expect(await latestPlan(page)).toBeUndefined();
});

test('direct base-pool routes show config-based share estimates and verified empty balances get in-card guidance', async ({ page }) => {
  await mount(page, false, '2', 'deposit');
  await expect(page.getByRole('region', { name: 'Deposit outcome', exact: true })).toContainText('0 fxSAVE');
  await page.getByLabel('Earn asset', { exact: true }).selectOption('fxUSDBasePool');
  await expect(page.getByRole('region', { name: 'Deposit outcome', exact: true })).toContainText('0 fxSAVE');
  await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('10');
  await expect(page.getByText('Estimated output', { exact: true })).toBeVisible();
  await expect(page.getByText('10 fxSAVE', { exact: true })).toBeVisible();
  const estimateHelp = page.getByRole('button', { name: 'About Estimated output', exact: true });
  await estimateHelp.focus();
  await estimateHelp.press('Enter');
  const estimateExplanation = page.getByRole('dialog', { name: 'Estimated output', exact: true });
  await expect(estimateExplanation).toBeVisible();
  await expect(estimateExplanation).toBeFocused();
  await expect(estimateExplanation).toHaveAccessibleDescription('Based on current vault assets and share supply.');
  await page.keyboard.press('Escape');
  await expect(estimateExplanation).toHaveCount(0);
  await expect(estimateHelp).toBeFocused();
  // Explaining a display-only estimate must not build or confirm a transaction.
  expect(await latestPlan(page)).toBeUndefined();
  await expect(page.getByRole('region', { name: 'Earn review' })).toHaveCount(0);
  await expect(page.getByText('Estimated output', { exact: true })).toHaveCount(1);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const geometry = await page.evaluate(() => {
      const estimate = document.querySelector('[class*="estimateRow"]');
      const panel = document.querySelector('[data-result-container]');
      const row = estimate?.getBoundingClientRect();
      const card = panel?.getBoundingClientRect();
      return { overflow: document.documentElement.scrollWidth > innerWidth, contained: Boolean(row && card && row.left >= card.left && row.right <= card.right + 1) };
    });
    expect(geometry).toEqual({ overflow: false, contained: true });
  }

  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await page.getByRole('radio', { name: /^fxSP/ }).locator('..').click();
  await page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ }).fill('10');
  await expect(page.getByText('Estimated payout', { exact: true })).toBeVisible();
  await expect(page.getByText('10 fxSP', { exact: true })).toBeVisible();

  await mount(page, false, '2', 'deposit', { noExternal: true });
  await expect(page.getByText(/No fxUSD available/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Receive assets on Ethereum', exact: true })).toHaveAttribute('href', '/qr');
  await expect(page.locator('.reviewTrigger').getByRole('button', { name: 'Deposit', exact: true })).toBeDisabled();

  await mount(page, false, '2', 'withdraw', { shares: '0' });
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(page.getByText(/No fxSAVE yet/)).toHaveCount(0);
  await expect(page.locator('.reviewTrigger').getByRole('button', { name: 'Withdraw', exact: true })).toBeDisabled();
  const deposit = page.getByRole('button', { name: 'Switch to Deposit', exact: true });
  await expect(deposit).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
  }
  await deposit.click();
  await expect(page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ })).toBeVisible();
  await expect(page.locator('.reviewTrigger').getByRole('button', { name: 'Enter an amount', exact: true })).toBeDisabled();
});

for (const instant of [false, true]) {
  test(`restored base-pool withdrawal with instant=${instant} remains a direct gas-only route`, async ({ page }) => {
    await mount(page, true, '0.101', 'withdraw', { token: 'fxUSDBasePool', instant });
    expect(await latestPlan(page)).toMatchObject({ tokenOut: 'fxUSDBasePool', instant: false });
    expect((await latestPlan(page))?.slippage).toBeUndefined();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('radio', { name: /^fxSP/ })).toBeChecked();
    await expect(page.getByLabel('Earn asset', { exact: true })).toHaveCount(0);
    await gasOnlySettings(page);
    await page.getByRole('radio', { name: /^Instant/ }).locator('..').click();
    await page.getByLabel('Earn asset', { exact: true }).selectOption('usdc');
    const methods = page.getByRole('group', { name: 'Withdrawal method' });
    await expect(methods.getByRole('radio', { name: /^Instant/ })).toBeChecked();
    const dialog = await openSettings(page, '0.101');
    await dialog.getByRole('button', { name: 'Close transaction settings' }).click();
  });
}

for (const width of [320, 390]) {
  test(`withdrawal methods fit a single accessible row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mount(page, false, '2', 'withdraw');
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    const methods = page.getByRole('group', { name: 'Withdrawal method' });
    const radios = methods.getByRole('radio');
    await expect(radios).toHaveCount(3);
    const bounds = await radios.evaluateAll(nodes => nodes.map(node => {
      const label = node.closest('label')!;
      const rect = label.getBoundingClientRect();
      return { top: rect.top, width: rect.width, height: rect.height, overflow: label.scrollWidth > label.clientWidth };
    }));
    expect(new Set(bounds.map(rect => rect.top)).size).toBe(1);
    for (const rect of bounds) {
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.height).toBeGreaterThanOrEqual(44);
      expect(rect.overflow).toBe(false);
    }
    await expect(page.getByLabel('Earn asset', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Claim assets', { exact: true })).toBeVisible();
    await expect(methods.locator('legend')).toBeVisible();
    const outcome = page.getByRole('region', { name: 'Withdrawal outcome' });
    await expect(outcome.getByText('Claim after cooldown', { exact: true })).toBeVisible();
    await expect(outcome.getByText(/Network fees apply to the withdrawal request and claim/)).toHaveCount(0);
    await radios.nth(1).focus();
    await page.keyboard.press('Space');
    await expect(radios.nth(1)).toBeChecked();
    await expect(outcome.getByText('On confirmation', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Earn asset', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Earn asset', { exact: true }).locator('option')).toHaveText(['fxUSD', 'usdc']);
    await expect(page.getByRole('region', { name: 'Withdrawal outcome', exact: true })).toContainText('Estimated payout');
    await page.getByRole('radio', { name: /^fxSP/ }).locator('..').click();
    await expect(page.getByLabel('Earn asset', { exact: true })).toHaveCount(0);
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
  });
}

test('Instant receive-asset edits preserve exact shares and require a new review, including resumed drafts', async ({ page }) => {
  await mount(page, true, '0.291', 'withdraw', {token: 'fxUSD', instant: true});
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const amount = page.getByRole('textbox', { name: /^Amount in (fxUSD|USDC|fxSP|fxSAVE)$/ });
  await amount.fill('10.000000000000000001');
  await page.getByLabel('Earn asset', { exact: true }).selectOption('usdc');
  await expect(amount).toHaveValue('10.000000000000000001');
  await expect(page.getByRole('region', { name: 'Earn review' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Review withdrawal', exact: true }).click();
  expect(await latestPlan(page)).toMatchObject({tokenOut: 'usdc', instant: true, amount: '10000000000000000001', slippage: 0.291});
});

test('vault activity moves from loading to a retryable failure and an empty confirmed scan', async ({ page }, info) => {
  await page.setViewportSize({ width: 368, height: 900 });
  await page.addInitScript(() => { (window as any).__activityFixture = 'retry'; });
  await mount(page, false, '2', 'deposit', { productStyles: true });
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  const list = activity.getByRole('status', { name: 'Reading share events' });
  await expect(list.locator('tbody tr')).toHaveCount(4);
  await expect(list.locator('.missing-value-bar')).toHaveCount(16);
  await expect(list.locator('thead th')).toHaveCount(4);
  expect(await list.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(activity.getByText('Reading share events', { exact: true })).toHaveCount(0);
  const reserved = (await activity.boundingBox())!.height;
  const height = (await list.boundingBox())!.height;
  await activity.screenshot({ path: info.outputPath('fixture-activity-loading-368.png'), animations: 'disabled' });
  await page.evaluate(() => (window as any).__releaseActivity());
  const failed = activity.getByRole('status', { name: 'Vault activity unavailable' });
  await expect(failed.locator('.missing-value-unavailable .missing-value-bar')).toHaveCount(16);
  await expect(activity.getByText('Vault activity unavailable', { exact: true })).toHaveCount(0);
  expect((await activity.boundingBox())!.height).toBe(reserved);
  expect((await failed.boundingBox())!.height).toBe(height);
  await activity.screenshot({ path: info.outputPath('fixture-activity-failed-368.png'), animations: 'disabled' });
  await activity.getByRole('button', { name: 'Retry vault activity' }).press('Enter');
  await expect(activity.getByRole('status')).toHaveText('No share events in the scanned blocks.');
  await expect(activity.getByRole('table')).toHaveCount(0);
  await expect(activity.locator('[aria-current=page]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__activityRanges.length)).toBe(4);
  await activity.getByRole('button', { name: 'Load older transactions' }).click();
  await expect(activity.getByRole('button', { name: 'Load older transactions' })).toHaveCount(0);
  await expect(activity.getByRole('button', { name: 'End of history' })).toBeDisabled();
  await expect(activity.locator('[aria-current=page]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__activityRanges.at(-1)[0])).toBe(22_067_293);
});

test('leaving vault activity stops the scan after its in-flight finalized interval', async ({ page }) => {
  await page.addInitScript(() => {
    const fixture = window as any;
    fixture.__activityFixture = 'empty';
    fixture.__activityGateAt = 22_080_000n;
    fixture.__activityRangeGate = new Promise<void>(resolve => { fixture.__releaseRange = resolve; });
  });
  await mount(page, false);
  await expect.poll(() => page.evaluate(() => (window as any).__activityRanges?.length)).toBe(1);
  await page.getByRole('button', { name: 'Configuration', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Vault share activity' })).toHaveCount(0);
  const ranges = await page.evaluate(async () => {
    (window as any).__releaseRange();
    // Let the resolved interval and the query's awaiting scanner finish their microtasks.
    await new Promise(resolve => setTimeout(resolve, 0));
    return (window as any).__activityRanges;
  });
  expect(ranges).toEqual([[22_078_001, 22_080_000]]);
});

test('a remounted vault can consume the same pending finalized range', async ({ page }) => {
  await page.addInitScript(() => {
    const fixture = window as any;
    fixture.__preloadActivity = true;
    fixture.__activityGateAt = 22_080_000n;
    fixture.__activityRangeGate = new Promise<void>(resolve => { fixture.__releaseRange = resolve; });
  });
  await mount(page, false);
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  await expect(activity.getByRole('status', { name: 'Reading share events' })).toBeVisible();
  await page.getByRole('button', { name: 'Performance', exact: true }).click();
  await expect(activity).toHaveCount(0);
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(activity.getByRole('status', { name: 'Reading share events' })).toBeVisible();
  await page.evaluate(() => (window as any).__releaseRange());
  await expect(activity.getByRole('table')).toBeVisible();
  const heads = await page.evaluate(() => (window as any).__activityRanges.map((range: number[]) => range[1]));
  expect(heads.filter((head: number) => head === 22_080_000)).toHaveLength(1);
});

test('confirmed activity renders before the first page fills and survives a failed fill', async ({ page }) => {
  await page.addInitScript(() => {
    const fixture = window as any;
    fixture.__activityGateAt = fixture.__activityFailAt = 22_078_000n;
    fixture.__activityRangeGate = new Promise<void>(resolve => { fixture.__releaseRange = resolve; });
  });
  await mount(page, false);
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  const groups = activity.locator('tbody');
  await expect(groups).toHaveCount(7);
  await expect(groups.locator('time')).toHaveCount(7);
  await expect(activity.getByRole('button', { name: 'Reading older transactions' })).toBeDisabled();
  await page.evaluate(() => (window as any).__releaseRange());
  await expect(activity.getByRole('button', { name: 'Retry older transactions' })).toBeVisible();
  await expect(groups).toHaveCount(7);
  await page.evaluate(() => { delete (window as any).__activityFailAt; });
  await activity.getByRole('button', { name: 'Retry older transactions' }).click();
  await expect(groups).toHaveCount(10);
  await expect(activity.locator('[aria-current=page]')).toHaveText('Page 1');
  expect(await page.evaluate(() => (window as any).__activityRanges.map((range: number[]) => range[1])))
    .toEqual([22_080_000, 22_078_000, 22_078_000]);
});

test('a returning visitor can read the public page offline and sees a newer finalized transaction on retry', async ({ page }) => {
  const key = `fxaeon:1:${FX_SAVE_TOKEN_ADDRESS.toLowerCase()}:finalized-activity:v1`;
  await mount(page, false);
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  const links = activity.getByRole('link', { name: /View transaction/ });
  const hrefs = () => links.evaluateAll(nodes => nodes.map(node => node.getAttribute('href')));
  await expect(links).toHaveCount(10);
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null')?.transactions.length, key)).toBe(10);
  const previous = await hrefs();
  await activity.getByRole('button', { name: 'Next page' }).click();
  await expect(links).toHaveCount(3);

  // A second document and QueryClient share only the browser's public snapshot.
  await page.addInitScript(() => {
    const f = window as any;
    new MutationObserver(() => {
      const activity = document.querySelector('[aria-label="Vault share activity"]');
      if (activity) f.__firstActivityRows ??= activity.querySelectorAll('tbody').length;
    }).observe(document, { subtree: true, childList: true });
    f.__newestActivity = true;
    f.__activityHeadDelta = 1n;
    f.__activityGateAt = f.__activityFailAt = 22_080_001n;
    f.__activityRangeGate = new Promise<void>(resolve => { f.__releaseRange = resolve; });
  });
  await mount(page, false);
  await expect(links).toHaveCount(10);
  expect(await page.evaluate(() => (window as any).__firstActivityRows)).toBe(10);
  expect(await hrefs()).toEqual(previous);
  await expect(activity.getByRole('button', { name: 'Reading share events' })).toBeDisabled();
  const savedAmounts = activity.locator('tbody td');
  await expect(savedAmounts.first()).toHaveAttribute('title', '+1 fxSAVE');
  await expect(savedAmounts.nth(1)).toHaveAttribute('title', '2 fxSAVE');
  await expect(savedAmounts.nth(1)).toHaveText('2 fxSAVE');
  await expect.poll(() => page.evaluate(() => (window as any).__activityRanges?.length)).toBe(1);
  await page.evaluate(() => (window as any).__releaseRange());
  const retry = activity.getByRole('button', { name: 'Retry vault activity' });
  await expect(retry).toBeEnabled();
  expect(await hrefs()).toEqual(previous);
  await page.evaluate(() => { delete (window as any).__activityFailAt; });
  await retry.press('Enter');
  await expect(links.first()).toHaveAttribute('href', 'https://etherscan.io/tx/0x' + 'fe'.repeat(32));
  await expect(savedAmounts.nth(2)).toHaveAttribute('title', '2 fxSAVE');
  await expect(activity.getByRole('button', { name: 'Next page' })).toBeEnabled();
  expect((await hrefs()).slice(1)).toEqual(previous.slice(0, 9));
});

test('a failed head refresh retains confirmed pages and retries only the missing finalized range', async ({ page }) => {
  await mount(page, false);
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  await activity.getByRole('button', { name: 'Next page' }).click();
  const hashes = activity.getByRole('link', { name: /View transaction/ });
  await expect(hashes).toHaveCount(3);
  const hrefs = () => hashes.evaluateAll(links => links.map(link => link.getAttribute('href')));
  const confirmed = await hrefs();
  await page.evaluate(async () => {
    const fixture = window as any;
    fixture.__activityHeadDelta = 1n;
    fixture.__activityFailAt = 22_078_001n;
    await fixture.__refetchActivity();
  });
  const retry = activity.getByRole('button', { name: 'Retry vault activity' });
  await expect(retry).toBeVisible();
  expect(await hrefs()).toEqual(confirmed);
  await expect(activity.locator('[aria-current=page]')).toHaveText('Page 2');
  await page.evaluate(() => { delete (window as any).__activityFailAt; });
  await retry.click();
  await expect(retry).toHaveCount(0);
  expect(await hrefs()).toEqual(confirmed);
  expect(await page.evaluate(() => (window as any).__activityRanges.map((range: number[]) => range[1])))
    .toEqual([22_080_000, 22_078_000, 22_080_001, 22_078_001, 22_078_001]);
});

test('an older read failure keeps loaded share events and retries from the same cursor', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__activityFixture = 'olderFailure'; });
  await mount(page, false);
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  await activity.getByRole('button', { name: 'Next page' }).click();
  await expect(activity.locator('tbody tr:has(td)')).toHaveCount(3);
  await activity.getByRole('button', { name: 'Load older transactions' }).click();
  await expect(activity.getByRole('status')).toHaveText('Older transactions unavailable.');
  await expect(activity.locator('tbody tr:has(td)')).toHaveCount(3);
  await activity.getByRole('button', { name: 'Retry older transactions' }).click();
  await expect(activity.locator('tbody tr:has(td)')).toHaveCount(10);
});

test('vault activity shows one net outcome per hash and filters before paging', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__activityFixture = 'denseTransactions'; });
  await mount(page, false);
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  const links = activity.getByRole('link', { name: /View transaction/ });
  await expect(links).toHaveCount(10);
  await expect(activity.locator('tbody tr')).toHaveCount(10);
  const groups = activity.locator('tbody');
  const first = groups.first();
  await expect(groups.locator('button, [aria-expanded], ol')).toHaveCount(0);
  await expect(groups.locator('th[scope=row]')).toHaveText([
    'Burn', 'Transfer', 'Mint', 'No change', 'No change', 'Transfer', 'Mint', 'Mint', 'Mint', 'Mint',
  ]);
  await expect(first.getByRole('cell')).toHaveText('−8 fxSAVE');
  await expect(first.getByRole('cell')).toHaveAttribute('title', '−8 fxSAVE');
  await expect(groups.nth(2).getByRole('cell')).toHaveText('+<0.000001 fxSAVE');
  await expect(groups.nth(2).getByRole('cell')).toHaveAttribute('title', '+0.000000000000000001 fxSAVE');
  for (let i = 0; i < 10; i++) {
    await expect(links.nth(i)).toHaveAttribute('href', 'https://etherscan.io/tx/0x' + String(i + 1).padStart(64, '0'));
  }
  await activity.getByRole('button', { name: 'Next page' }).click();
  await expect(links).toHaveCount(8);
  await expect(links.first()).toHaveAttribute('href', /0011$/);
  expect(await page.evaluate(() => (window as any).__activityRanges.length)).toBe(2);
  await activity.getByRole('button', { name: 'Transfer', exact: true }).press('Enter');
  await expect(links).toHaveCount(2);
  await expect(links.first()).toHaveAttribute('href', /0002$/);
  await expect(links.last()).toHaveAttribute('href', /0006$/);
  await expect(groups.last().getByRole('cell')).toHaveText('2 fxSAVE');
  await expect(first.getByRole('cell')).toHaveText('7,500,123,456.78 fxSAVE');
  await expect(first.getByRole('cell')).toHaveAttribute('title', '7500123456.789012345678901234 fxSAVE');
  await expect(activity.locator('[aria-current=page]')).toHaveText('Page 1');
  await activity.getByRole('button', { name: 'Mint', exact: true }).press('Space');
  await expect(links.first()).toHaveAttribute('href', /0003$/);
  const next = activity.getByRole('button', { name: 'Next page' });
  await expect(next).toHaveAccessibleDescription('Transactions 1–10 of 13 loaded');
  await next.press('Enter');
  await expect(links).toHaveCount(3);
  await expect(links.first()).toHaveAttribute('href', /0016$/);
});

test('vault pager keeps keyboard focus and the selected page when an older read completes', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__olderGate = new Promise<void>(resolve => { (window as any).__releaseOlder = resolve; });
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await mount(page, false);
  const trigger = page.getByRole('button', { name: 'Transaction history' });
  await trigger.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Transaction history' });
  const pager = sheet.getByRole('group', { name: 'Vault activity pages' });
  const previous = pager.getByRole('button', { name: 'Previous page' });
  const next = pager.getByRole('button', { name: 'Next page' });
  await next.press('Enter');
  const older = pager.getByRole('button', { name: 'Load older transactions' });
  await expect(older).toHaveAccessibleDescription('Transactions 11–13 of 13 loaded');
  await older.press('Enter');
  const reading = pager.getByRole('button', { name: 'Reading older transactions' });
  await expect(reading).toBeFocused();
  await expect(reading).toBeDisabled();
  await page.keyboard.press('Shift+Tab');
  await expect(previous).toBeFocused();
  await previous.press('Enter');
  await page.evaluate(() => (window as any).__releaseOlder());
  await expect(previous).toHaveAccessibleDescription('Transactions 1–10 of 25 loaded');
  await expect(previous).toBeFocused();
  await expect(previous).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('sparse ranges count transaction hashes once and open the new older page without moving focus', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__activityFixture = 'sparseTransactions'; });
  await mount(page, false);
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  const groups = activity.locator('tbody');
  const links = activity.getByRole('link', { name: /View transaction/ });
  const currentPage = activity.locator('[aria-current=page]');
  await expect(currentPage).toHaveText('Page 1');
  await expect(groups).toHaveCount(2);
  await expect(links).toHaveCount(2);
  await expect(groups.locator('th[scope=row]')).toHaveText(['Burn', 'Transfer']);
  await expect(groups.getByRole('cell')).toHaveText(['−8 fxSAVE', '7,500,123,456.78 fxSAVE']);
  expect(await page.evaluate(() => (window as any).__activityRanges.length)).toBe(4);
  const older = activity.getByRole('button', { name: 'Load older transactions' });
  await older.focus();
  await older.press('Enter');
  await expect(groups).toHaveCount(10);
  await expect(links.first()).toHaveAttribute('href', /0003$/);
  const next = activity.getByRole('button', { name: 'Next page' });
  await expect(currentPage).toBeVisible();
  await expect(currentPage).toHaveText('Page 2');
  await expect(next).toHaveAccessibleDescription('Transactions 3–12 of 18 loaded');
  await expect(next).toBeFocused();
  await next.press('Enter');
  await expect(groups).toHaveCount(6);
  await expect(currentPage).toHaveText('Page 3');
  await expect(links.first()).toHaveAttribute('href', /0013$/);
  await expect(older).toBeFocused();
  expect(await page.evaluate(() => (window as any).__activityRanges.length)).toBe(5);
  const previous = activity.getByRole('button', { name: 'Previous page' });
  await previous.press('Enter');
  await expect(previous).toHaveAccessibleDescription('Transactions 3–12 of 18 loaded');
  await previous.press('Enter');
  await expect(previous).toBeFocused();
  await expect(previous).toBeDisabled();
  await expect(groups).toHaveCount(2);
  await expect(next).toHaveAccessibleDescription('Transactions 1–2 of 18 loaded');
  await next.press('Enter');
  await expect(links.first()).toHaveAttribute('href', /0003$/);
  expect(await page.evaluate(() => (window as any).__activityRanges.length)).toBe(5);
  await activity.getByRole('button', { name: 'Burn', exact: true }).click();
  await expect(groups).toHaveCount(1);
  await expect(currentPage).toHaveText('Page 1');
  await expect(groups.first().locator('th[scope=row]')).toHaveText('Burn');
  await expect(groups.first().getByRole('cell')).toHaveText('−8 fxSAVE');
});

test('populated vault activity shows ten dated transaction groups and its pager at 458px', async ({ page }, info) => {
  await page.setViewportSize({ width: 458, height: 900 });
  await mount(page, false, '2', 'deposit', { productStyles: true });
  await page.getByRole('group', { name: 'Earn details' }).getByRole('button', { name: 'Activity' }).click();
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  const groups = activity.locator('tbody');
  await expect(groups).toHaveCount(10);
  await expect(groups.locator('time')).toHaveCount(10);
  await expect(groups.getByRole('link')).toHaveCount(10);
  await expect(groups.getByRole('cell')).toHaveText(['+1', '2', '−3', '+4', '5', '−6', '+7', '8', '−9', '+10'].map(n => n + ' fxSAVE'));
  const pager = activity.getByRole('group', { name: 'Vault activity pages' });
  await expect(pager.getByRole('button', { name: 'Next page' })).toHaveAccessibleDescription('Transactions 1–10 of 13 loaded');
  await expect(pager.locator('[aria-current=page]')).toHaveText('Page 1');
  await activity.screenshot({ path: info.outputPath('populated-activity-458.png'), animations: 'disabled',
    style: '[aria-label="Primary navigation"] { visibility: hidden; }' });
});

test('public vault cards keep exact amounts and transaction associations across widths', async ({ page }, info) => {
  test.slow(); // Card captures with production styles and full accessibility checks.
  await page.addInitScript(() => {
    const fixture = window as typeof window & { __activityFixture: string; __vaultConfigFixture: object };
    fixture.__activityFixture = 'sparseTransactions';
    fixture.__vaultConfigFixture = {
      totalAssetsWei: 70_893_681_650919876543210000n,
      totalSupplyWei: 63_000_000_123456000000000000n,
      threshold: 0n,
    };
  });
  await mount(page, false, '2', 'deposit', { productStyles: true });
  const details = page.getByRole('region', { name: 'Vault details & transparency' });
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  const nav = page.getByRole('group', { name: 'Earn details' });
  for (const width of [320, 368, 458, 1280, 1456]) {
    await page.setViewportSize({ width, height: 1000 });
    await nav.getByRole('button', { name: 'Configuration' }).click();
    await expect(details.locator('dd')).toContainText(['1 fxSAVE ≈ 1.12529 fxSP', '70,893,681.65 fxSP', '63,000,000.12 fxSAVE', '0 fxSP', '0%']);
    await expect(details.locator('[title="70893681.65091987654321 fxSP"]')).toBeVisible();
    await expect(details.locator('[title="63000000.123456 fxSAVE"]')).toBeVisible();
    const rows = details.locator('dl > div').filter({ hasText: /Exchange Rate|Total vault assets|Total Supply/ });
    expect(await rows.evaluateAll(items => items.map(item => item.clientHeight)), `Vault rows at ${width}px`).toEqual([22, 22, 22]);
    await details.screenshot({ path: info.outputPath(`configuration-${width}.png`), animations: 'disabled' });
    await expect(details.getByRole('link', { name: /View fxSAVE vault contract/ })).toHaveAttribute('href', `https://etherscan.io/address/${FX_SAVE_TOKEN_ADDRESS}`);
    await expect(details.getByRole('button', { name: 'Copy fxSAVE vault contract address' })).toBeVisible();
    await nav.getByRole('button', { name: 'Activity' }).click();
    const groups = activity.locator('tbody');
    await expect(groups).toHaveCount(2);
    const single = groups.last();
    await expect(single.getByRole('cell')).toHaveText('7,500,123,456.78 fxSAVE');
    await expect(single.getByRole('cell')).toHaveAttribute('title', '7500123456.789012345678901234 fxSAVE');
    await expect(single.getByRole('link')).toHaveAccessibleDescription('7500123456.789012345678901234 fxSAVE');
    await expect(activity.getByRole('columnheader')).toHaveText(['Date', 'Outcome', 'Net (fxSAVE)', 'Tx']);
    await expect(activity.getByRole('columnheader', { name: 'Transaction' })).toBeVisible();
    const columns = await activity.getByRole('columnheader').evaluateAll(headers => headers.map(cell => cell.clientWidth));
    expect(columns[2], `Amount column at ${width}px`).toBeGreaterThan(Math.max(columns[0], columns[1], columns[3]));
    const misaligned = await activity.getByRole('table').evaluate(table =>
      Array.from(table.querySelectorAll('tbody [headers]')).filter(cell => {
        const id = cell.getAttribute('headers')!.split(' ').at(-1)!;
        const column = document.getElementById(id)!.getBoundingClientRect();
        const bounds = cell.getBoundingClientRect();
        return Math.abs(bounds.left - column.left) > 1 || Math.abs(bounds.right - column.right) > 1;
      }).map(cell => cell.textContent));
    expect(misaligned, `Column alignment at ${width}px`).toEqual([]);
    const pager = activity.getByRole('group', { name: 'Vault activity pages' });
    const buttons = pager.getByRole('button');
    await expect(buttons).toHaveText(['', '']);
    const currentPage = pager.locator('[aria-current=page]');
    await expect(currentPage).toHaveText('Page 1');
    const [bar, prev, number, next] = await Promise.all([pager, buttons.first(), currentPage, buttons.last()].map(item => item.boundingBox()));
    expect(Math.abs(number!.x + number!.width / 2 - bar!.x - bar!.width / 2)).toBeLessThan(1);
    for (const button of [prev!, next!]) {
      expect(button.width).toBeGreaterThanOrEqual(44);
      expect(button.height).toBeGreaterThanOrEqual(44);
    }
    for (const [index, seconds] of [1700000000, 1699978400].entries()) {
      const group = groups.nth(index);
      await expect(group.getByRole('link')).toHaveCount(1);
      await expect(group.locator('time')).toHaveAttribute('datetime', new Date(seconds * 1000).toISOString());
      const dateHeader = group.locator('th[scope=rowgroup]').filter({ has: page.locator('time') });
      const transactionHeader = group.locator('th[scope=rowgroup]').filter({ has: page.getByRole('link') });
      const dateId = await dateHeader.getAttribute('id');
      const groupId = await transactionHeader.getAttribute('id');
      await expect(group.getByRole('row')).toHaveCount(1);
      const amountHeading = await activity.getByRole('columnheader', { name: 'Net (fxSAVE)' }).getAttribute('id');
      for (const row of await group.locator('tr:has(td)').all()) {
        const eventId = await row.locator('th[scope=row]').getAttribute('id');
        await expect(row.getByRole('cell')).toHaveAttribute('headers', `${dateId} ${groupId} ${eventId} ${amountHeading}`);
      }
    }
    for (const [tab, card] of [['Activity', activity], ['Configuration', details]] as const) {
      await nav.getByRole('button', { name: tab, exact: true }).click();
      const frame = tab === 'Activity' ? card : card.locator('..');
      const clipped = await frame.evaluate(node => {
        const bounds = node.getBoundingClientRect();
        return Array.from(node.querySelectorAll('dd, th, td, button, a')).some(el => {
          const box = el.getBoundingClientRect();
          const container = el.closest('table')?.getBoundingClientRect() ?? bounds;
          return box.width > 0 && (box.left < container.left - 1 || box.right > container.right + 1 || el.scrollWidth > el.clientWidth + 1);
        }) || bounds.left < 0 || bounds.right > innerWidth + 1;
      });
      expect(clipped, `${tab} at ${width}px`).toBe(false);
      if (tab === 'Activity') {
        const viewport = activity.getByRole('region', { name: 'Vault activity table' });
        const geometry = await viewport.evaluate(el => {
          const date = el.querySelector('time')!;
          const singleLine = new Set(Array.from(date.children, span => span.getBoundingClientRect().top)).size === 1;
          const box = el.getBoundingClientRect();
          const amounts = el.querySelectorAll('thead th:nth-child(3) > span, tbody:first-of-type td strong');
          const amountsVisible = Array.from(amounts).every(amount => {
            const rect = amount.getBoundingClientRect();
            return rect.left >= box.left && rect.right <= box.right;
          });
          el.scrollLeft = el.scrollWidth;
          const link = el.querySelector('tbody a')!.getBoundingClientRect();
          const result = { singleLine, amountsVisible, linkVisible: link.left >= box.left && link.right <= box.right,
            scrolled: el.scrollLeft > 0, pageOverflow: document.documentElement.scrollWidth > innerWidth };
          el.scrollLeft = 0;
          return result;
        });
        expect(geometry).toMatchObject({ amountsVisible: true, linkVisible: true, pageOverflow: false });
        if (width >= 458) expect(geometry).toMatchObject({ singleLine: true, scrolled: false });
      }
      await page.mouse.move(0, 0);
      await frame.screenshot({ path: info.outputPath(`fixture-${tab.toLowerCase()}-${width}.png`), animations: 'disabled',
        style: '[aria-label="Primary navigation"] { visibility: hidden; }' });
    }
  }
});

test('Earn detail navigation preserves the editor across history, terms and filtered activity', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(page, false, '2', 'deposit');
  const amount = page.getByLabel('Amount in fxUSD', { exact: true });
  await amount.fill('12');
  await expect(page.getByRole('region', { name: 'Deposit outcome' })).toContainText('24 fxSAVE');
  const history = page.getByRole('region', { name: 'fxSAVE performance' });
  const navigation = page.getByRole('group', { name: 'Earn details' });
  await expect(navigation.getByRole('button')).toHaveText(['Overview', 'Performance', 'Configuration', 'Activity']);
  await expect(navigation.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Vault Configuration' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent Vault Activity' })).toBeVisible();
  await history.scrollIntoViewIfNeeded();
  await expect(history.getByRole('group', { name: 'Chart dates' }).locator('span')).toHaveCount(5);
  const breakdown = page.getByRole('region', { name: 'APY Breakdown' });
  await breakdown.scrollIntoViewIfNeeded();
  await expect(history.getByText('Avg 7.43%', { exact: true })).toBeAttached();
  await expect(breakdown.getByText('Current APY', { exact: true })).toBeVisible();
  await expect(breakdown.getByText('Average historical APY', { exact: true })).toBeVisible();
  await expect(breakdown.getByText('6.25%', { exact: true })).toBeVisible();
  await expect(breakdown.locator('dt')).toHaveText(['7 days', '30 days', '90 days']);
  await expect(breakdown.locator('dd')).toHaveText(['7.42%', '7.43%', '7.48%']);
  expect((await breakdown.getByText('6.25%', { exact: true }).boundingBox())!.y).toBeLessThan((await breakdown.locator('dl').boundingBox())!.y);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.screenshot({ path: info.outputPath(`earn-input-${width}.png`), animations: 'disabled' });
  }
  await page.getByRole('button', { name: 'Configuration', exact: true }).click();
  await expect(page.getByText('1 fxSAVE ≈ 1 fxSP')).toBeVisible();
  const cooldown = page.getByRole('region', { name: 'Vault details & transparency' }).locator('dl > div').filter({ hasText: 'Queued Withdrawal Cooldown' });
  await expect(cooldown.locator('dd')).toHaveText('1h');
  for (const [trigger, title] of [['Risk disclosures', 'Protocol risks'], ['Security audits', 'Protocol audits & docs']]) {
    const button = page.getByRole('button', { name: trigger });
    await button.click();
    const sheet = page.getByRole('dialog', { name: title });
    await expect(sheet.getByRole('button', { name: `Close ${title}` })).toBeFocused();
    if (title === 'Protocol risks') {
      await expect(sheet.locator('dt')).toHaveText(['Stability Pool exposure', 'Queued withdrawals']);
      await expect(sheet.locator('dd')).toHaveText([/Yield varies.*pool losses/, /separate transaction after the cooldown.*fxUSD and USDC/]);
      await expect(sheet.getByRole('link')).toHaveCount(1);
      await page.keyboard.press('Tab');
      await expect(sheet.getByRole('link', { name: 'Stability Pool guide' })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(sheet.getByRole('button', { name: 'Close Protocol risks' })).toBeFocused();
    }
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  }
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  const activity = page.getByRole('region', { name: 'Vault share activity' });
  await expect(activity).toHaveAccessibleDescription(/finalized Ethereum transactions involving fxSAVE shares/i);
  await expect(activity.getByText(/Share transfers across the vault|512 finalized/)).toHaveCount(0);
  const groupHeaders = activity.locator('th[scope=rowgroup]').filter({ has: page.getByRole('link') });
  await expect(groupHeaders).toHaveCount(10);
  await expect(groupHeaders.first().getByRole('link', { name: /View transaction/ })).toBeVisible();
  await expect(activity.locator('tbody').first().locator('time')).toBeVisible();
  await expect(activity.getByRole('columnheader', { name: 'Net (fxSAVE)' })).toBeVisible();
  await expect(activity.locator('th[scope=row]')).toHaveText(['Mint', 'Transfer', 'Burn', 'Mint', 'Transfer', 'Burn', 'Mint', 'Transfer', 'Burn', 'Mint']);
  await expect(activity.locator('tbody td[data-kind]')).toHaveText(['+1', '2', '−3', '+4', '5', '−6', '+7', '8', '−9', '+10'].map(n => n + ' fxSAVE'));
  await expect(activity.locator('time').first()).toHaveText(/UTC$/);
  for (const width of [320, 368, 390, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    const table = await activity.getByRole('region', { name: 'Vault activity table' }).boundingBox();
    const link = await activity.getByRole('link', { name: /View transaction/ }).first().boundingBox();
    expect(table!.x + table!.width).toBeLessThanOrEqual(width);
    expect(link!.width).toBeGreaterThanOrEqual(44);
    expect(link!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(activity.locator('tbody tr:has(td)')).toHaveCount(10);
  await activity.getByRole('button', { name: 'Next page' }).click();
  await expect(activity.locator('tbody tr:has(td)')).toHaveCount(3);
  await activity.getByRole('button', { name: 'Load older transactions' }).click();
  await expect(activity.locator('tbody tr:has(td)')).toHaveCount(10);
  expect(await page.evaluate(() => (window as any).__activityRanges)).toEqual([
    [22078001, 22080000], [22076001, 22078000], [22074001, 22076000], [22072001, 22074000],
  ]);
  await activity.getByRole('button', { name: 'Burn', exact: true }).click();
  await expect(activity.locator('tbody tr:has(td)')).toHaveCount(8);
  await expect(activity.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  await activity.getByRole('button', { name: 'Transaction history' }).click();
  const sheet = page.getByRole('dialog', { name: 'Transaction history' });
  await expect(sheet.getByText(/Mint and Burn show the net change in supply/)).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Full transfer history on Etherscan' })).toHaveAttribute('href', `https://etherscan.io/token/${FX_SAVE_TOKEN_ADDRESS}`);
  await page.screenshot({ path: info.outputPath('earn-transactions.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'View yield history' }).click();
  await history.getByRole('button', { name: 'Share value' }).click();
  await history.getByRole('button', { name: '90D' }).click();
  const slider = history.getByRole('slider');
  await slider.focus();
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuenow', '0');
  await expect(slider).toHaveAttribute('aria-valuetext', /per fxSAVE/);
  await expect(amount).toHaveValue('12');
  expect(await latestPlan(page)).toBeUndefined();
});
