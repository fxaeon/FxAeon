import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
const app = resolve(__dirname, '../..');
const requireApp = createRequire(resolve(app, 'package.json'));
const esbuild = createRequire(requireApp.resolve('tsx/package.json'))('esbuild');
const src = resolve(app, 'src');
const mocks: Record<string, string> = {
  '@tanstack/react-query': `export const useQuery=()=>({...window.H.receipt,refetch:async()=>{
    window.H.receipt={data:{status:'confirmed',executionCost:21000000000000n}};
    window.H.render();
  }});`,
  '@/lib/activityReceipt': `export const loadActivityReceipt=async()=>({});`,
  'next/link': `import React from 'react'; export default function Link(props) { return <a {...props}/>; }`,
  'next/navigation': `export const useRouter=()=>({push(){},replace(){},back(){}});`,
  '@/components/ui': `import React from 'react'; export const SectionTitle=({children,right})=><header style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><h2>{children}</h2>{right}</header>; export const AppShell=({children,title})=><main><h1>{title}</h1>{children}</main>;`,
  '@/lib/useWalletActivity': `export const useWalletActivity=()=>({...window.H.activity,refetch:async()=>{
    window.H.activity.data.partial=false;
    window.H.render();
  },loadMore:async()=>{}});`,
  '@/lib/fx/drafts': `export const cancelSignatureRequiredDraft=()=>{}; export const signatureDraftResumePath=()=>'/trade';`,
  '@/components/BridgeTracker': `export const BridgeTracker=()=>null;`,
  '@/lib/wallet': `export const usePrivyWallet=()=>window.H.wallet;`,
  '@/lib/wallet/providerMode': `export const useWalletProviderMode=()=> window.H.providerMode ?? 'privy';`,
  '@/lib/fx/gasFeePolicy': `export async function fetchGasTierQuotes(chainId) { window.H.settingsChains ??= []; window.H.settingsChains.push(chainId); const tiers = Object.fromEntries(['standard','fast','rapid'].map(tier=>[tier,{tier,gasPriceWei:chainId===8453?1000000n:20000000000n,maxFeePerGas:40000000000n,maxPriorityFeePerGas:1000000000n}])); return {chainId,tiers,fetchedAt:Date.now(),validUntil:Date.now()+30000}; }`,
  '@/components/WalletDataProvider': `export const useWalletAssets=()=>window.H.assets;`,
  '@/components/WalletDemandProvider': `export const useWalletDemand=()=>{};`,
  '@/lib/walletAssets': `export const canonicalAsset=()=>({key:'ETH',decimals:18});`,
  '@/components/WalletConnectCTA': `import React from 'react'; export default ()=> <button>Connect wallet</button>;`,
  '@/lib/walletSend': `export async function prepareWalletSend(input) { window.H.prepares++; window.H.preparedInputs.push(input); if(window.H.deferPrepare) await new Promise(r=>(window.H.prepareResolvers??=[]).push(r)); else await new Promise(r=>setTimeout(r,30)); return {input,symbol:'ETH',decimals:18,amountRaw:100000000000000000n,to:input.recipient,data:'0x',value:100000000000000000n,gas:25200n,nonce:7,estimatedFee:window.H.fee??252000000000000n,requiredNative:window.H.requiredNative??100600000000000000n,maxFeePerGas:window.H.maxFee??20000000000n,maxPriorityFeePerGas:window.H.priorityFee??1000000000n,validUntil:Date.now()+(window.H.quoteLifetime??30000)}; }`,
  '@/lib/fx/journal': `export const recordPendingHash=(record)=>{window.H.records.push(record);};`,
  './fx/tokens': `export const FX_TOKENS={ ETH:{key:'ETH',address:'0x0000000000000000000000000000000000000000',decimals:18,native:true}, fxUSD:{key:'fxUSD',address:'0x3333333333333333333333333333333333333333',decimals:18,native:false}};`,
};
mocks['./ui'] = mocks['@/components/ui'];
mocks['@/lib/walletSend'] += `export async function prepareWalletSendMax(input,balanceWei) { window.H.maxInputs ??= []; window.H.maxInputs.push(input); if (window.H.deferMax) return new Promise((resolve,reject)=>(window.H.maxResolvers??=[]).push({resolve:(amountWei)=>resolve({amountWei,validUntil:Date.now()+30000}),reject})); return {amountWei:balanceWei-600000000000000n,validUntil:Date.now()+30000}; }`;
mocks['./BridgeTracker'] = mocks['@/components/BridgeTracker'];
const entry = `import React from 'react'; import {createRoot} from 'react-dom/client'; import { PriceContext } from '@/components/PriceContext'; import Activity from '@/components/WalletActivity'; import Send from '@/app/send/page';
import { priceDemandRegistry } from '@/lib/priceDemand';
const address='0x1111111111111111111111111111111111111111', other='0x2222222222222222222222222222222222222222';
const hash='0x'+'a'.repeat(64);
window.H={prepares:0,sends:[],records:[],mode:'history',activity:{isPending:false,isFetching:false,hasMore:false,data:{views:[],protocol:{items:[]},drafts:[],partial:false,transfers:[{id:'incoming',chainId:1,hash,timestamp:1791000000000,from:other,to:address,amountRaw:123000000000000000n,symbol:'ETH',decimals:18,tokenAddress:null}]}},wallet:{address,ready:true,authenticated:true,connectionVersion:1,isEmbedded:true,sendTransaction:async(req)=>{window.H.sends.push(req);await new Promise(r=>setTimeout(r,100));return {hash};}},assets:{status:'ready',refresh:async()=>{},data:{assets:[{id:'eth',chainId:1,tokenAddress:null,symbol:'ETH',decimals:18,balanceWei:1000000000000000000n,balance:'1'}]}}};
function App() {
  const [, update] = React.useReducer(x => x + 1, 0);
  window.H.render = update;
  React.useLayoutEffect(() => {
    if (!window.H.confirmDuringCommit) return;
    window.H.confirmDuringCommit = false;
    [...document.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Confirm')?.click();
  });
  const history = window.H.mode === 'history';
  // A direct History visit has no other consumer to start the price feed.
  const demand = React.useSyncExternalStore(priceDemandRegistry.subscribe, priceDemandRegistry.isActive);
  const quote = history && demand
    ? { prices: window.H.prices ?? { ETH: 2000 }, updatedAt: Date.now(), status: 'ready' }
    : { prices: {}, updatedAt: null, status: window.H.sendPriceStatus ?? 'loading' };
  return <div style={{maxWidth:900,margin:'auto',padding:16}}>
    <button onClick={() => { window.H.mode = 'send'; update(); }}>Test send</button>
    <PriceContext.Provider value={{...quote, refreshing:false, refresh:async()=>{}}}>
      {history ? <Activity walletAddress={window.H.wallet.address}/> : <Send/>}
    </PriceContext.Provider>
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);`;
let bundle: { js: string; css: string };
test.beforeAll(async () => {
  const result = await esbuild.build({ stdin: { contents: entry, resolveDir: app, loader: 'tsx' }, bundle: true, write: false, outdir: 'harness', format:'iife', jsx:'automatic', platform:'browser', target:'es2020', loader:{'.module.css':'local-css'},
    plugins:[{name:'fixtures',setup(build: { onResolve: (opts: {filter:RegExp}, cb:(args:{path:string})=>unknown)=>void; onLoad:(opts:{filter:RegExp;namespace:string},cb:(args:{path:string})=>unknown)=>void }) {
      build.onResolve({filter:/.*/},({path})=> {
        if(mocks[path])return {path,namespace:'fixture'};
        if(path.startsWith('@/')) {
          const file=resolve(src,path.slice(2));
          for(const candidate of [file, file+'.tsx', file+'.ts', resolve(file,'index.ts'), resolve(file,'index.tsx')]) {
            if(existsSync(candidate) && statSync(candidate).isFile())return {path:candidate};
          }
        }
        return undefined;
      });
      build.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:mocks[path],loader:'tsx',resolveDir:app}));
    }}],
  });
  // The standalone fixture supplies its own shell. Include the real field and
  // skeleton styles, omitting the Tailwind build directives.
  const globals = readFileSync(resolve(src, 'app/globals.css'), 'utf8').replace(/^@(import|source|config)\b[^;]+;/gm, '');
  bundle={js:result.outputFiles.find((f:{path:string})=>f.path.endsWith('.js')).text,css:globals + result.outputFiles.find((f:{path:string})=>f.path.endsWith('.css')).text};
});
async function mount(page: import('@playwright/test').Page) {
  await page.route('**/*', async route => {
    const url=new URL(route.request().url());
    if(/^\/(token|chain)-icons\/[^/]+$/.test(url.pathname)) {const path=resolve(app,'public',url.pathname.slice(1)); if(existsSync(path)){await route.fulfill({body:readFileSync(path),contentType:path.endsWith('.svg')?'image/svg+xml':'image/png'});return;}}
    await route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'});
  });
    await page.goto('http://localhost:49999');
  await page.addStyleTag({content:`*{box-sizing:border-box}body{margin:0;background:#101016;color:#f4f2fa;font:14px system-ui}button,input,select{font:inherit;color:inherit;border:0;background:none}button,a,summary{cursor:pointer}a{color:inherit;text-decoration:none}h1,h2,p{margin:0}svg{flex-shrink:0}button:disabled{cursor:default} .sr-only{position:absolute;width:1px;height:1px;overflow:hidden} :root{--bg:#101016;--surface:#181721;--surface-2:#23212e;--line:#34313f;--text:#f4f2fa;--mut:#aaa5b9;--mint:#bda3ff;--mint-dim:#bda3ff20;--danger:#ff687e;--motion-enter:100ms;--motion-exit:80ms;--motion-ease:cubic-bezier(.2,.8,.2,1)} ${bundle.css}`});
  await page.addScriptTag({content:bundle.js});
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.preparedInputs = [];
    h.refreshes = 0;
    h.assets.isFetching = false;
    h.assets.data!.networks = { 1: { status: 'ready' }, 8453: { status: 'ready' } };
    h.assets.refresh = async () => {
      h.refreshes++;
      h.assets.isFetching = true;
      h.render();
      await new Promise<void>((resolve) => { h.finishRefresh = resolve; });
      h.assets.isFetching = false;
      h.render();
    };
  });
}

type SendHarness = {
  prepares: number;
  preparedInputs: Array<{ chainId: number; tokenAddress: string | null; amount: string; recipient: string }>;
  refreshes: number;
  finishRefresh?: () => void;
  render: () => void;
  wallet: { address: string; connectionVersion: number; chainId?: number; isEmbedded: boolean; sendTransaction: (request: unknown) => Promise<{ hash: string }> };
  sends: unknown[];
  records: unknown[];
  fee?: bigint;
  sendPriceStatus?: 'loading' | 'unavailable';
  requiredNative?: bigint;
  maxFee?: bigint;
  priorityFee?: bigint;
  quoteLifetime?: number;
  deferPrepare?: boolean;
  confirmDuringCommit?: boolean;
  prepareResolvers?: Array<() => void>;
  deferMax?: boolean;
  maxInputs?: Array<{ recipient: string }>;
  maxResolvers?: Array<{ resolve: (amount: bigint) => void; reject: (error: Error) => void }>;
  assets: {
    status: string;
    isFetching: boolean;
    refresh: () => Promise<void>;
    data: {
      assets: Array<{ id: string; chainId: number; tokenAddress: string | null; symbol: string; decimals: number; balanceWei: bigint; balance: string }>;
      networks: Record<number, { status: string }>;
    } | null;
  };
};

async function openSendReview(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Test send', exact: true }).click();
  await page.getByLabel('Amount', { exact: true }).fill('0.1');
  await page.getByLabel('Recipient address').fill('0x2222222222222222222222222222222222222222');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review send', exact: true })).toBeVisible();
}

test('native Send Max clears an oversized draft and never reuses a fallback recipient reserve for the actual recipient', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.deferMax = true;
    h.assets.data!.assets[0].balance = '0.00072128';
    h.assets.data!.assets[0].balanceWei = 721_280_000_000_000n;
  });
  await page.getByRole('button', { name: 'Test send' }).click();
  const amount = page.getByLabel('Amount', { exact: true });
  await amount.fill('1');
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxInputs?.length ?? 0)).toBe(0);
  await page.getByRole('button', { name: 'Max', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxInputs?.length)).toBe(1);
  await expect(amount).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Checking Max…', exact: true })).toBeDisabled();
  await page.getByLabel('Recipient address').fill('0x2222222222222222222222222222222222222222');
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxInputs?.length)).toBe(1);
  await page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxResolvers?.[0].resolve(700_000_000_000_000n));
  await expect(amount).toHaveValue('');
  await page.getByRole('button', { name: 'Max', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxInputs?.length)).toBe(2);
  await page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxResolvers?.[1].resolve(200_000_000_000_000n));
  await expect(amount).toHaveValue('0.0002');
  await amount.fill('1');
  await page.getByRole('button', { name: 'Max', exact: true }).click();
  await expect(amount).toHaveValue('0.0002');
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxInputs)).toEqual([
    expect.objectContaining({ recipient: '0x1111111111111111111111111111111111111111' }),
    expect.objectContaining({ recipient: '0x2222222222222222222222222222222222222222' }),
  ]);
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.sends.length)).toBe(0);
});

test('native Send Max leaves a later manual edit intact when the cold fee check completes', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => { (window as unknown as { H: SendHarness }).H.deferMax = true; });
  await page.getByRole('button', { name: 'Test send' }).click();
  await page.getByRole('button', { name: 'Max', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxResolvers?.length)).toBe(1);
  await page.getByLabel('Amount', { exact: true }).fill('0.123');
  await page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxResolvers?.[0].resolve(900_000_000_000_000_000n));
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('0.123');
});

test('ERC20 Send Max applies the exact balance without a fee request', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.assets.data!.assets = [{ id: 'fxusd', chainId: 1, tokenAddress: '0x3333333333333333333333333333333333333333', symbol: 'fxUSD', decimals: 18,
      balanceWei: 123_456_789_123_456_789_123n, balance: '123.456789123456789123' }];
  });
  await page.getByRole('button', { name: 'Test send' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('999');
  await page.getByRole('button', { name: 'Max', exact: true }).click();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('123.456789123456789123');
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.prepares)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.maxInputs?.length ?? 0)).toBe(0);
});

test('Send submitted footer stays compact and never labels a hash or estimated fee as confirmed', async ({ page }) => {
  await mount(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await openSendReview(page);
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  const submitted = page.getByRole('region', { name: 'Send submitted', exact: true });
  await expect(submitted.getByRole('heading', { name: 'Submitted', exact: true })).toBeVisible();
  await expect(submitted.getByText('Track network confirmation in History.')).toBeVisible();
  const details = submitted.getByLabel('Submitted transaction details', { exact: true });
  await expect(details.locator('dt')).toHaveText(['Transaction submitted', 'Network fee']);
  await expect(details.getByText('Pending confirmation', { exact: true })).toBeVisible();
  await expect(details.getByRole('link', { name: 'View submitted transaction on explorer' })).toHaveAttribute('href', `https://etherscan.io/tx/0x${'a'.repeat(64)}`);
  await expect(submitted.getByRole('link', { name: 'View history', exact: true })).toHaveAttribute('href', '/history');
  await expect(submitted.getByText('Transaction Confirmed', { exact: true })).toHaveCount(0);
  await expect(details).not.toContainText('$0.00');
  await expect(details).not.toContainText('estimated');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.sends.length)).toBe(1);
});

for (const change of ['network', 'wallet mode'] as const) test(`Send cannot adopt a ${change} change committed immediately before confirmation`, async ({ page }) => {
  await mount(page);
  await openSendReview(page);
  await page.evaluate(change => {
    const h = (window as unknown as { H: SendHarness }).H;
    if (change === 'network') h.wallet.chainId = 8453;
    else h.wallet.isEmbedded = false;
    h.confirmDuringCommit = true; h.render();
  }, change);
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('0.1');
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.prepares)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.sends.length)).toBe(0);
});

for (const change of ['network', 'wallet mode', 'fee preference'] as const) {
  test(`Send invalidates accepted terms after a ${change} change and preserves editable inputs`, async ({ page }) => {
    await mount(page);
    await page.setViewportSize(change === 'wallet mode' ? { width: 1280, height: 800 } : { width: 320, height: 568 });
    await openSendReview(page);
    await page.evaluate((change) => {
      const h = (window as unknown as { H: SendHarness }).H;
      if (change === 'network') h.wallet.chainId = 8453;
      else if (change === 'wallet mode') h.wallet.isEmbedded = false;
      else {
        localStorage.setItem('fxaeon.settings.v1', JSON.stringify({ gasTier: 'rapid' }));
        window.dispatchEvent(new Event('fxaeon:settings-updated'));
      }
      h.render();
    }, change);
    await expect(page.getByRole('heading', { name: 'Review send', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('0.1');
    await expect(page.getByLabel('Recipient address')).toHaveValue('0x2222222222222222222222222222222222222222');
    expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.sends.length)).toBe(0);
    await page.getByRole('button', { name: 'Review', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Review send', exact: true })).toBeVisible();
  });
}

test('Send ignores a late preparation after a network change and keeps the newer review usable', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Test send', exact: true }).click();
  await page.getByLabel('Amount', { exact: true }).fill('0.1');
  await page.getByLabel('Recipient address').fill('0x2222222222222222222222222222222222222222');
  await page.evaluate(() => { (window as unknown as { H: SendHarness }).H.deferPrepare = true; });
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { H: SendHarness }).H.prepareResolvers?.length)).toBe(1);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.wallet.chainId = 8453; h.deferPrepare = false; h.render();
  });
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review send', exact: true })).toBeVisible();
  await page.evaluate(() => (window as unknown as { H: SendHarness }).H.prepareResolvers?.shift()?.());
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Submitted', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.sends.length)).toBe(1);
});

test('Send expiration requires an explicit updated fee review before any wallet request', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => { (window as unknown as { H: SendHarness }).H.quoteLifetime = 150; });
  await openSendReview(page);
  await expect(page.getByRole('button', { name: 'Review updated fee', exact: true })).toBeVisible();
  await page.evaluate(() => { (window as unknown as { H: SendHarness }).H.quoteLifetime = 30000; });
  await page.getByRole('button', { name: 'Review updated fee', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.sends.length)).toBe(0);
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Submitted', exact: true })).toBeVisible();
});

for (const increased of ['estimated fee', 'priority ceiling', 'maximum ceiling'] as const) {
  test(`Send requires updated review when ${increased} increases despite a smaller native reserve`, async ({ page }) => {
    await mount(page);
    await openSendReview(page);
    await page.evaluate((increased) => {
      const h = (window as unknown as { H: SendHarness }).H;
      h.requiredNative = 100500000000000000n;
      if (increased === 'estimated fee') h.fee = 300000000000000n;
      else if (increased === 'priority ceiling') h.priorityFee = 2000000000n;
      else h.maxFee = 30000000000n;
    }, increased);
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Network cost changed');
    expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.sends.length)).toBe(0);
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Submitted', exact: true })).toBeVisible();
  });
}

test('Send keeps a deliberate adapter chain switch latched and requires fresh review after rejected signing', async ({ page }) => {
  await mount(page);
  await openSendReview(page);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.wallet.sendTransaction = async (request) => {
      h.sends.push(request); h.wallet.chainId = 1; h.render();
      throw new Error('User rejected the request.');
    };
  });
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review updated fee', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.records.length)).toBe(0);
  await page.getByRole('button', { name: 'Edit transfer', exact: true }).click();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('0.1');
  await expect(page.getByLabel('Recipient address')).toHaveValue('0x2222222222222222222222222222222222222222');
});

test('Send latches repeated confirmation through a delayed signature and publishes its reviewed-network result once', async ({ page }) => {
  await mount(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openSendReview(page);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness & { finishSend?: () => void } }).H;
    h.wallet.sendTransaction = async (request) => {
      h.sends.push(request); h.wallet.chainId = 1; h.render();
      await new Promise<void>(resolve => { h.finishSend = resolve; });
      return { hash: `0x${'a'.repeat(64)}` };
    };
  });
  await page.getByRole('button', { name: 'Confirm', exact: true }).evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click(); });
  await expect(page.getByRole('button', { name: 'Confirm in wallet', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.sends.length)).toBe(1);
  await page.evaluate(() => (window as unknown as { H: { finishSend?: () => void } }).H.finishSend?.());
  await expect(page.getByRole('heading', { name: 'Submitted', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View history', exact: true })).toHaveAttribute('href', '/history');
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.records.length)).toBe(1);
});

test('Send settings price the selected Base asset network instead of the connected Ethereum network', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    const asset = h.assets.data!.assets[0];
    h.assets.data!.assets = [{ ...asset, id: 'base-eth', chainId: 8453 }];
    h.render();
  });
  await page.getByRole('button', { name: 'Test send', exact: true }).click();
  await page.getByRole('button', { name: /Transaction settings/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { H: { settingsChains?: number[] } }).H.settingsChains)).toEqual([8453]);
  await page.getByRole('button', { name: 'Close transaction settings', exact: true }).click();
  await page.getByLabel('Amount', { exact: true }).fill('0.1');
  await page.getByLabel('Recipient address').fill('0x2222222222222222222222222222222222222222');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review send' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.preparedInputs[0]?.chainId)).toBe(8453);
});

test('Send omits the gas-only settings gear in the webapp', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness & { providerMode: string } }).H;
    h.providerMode = 'browser';
    h.render();
  });
  await page.getByRole('button', { name: 'Test send', exact: true }).click();
  await expect(page.getByRole('button', { name: /Transaction settings/ })).toHaveCount(0);
  await expect(page.getByText('Confirm the network fee in your wallet before signing.', { exact: true })).toHaveCount(0);
});

test('send keeps its chosen token and network when live holdings reorder, then requires explicit reselection after depletion', async ({ page }) => {
  await mount(page);
  await page.setViewportSize({ width: 393, height: 852 });
  await page.getByRole('button', { name: 'Test send' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('0.1');
  await page.getByLabel('Recipient address').fill('0x2222222222222222222222222222222222222222');
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    const ethereum = h.assets.data!.assets[0];
    h.assets.data!.assets = [{ ...ethereum, id: 'base-eth', chainId: 8453, balance: '2', balanceWei: 2n * 10n ** 18n }, ethereum];
    h.render();
  });
  await expect(page.getByRole('button', { name: 'Asset to send: ETH on Ethereum', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review send' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.preparedInputs[0])).toMatchObject({ chainId: 1, tokenAddress: null, amount: '0.1' });
  await page.getByRole('button', { name: 'Edit transfer' }).click();
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    // An authoritative zero removes the row entirely, just as the real merger does.
    h.assets.data!.assets = h.assets.data!.assets.filter((asset) => asset.chainId === 8453);
    h.render();
  });
  await expect(page.getByRole('button', { name: 'Asset to send: ETH on Ethereum', exact: true })).toBeVisible();
  await expect(page.getByText('Available: 0 ETH')).toBeVisible();
  await expect(page.getByRole('button', { name: 'No ETH to send', exact: true })).toBeDisabled();
  await page.getByLabel('Amount', { exact: true }).press('Enter');
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.prepares)).toBe(1);
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('0.1');
  await page.getByRole('button', { name: 'Asset to send: ETH on Ethereum', exact: true }).click();
  await page.getByRole('option', { name: 'ETH on Base', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Asset to send: ETH on Base', exact: true })).toBeVisible();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Recipient address')).toHaveValue('0x2222222222222222222222222222222222222222');
});

test('send distinguishes loading, failed and verified empty holdings; retry preserves inputs and runs once', async ({ page }, info) => {
  await mount(page);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.assets.data = null;
    h.assets.status = 'loading';
  });
  await page.getByRole('button', { name: 'Test send' }).click();
  await expect(page.getByRole('button', { name: 'Loading assets', exact: true })).toBeDisabled();
  const draft = '1.573275025765343';
  await page.getByLabel('Amount', { exact: true }).fill(draft);
  await page.getByLabel('Recipient address').fill('0x2222222222222222222222222222222222222222');
  for (const status of ['unavailable', 'partial']) {
    await page.evaluate((status) => { const h = (window as unknown as { H: SendHarness }).H; h.assets.status = status; h.render(); }, status);
    await expect(page.getByRole('status', { name: 'Balance unavailable' })).toHaveText('');
    await expect(page.getByRole('button', { name: 'Check balances', exact: true })).toBeDisabled();
    await expect(page.getByText('No assets', { exact: true })).toHaveCount(0);
  }
  for (const width of [320, 393, 412, 480]) {
    await page.setViewportSize({ width, height: 818 });
    const retry = page.getByRole('button', { name: 'Retry balances', exact: true });
    await expect(retry).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const preview = page.locator('#send-amount + span');
    await expect(preview).toHaveText('1.5732');
    expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`send-unavailable-${width}.png`) });
  }
  const fieldsAndAction = () => page.locator('#send-amount, #send-recipient, .button-primary').evaluateAll(nodes =>
    nodes.map(node => { const { x, y, width, height } = node.getBoundingClientRect(); return [x, y, width, height]; }));
  const beforeRetry = await fieldsAndAction();
  await page.getByRole('button', { name: 'Retry balances', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry balances', exact: true })).toBeDisabled();
  expect(await fieldsAndAction()).toEqual(beforeRetry);
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.refreshes)).toBe(1);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.assets.status = 'ready';
    h.assets.data = { assets: [], networks: { 1: { status: 'ready' }, 8453: { status: 'ready' } } };
    h.finishRefresh?.();
  });
  await expect(page.getByRole('button', { name: 'No assets to send', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Retry balances', exact: true })).toHaveCount(0);
  expect(await fieldsAndAction()).toEqual(beforeRetry);
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue(draft);
  await expect(page.getByLabel('Recipient address')).toHaveValue('0x2222222222222222222222222222222222222222');
});

test('send rechecks retained holdings but never turns an unavailable selected balance into zero', async ({ page }) => {
  await mount(page);
  await page.getByRole('button', { name: 'Test send' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('0.1');
  await page.getByLabel('Recipient address').fill('0x2222222222222222222222222222222222222222');
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.assets.status = 'unavailable';
    h.assets.data!.networks[1].status = 'unavailable';
    h.render();
  });
  await expect(page.getByText('Last checked: 1 ETH')).toBeVisible();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review send' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.prepares)).toBe(1);
  await page.getByRole('button', { name: 'Edit transfer' }).click();
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.assets.data!.assets = [];
    h.render();
  });
  await expect(page.getByRole('status', { name: 'Balance unavailable' })).toHaveText('');
  await expect(page.getByText('Available: 0 ETH')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check ETH balance', exact: true })).toBeDisabled();
  await page.getByLabel('Amount', { exact: true }).press('Enter');
  expect(await page.evaluate(() => (window as unknown as { H: SendHarness }).H.prepares)).toBe(1);
  await page.evaluate(() => {
    const h = (window as unknown as { H: SendHarness }).H;
    h.assets.status = 'loading';
    h.assets.data!.networks[1].status = 'pending';
    h.render();
  });
  await expect(page.getByRole('status', { name: 'Loading balance' })).toHaveText('');
  await expect(page.getByText('Couldn’t refresh balances', { exact: true })).toHaveCount(0);
});
test('partial history keeps the verified transfer and recovers its missing row on retry', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => {
    const { H } = window as unknown as { H: { activity: { data: { partial: boolean } }; render(): void } };
    H.activity.data.partial = true;
    H.render();
  });
  const row = page.getByRole('button').filter({ hasText: 'Received' });
  await expect(row).toContainText('+0.123 ETH');
  await expect(row.getByText('$246.00', { exact: true })).toBeVisible();
  await expect(row).not.toContainText(/\bnow\b/i);
  await page.evaluate(() => {
    const { H } = window as unknown as { H: { prices: object; render(): void } };
    H.prices = {};
    H.render();
  });
  const priceBar = row.getByRole('status', { name: 'Current USD value unavailable' }).locator('.missing-value-bar');
  await expect(priceBar).toBeVisible();
  await expect(priceBar).toHaveCSS('animation-name', 'none');
  await expect(row).toContainText('+0.123 ETH');
  const failed = page.getByRole('status', { name: 'Some history unavailable' });
  const bars = failed.locator('.skeleton');
  await expect(bars).toHaveCount(5);
  for (const bar of await bars.all()) {
    await expect(bar).toBeVisible();
    await expect(bar).toHaveCSS('animation-name', 'none');
    await expect(bar).toHaveCSS('background-image', 'none');
    await expect(bar).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(failed).toHaveCount(0);
  await expect(row).toContainText('+0.123 ETH');
});

test('receipt failure reserves status and cost in the detail sheet and Retry resolves both', async ({ page }, info) => {
  await mount(page);
  await page.setViewportSize({ width: 390, height: 844 });
  type ReceiptFixture = { H: { receipt: { isFetching?: boolean; isError?: boolean }; render(): void } };
  await page.evaluate(() => { (window as unknown as ReceiptFixture).H.receipt = { isFetching: true }; });
  await page.getByRole('button').filter({ hasText: 'Received' }).click();
  const dialog = page.getByRole('dialog', { name: 'Transaction details' });
  const footer = dialog.locator('footer');
  const facts = dialog.locator('dl').first();
  const height = (element: import('@playwright/test').Locator) => element.evaluate(node => node.getBoundingClientRect().height);
  await expect(dialog.getByRole('status', { name: 'Transaction cost loading' })).toBeVisible();
  await expect(dialog.getByRole('status', { name: 'Receipt status loading' })).toBeVisible();
  const pending = [await height(facts), await height(footer)];
  await page.evaluate(() => { const { H } = window as unknown as ReceiptFixture; H.receipt = { isError: true }; H.render(); });
  for (const name of ['Transaction cost unavailable', 'Receipt status unavailable']) {
    const bar = dialog.getByRole('status', { name }).locator('.missing-value-bar');
    await expect(bar).toBeVisible();
    await expect(bar).toHaveCSS('animation-name', 'none');
    await expect(bar).toHaveCSS('background-image', 'none');
    await expect(bar).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  expect([await height(facts), await height(footer)]).toEqual(pending);
  await dialog.screenshot({ path: info.outputPath('receipt-failed.png'), animations: 'disabled' });
  await dialog.getByRole('button', { name: 'Retry receipt' }).click();
  await expect(facts).toContainText('Confirmed');
  await expect(facts).toContainText('0.000021 ETH');
  expect([await height(facts), await height(footer)]).toEqual(pending);
  await expect(dialog.getByRole('region', { name: 'You received' })).toContainText('+0.123 ETH');
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeInViewport();
});

test('history filters support keyboard selection, cancellation and resetting at phone width', async ({ page }) => {
  await mount(page);
  await page.setViewportSize({ width: 320, height: 568 });
  const status = page.getByRole('combobox', { name: 'Activity status' });
  const received = page.getByRole('button').filter({ hasText: 'Received' });
  await status.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await expect(page.getByRole('option', { name: 'Failed', exact: true })).toHaveAttribute('data-active', 'true');
  await page.keyboard.press('Escape');
  await expect(status).toBeFocused();
  await expect(status).toHaveText('All activity');
  await expect(received).toBeVisible();
  await page.keyboard.press('p');
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Pending');
  await expect(page.getByText('No matching activity', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  const network = page.getByRole('combobox', { name: 'Activity network' });
  await network.click();
  await page.getByRole('option', { name: 'Base', exact: true }).click();
  await expect(network).toBeFocused();
  await expect(received).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(received).toBeVisible();
  await status.click();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(network).toBeFocused();
});

test('history detail fits short/mobile/desktop, closes with focus restored, and filters without extra sections',async({page},info)=>{
  await mount(page);
  for(const size of [{width:320,height:568},{width:393,height:852},{width:1280,height:800}]) {
    await page.setViewportSize(size);
    const row=page.getByRole('button').filter({hasText:'Received'});
    await expect(row.getByText('$246.00', { exact: true })).toBeVisible();
    const clock = row.locator('time');
    await expect(clock).toHaveText(/\d{1,2}:\d{2}\s[AP]M/);
    expect(await clock.evaluate(el => el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right + 1)).toBe(true);
    await row.click();
    const dialog=page.getByRole('dialog',{name:'Transaction details'});
    await expect(dialog).toContainText('$246.00 at current prices');
    const received = dialog.getByRole('region', { name: 'You received', exact: true }).locator('strong[data-direction="in"]');
    await expect(received).toHaveText('+0.123 ETH');
    await expect(received).toHaveAttribute('title', '0.123');
    await expect(received).toBeVisible();
    await expect(dialog.getByText('Confirmed',{exact:true})).toHaveCount(0);
    await expect.poll(async()=>{const bounds=await dialog.boundingBox();return bounds ? bounds.y+bounds.height : Infinity;}).toBeLessThanOrEqual(size.height+1);
    const bounds=await dialog.boundingBox(); expect(bounds!.y).toBeGreaterThanOrEqual(0);
    await expect(dialog.getByRole('button',{name:'Close',exact:true})).toBeInViewport();
    await page.screenshot({path:info.outputPath('history-detail-'+size.width+'.png')});
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(row).toBeFocused();
  }
  await page.getByRole('textbox',{name:'Search activity'}).fill('unknown'); await expect(page.getByText('No matching activity')).toBeVisible();
  await expect(page.getByText('Saved transactions')).toHaveCount(0);
});
test('send reviews recipient first, submits once, and applies gas tiers only to embedded wallets',async({page})=>{
  await mount(page); await page.setViewportSize({width:393,height:852});
  await page.getByRole('button',{name:'Test send'}).click();
  await page.getByLabel('Amount',{exact:true}).fill('0.1'); await page.getByLabel('Recipient address').fill('0x2222222222222222222222222222222222222222');
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Review send'})).toBeVisible();
  expect(await page.evaluate(()=> (window as unknown as {H:{sends:unknown[]}}).H.sends.length)).toBe(0);
  await page.getByRole('button',{name:'Confirm',exact:true}).dblclick(); await expect(page.getByRole('heading',{name:'Submitted'})).toBeVisible();
  const sent=await page.evaluate(()=> (window as unknown as {H:{sends:Array<{nonce:number;maxFeePerGas:bigint}>;records:Array<{operation:string}>}}).H);
  expect(sent.sends).toHaveLength(1); expect(sent.sends[0].nonce).toBe(7); expect(sent.sends[0].maxFeePerGas).toBe(20000000000n); expect(sent.records[0].operation).toBe('sendAsset');
  await mount(page);
  await page.evaluate(()=>{const h=(window as unknown as {H:{wallet:{isEmbedded:boolean};render:()=>void}}).H;h.wallet.isEmbedded=false;h.render();});
  await page.getByRole('button',{name:'Test send'}).click(); await expect(page.getByRole('group',{name:'Network speed'})).toHaveCount(0);
  await page.getByLabel('Amount',{exact:true}).fill('0.1'); await page.getByLabel('Recipient address').fill('0x2222222222222222222222222222222222222222'); await page.getByRole('button',{name:'Review',exact:true}).click(); await page.getByRole('button',{name:'Confirm',exact:true}).click(); await expect(page.getByRole('heading',{name:'Submitted'})).toBeVisible();
  expect(await page.evaluate(()=>Object.keys((window as unknown as {H:{sends:object[]}}).H.sends[0]))).not.toContain('maxFeePerGas');
});
test('send reviews the exact amount it signs, rounds its cost up, and opens on Enter',async({page}, info)=>{
  await mount(page); await page.setViewportSize({width:320,height:640});
  await page.evaluate(()=>{(window as unknown as {H:{fee:bigint}}).H.fee=252000000000001n;});
  await page.getByRole('button',{name:'Test send'}).click();
  await expect(page.getByText('Available: 1 ETH')).toBeVisible();
  const amount=page.getByLabel('Amount',{exact:true});
  await amount.fill('0.123456789012345678');
  await amount.blur();
  const preview = page.locator('#send-amount + span');
  await expect(preview).toHaveText('0.12345');
  expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('send-compact-320.png') });
  await amount.focus();
  await expect(amount).toHaveValue('0.123456789012345678');
  const picker = page.getByRole('button', { name: 'Asset to send: ETH on Ethereum', exact: true });
  const network = picker.getByText('Ethereum', { exact: true });
  await expect(network).toBeVisible();
  expect(await network.evaluate(label => label.scrollWidth <= label.clientWidth)).toBe(true);
  const [fieldBox, pickerBox] = await Promise.all([amount.boundingBox(), picker.boundingBox()]);
  expect(Math.abs(fieldBox!.y + fieldBox!.height / 2 - pickerBox!.y - pickerBox!.height / 2)).toBeLessThan(2);
  // The recipient is still missing: Enter does nothing and the action names what is needed.
  await amount.press('Enter');
  await expect(page.getByRole('button',{name:'Enter a recipient',exact:true})).toBeDisabled();
  expect(await page.evaluate(()=>(window as unknown as {H:{prepares:number}}).H.prepares)).toBe(0);
  const recipient=page.getByLabel('Recipient address');
  await recipient.fill('0x2222222222222222222222222222222222222222');
  await recipient.press('Shift+Enter');
  await expect(recipient).toHaveValue('0x2222222222222222222222222222222222222222');
  expect(await page.evaluate(()=>(window as unknown as {H:{prepares:number}}).H.prepares)).toBe(0);
  await recipient.press('Enter');
  await expect(page.getByRole('heading',{name:'Review send'})).toBeVisible();
  // Every digit that will be signed, stepped down to fit the narrowest card instead of overflowing it.
  const signed=page.getByText('0.123456789012345678 ETH',{exact:true});
  await expect(signed).toBeVisible();
  const fit=await signed.evaluate((element)=>{const card=element.closest('section')!.getBoundingClientRect();const box=element.getBoundingClientRect();return {inside:box.left>=card.left-1&&box.right<=card.right+1,overflow:element.scrollWidth-element.clientWidth};});
  expect(fit).toEqual({inside:true,overflow:0});
  // 0.000252000000000001 ETH is an estimate: rounded up to three significant digits, never down.
  const networkCost = page.getByTitle('0.000252000000000001 ETH', { exact: true });
  await expect(networkCost).toBeVisible();
  // At phone width the estimate and its token must fit on one line above the USD value.
  const feeLines = await networkCost.evaluate(element => {
    const range = document.createRange();
    range.setStart(element, 0);
    range.setEndBefore(element.querySelector('[data-usd-state]')!);
    return new Set(Array.from(range.getClientRects(), rect => rect.top)).size;
  });
  expect(feeLines).toBe(1);
  expect(await networkCost.evaluate((element) => [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join('').trim())).toBe('≈ 0.000253 ETH');
  const loadingUsd = networkCost.getByRole('status', { name: 'Loading USD value', exact: true });
  await expect(loadingUsd).toBeVisible();
  const pendingBox = await loadingUsd.boundingBox();
  await page.evaluate(() => {
    const { H } = window as unknown as { H: SendHarness };
    H.sendPriceStatus = 'unavailable';
    H.render();
  });
  const unavailableUsd = networkCost.getByRole('status', { name: 'USD value unavailable', exact: true });
  const bar = unavailableUsd.locator('.missing-value-bar');
  await expect(bar).toBeVisible();
  await expect(bar).toHaveCSS('animation-name', 'none');
  expect(await unavailableUsd.boundingBox()).toEqual(pendingBox);
  await expect(networkCost).toHaveText('≈ 0.000253 ETH');
  await page.screenshot({ path: info.outputPath('send-review-320.png'), animations: 'disabled' });
});
