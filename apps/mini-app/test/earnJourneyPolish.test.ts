import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Check, ExternalLink, Info, RefreshCw } from 'lucide-react';
import { formatUnits, parseUnits } from 'viem';
import { decimalToUnits, formatBalanceDecimal, formatSignificantDecimal, formatSignificantDecimalUp } from '../src/lib/amount';
import { fxSaveApyObservationIsCurrent } from '../src/lib/fxSaveApyCache';
import { formatVaultUsd } from '../src/lib/formatVaultUsd';
import { fxSaveShareUsdValue } from '../src/lib/fxSaveShareValue';
import { claimAvailability } from '../src/lib/earnState';
import { selectWalletTasks } from '../src/lib/taskState';
import { FX_TOKENS } from '../src/lib/fx/tokens';
import { formatUsd, parseCoinGeckoTokenPriceResponse, USD_PRICE_MAX_AGE_MS, type UsdPriceSnapshot } from '../src/lib/prices';

// Resolve esbuild through the declared tsx dependency, including strict pnpm
// layouts, without adding a new application dependency for these tests.
const require = createRequire(import.meta.url);
const { transformSync } = createRequire(require.resolve('tsx/package.json'))('esbuild') as {
  transformSync: (input: string, options: Record<string, string>) => { code: string };
};

const globalReact = globalThis as typeof globalThis & { React?: typeof React };
const previousReact = globalReact.React;
globalReact.React = React;
after(() => { if (previousReact) globalReact.React = previousReact; else Reflect.deleteProperty(globalThis, 'React'); });

// Execute the actual Earn display and transition functions with deterministic,
// wallet-free bindings. These tests neither query a chain nor sign a plan.
function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8');
}
const page = source('../src/app/earn/page.tsx');
const pageText = page;
const css = source('../src/components/SavingsWorkspace.module.css');
const presentation = Object.fromEntries([...css.matchAll(/\.([_a-zA-Z][\w-]*)/g)].map(match => [match[1], match[1]]));
/** These source-level functions begin in column zero. Slice between top-level
 * declarations, then let the installed esbuild parser validate/compile TSX.
 * No extraction by a nested closing brace and no alternate implementation. */
function declaration(file: string, name: string) {
  const start = new RegExp(`^(?:export (?:default )?)?function ${name}\\(`, 'm').exec(file);
  assert.ok(start, `${name} exists`);
  const rest = file.slice(start.index);
  const next = /\n(?=(?:export (?:default )?)?(?:function|type|interface|const) )/.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).replace(/^export (?:default )?/, '');
}
const earn = declaration(page, 'EarnPage');
function variable(name: string) {
  const start = earn.indexOf(`  const ${name} = `);
  assert.notEqual(start, -1, `${name} declaration exists`);
  const rest = earn.slice(start);
  const next = /\n {2}(?=const |useEffect\()/.exec(rest);
  assert.ok(next, `${name} has a following declaration boundary`);
  return rest.slice(0, next.index);
}
const MetricLabel = ({ label, definition, help }: { label: string; definition?: string; help?: string }) => React.createElement('span', null,
  label, (definition || help) && React.createElement('button', { type: 'button', 'aria-label': `About ${label}`, 'data-definition': definition, 'data-help': help }, 'i'));
const TokenIcon = ({ symbol }: { symbol: string }) => React.createElement('span', { 'data-token': symbol });
const ChainIcon = () => React.createElement('span', { 'data-chain': 'Ethereum' });
const MissingValue = ({ label, status }: { label: string; status: string }) => React.createElement('span', { 'aria-label': label, 'data-value-status': status });
const ValueOrSkeleton = ({ value }: { value: React.ReactNode }) => React.createElement(React.Fragment, null, value);
function evaluate<T>(code: string, bindings: object = {}): T {
  const js = transformSync(code, { target: 'es2020', loader: 'tsx', jsx: 'transform', jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment', format: 'cjs' }).code;
  return runInNewContext(js, {
    React, Check, ExternalLink, Info, RefreshCw, InfoHelp: () => null, MetricLabel, TokenIcon, ChainIcon, MissingValue, ValueOrSkeleton,
    fxSaveApyObservationIsCurrent, fxSaveShareUsdValue,
    claimAvailability, selectWalletTasks, decimalToUnits, formatUsd, formatVaultUsd, formatUnits, formatSignificantDecimal, formatSignificantDecimalUp, presentation, styles: {},
    // Without a price provider an amount renders only its token text.
    useAmountInUnit: () => ({ usd: null }), ...bindings,
  }) as T;
}
const helpers = ['VaultAmount', 'formatDisplayAmount', 'formatTimestamp', 'formatRatio', 'formatCooldown'].map(name => declaration(page, name)).join('\n')
  + '\n' + declaration(source('../src/app/trade/fxUi.ts'), 'formatAmount');
const now = 1_780_000_000_000;
const quote = (overrides: Partial<UsdPriceSnapshot> = {}): UsdPriceSnapshot => ({ status: 'ready', prices: { fxSAVE: 1.12345 }, updatedAt: now, ...overrides });

test('per-share value uses the address-matched fxSAVE quote, not fxSP or fxUSD', () => {
  const address = FX_TOKENS.fxSAVE.address.toLowerCase();
  const parsed = parseCoinGeckoTokenPriceResponse({ [address]: { usd: 1.12345, last_updated_at: now / 1000 } }, 'fxSAVE', now / 1000)!;
  assert.equal(fxSaveShareUsdValue(quote({ prices: { fxSAVE: parsed.price }, updatedAt: parsed.timestamp * 1000 }), now), 1.12345);
  const missing = parseCoinGeckoTokenPriceResponse({ [FX_TOKENS.fxUSDBasePool.address.toLowerCase()]: { usd: 1.04, last_updated_at: now / 1000 } }, 'fxSAVE', now / 1000);
  assert.equal(missing, null, 'other asset quotes cannot substitute for fxSAVE');
  assert.equal(fxSaveShareUsdValue(quote({ prices: { fxUSDBasePool: 1.04, fxUSD: .998 } }), now), null);

});

test('per-share values reject missing, invalid, stale, future and failed data', () => {
  for (const invalid of [0, -1, Number.NaN, Infinity, '1.12', null, undefined]) {
    assert.equal(fxSaveShareUsdValue(quote({ prices: { fxSAVE: invalid } as UsdPriceSnapshot['prices'] }), now), null);
  }
  for (const updatedAt of [null, 0, now - USD_PRICE_MAX_AGE_MS - 1, now + 30_001]) {
    assert.equal(fxSaveShareUsdValue(quote({ updatedAt }), now), null);
  }
  for (const status of ['stale', 'unavailable'] as const) assert.equal(fxSaveShareUsdValue(quote({ status }), now), null);
  assert.equal(fxSaveShareUsdValue(quote({ status: 'loading', prices: {} }), now), null);
  assert.equal(fxSaveShareUsdValue(quote({ prices: { fxUSD: 1, fxUSDBasePool: 1.25 } }), now), null);
});

test('per-asset validation time, not a fresher unrelated quote, controls fxSAVE freshness', () => {
  assert.equal(fxSaveShareUsdValue(quote({ updatedAts: { fxSAVE: now - USD_PRICE_MAX_AGE_MS - 1, fxUSD: now } }), now), null);
  assert.equal(fxSaveShareUsdValue(quote({ status: 'partial', updatedAt: now - USD_PRICE_MAX_AGE_MS - 1, updatedAts: { fxSAVE: now } }), now), 1.12345);
});

const pending = { hasPendingRedeem: true, pendingSharesWei: 50n * 10n ** 18n, isCooldownComplete: false, redeemableAt: 2_000 };
const ready = { ...pending, isCooldownComplete: true };
function summary({ claimable = ready as typeof ready | null, redeemStatus = pending, readWarnings = [] as string[], connected = true } = {}) {
  const data = connected ? { walletAddress: '0x1111111111111111111111111111111111111111',
    balance: { balanceWei: 1000n * 10n ** 18n, assetsWei: 1100n * 10n ** 18n }, claimable, redeemStatus } : null;
  const props = { data, connected, loading: false, onRefresh: async () => {}, readWarnings, config: null,
    fxSaveApy: null, fxSaveApyStatus: 'unavailable', onClaim: () => {}, claimTriggerRef: { current: null } };
  const before = structuredClone(data);
  const html = renderToStaticMarkup(evaluate<React.ReactNode>([
    helpers, declaration(page, 'ReadyClaimBanner'), declaration(source('../src/components/ProductUI.tsx'), 'StatusNotice'),
    declaration(page, 'SavingsSummary'), declaration(page, 'WithdrawalStatus'),
    '<><SavingsSummary {...props} />{props.connected && <WithdrawalStatus {...props} />}</>;',
  ].join('\n'), { props }));
  assert.deepEqual(data, before, 'summary rendering must not mutate a wallet/claim read');
  return html;
}

test('ready banner keeps one review action and drops only repetitive explanation', () => {
  const html = summary();
  assert.match(html, /class="readyClaim" role="status"/);
  assert.match(html, /Ready to claim/);
  assert.equal((html.match(/>Review claim<\/button>/g) ?? []).length, 1);
  assert.doesNotMatch(html, /Review the verified assets available|Withdrawal ready to claim|No payout yet/);
  assert.match(css, /\.readyClaim button \{[^}]*min-height: 44px/);
  assert.doesNotMatch(css, /\.readyClaim[^}]*height: 140px/);
});

test('pending, unavailable and fallback redemption reads never gain a ready action', () => {
  const waiting = summary({ claimable: pending });
  assert.match(waiting, /Withdrawal pending/);
  assert.match(waiting, /Available after/);
  assert.doesNotMatch(waiting, /class="readyClaim"|>Review claim</);
  const missing = summary({ claimable: null, redeemStatus: ready });
  assert.doesNotMatch(missing, /class="readyClaim"|>Review claim</);
  for (const warning of ['claim status', 'redemption status']) {
    const html = summary({ readWarnings: [warning] });
    assert.match(html, /Withdrawal status unavailable/);
    assert.match(html, /aria-label="Withdrawal status unavailable"/);
    assert.doesNotMatch(html, /class="readyClaim"|>Review claim</);
  }
});

test('overview retains vault totals and omits the duplicate wallet value', () => {
  assert.doesNotMatch(summary(), /Value per fxSAVE|Your fxSAVE value|Last verified fxSAVE value/);
  assert.match(summary(), /Total Deposits/);
  assert.doesNotMatch(summary({ connected: false }), /Value per fxSAVE/);
  assert.match(summary({ connected: false }), /Total Deposits/);
});

function transitions(mode = 'withdraw', token = 'fxUSD') {
  const writes: Record<string, unknown> = {};
  const setters = Object.fromEntries(['Mode', 'Token', 'Amount', 'Shares', 'Instant', 'ReviewStage', 'ReviewRevision', 'ResumeReview', 'PublicDepositEstimate'].map(key => [`set${key}`, (value: unknown) => { writes[key] = value; }]));
  const code = [variable('resetEarnContext'), variable('changeMode'), variable('changeToken'), '({ resetEarnContext, changeMode, changeToken });'].join('\n');
  const actions = evaluate<{ resetEarnContext: () => void; changeMode: (mode: string) => void; changeToken: (token: string) => void }>(code,
    { ...setters, useCallback: (callback: unknown) => callback, resetTransactionAmounts: () => ({ amount: '', shares: '' }), mode, token });
  return { writes, ...actions };
}

test('fresh withdrawal uses cooldown, but mode/token changes do not overwrite selected Instant', () => {
  const initial = /^ {2}const \[instant, setInstant\] = useState\([^;]+;/m.exec(earn);
  assert.ok(initial);
  assert.equal(evaluate<boolean>(`${initial[0]}\ninstant;`, { useState: (value: unknown) => [value, () => {}] }), false);
  const reset = transitions(); reset.resetEarnContext();
  assert.equal(reset.writes.Instant, false);
  assert.equal(reset.writes.PublicDepositEstimate, null, 'changing mode clears a public quote');
  for (const action of [(t: ReturnType<typeof transitions>) => t.changeMode('withdraw'), (t: ReturnType<typeof transitions>) => t.changeToken('usdc')]) {
    const t = transitions(); action(t);
    assert.equal(Object.hasOwn(t.writes, 'Instant'), false, 'an explicit method must survive tab/asset changes');
    if (t.writes.Mode) {
      assert.equal(t.writes.Amount, '');
      assert.equal(t.writes.Shares, '');
    } else {
      assert.equal(Object.hasOwn(t.writes, 'Shares'), false, 'receive-asset changes preserve fxSAVE input');
      assert.equal(t.writes.ReviewStage, 'input');
      assert.equal(t.writes.ResumeReview, 0);
    }
  }
});

test('same Earn asset is a no-op, while actual deposit input-unit changes reset amounts', () => {
  const unchanged = transitions(); unchanged.changeToken('fxUSD');
  assert.deepEqual(unchanged.writes, {});
  const changed = transitions('deposit'); changed.changeToken('usdc');
  assert.equal(changed.writes.Amount, ''); assert.equal(changed.writes.Shares, '');
  assert.equal(changed.writes.ReviewStage, 'input');
  assert.equal(changed.writes.PublicDepositEstimate, null, 'changing the deposit asset clears its prior quote');
});

test('signature-required drafts preserve explicit method, amounts, token and slippage', () => {
  const marker = earn.indexOf('restoredDraftIdRef.current = draftId');
  assert.notEqual(marker, -1);
  const start = earn.lastIndexOf('  useEffect(() => {', marker);
  const end = earn.indexOf('\n  }, [', marker);
  assert.ok(start >= 0 && end > marker);
  const effect = earn.slice(start, earn.indexOf(');', end) + 2);
  for (const instant of [true, false]) {
    const writes: Record<string, unknown> = {};
    const state = { mode: 'withdraw', token: 'usdc', amount: '7.5', shares: '12.345', instant, slippage: '0.8' };
    const setters = Object.fromEntries(['Mode', 'Token', 'Amount', 'Shares', 'Instant', 'Slippage', 'ReviewStage', 'ReviewRevision', 'ResumeReview'].map(key => [`set${key}`, (value: unknown) => { writes[key] = value; }]));
    evaluate([declaration(page, 'isEarnMode'), declaration(page, 'isSaveToken'), effect].join('\n'), {
      ...setters, useEffect: (callback: () => void) => callback(), reviewStage: 'input', wallet: { address: '0x1111111111111111111111111111111111111111', chainId: 1 },
      signatureDraftIdFromSearch: () => 'draft-id', restoredDraftIdRef: { current: null }, restoreEarnDraft: () => state,
      window: { location: { search: '?fxDraft=draft-id', href: 'https://fxaeon.local/earn?fxDraft=draft-id' }, history: { state: null, replaceState() {} } }, URL,
    });
    for (const [name, value] of Object.entries(state)) assert.equal(writes[name[0].toUpperCase() + name.slice(1)], value);
  }
});

function editor(token: 'fxUSD' | 'fxUSDBasePool', instant: boolean, config: object | null, mode: 'deposit' | 'withdraw' = 'withdraw', zeroBalance = false, configLoading = false) {
  const props = { mode, token, instant, shares: '2', amount: '', config, estimateConfig: config,
    walletData: zeroBalance ? { balance: { balanceWei: 0n } } : null,
    balances: zeroBalance ? { [token]: { status: 'ready', amount: '0' } } : undefined,
    balanceStatus: zeroBalance ? 'ready' : 'disconnected',
    configLoading, onTokenChange() {}, onAmountChange() {}, onSharesChange() {}, onWithdrawalMethodChange() {}, onDeposit() {}, balanceUnavailable: false };
  const ChoiceCards = ({ options }: { options: { value: string; label: string; description?: React.ReactNode }[] }) => React.createElement('fieldset', null, options.map(option => React.createElement('label', { key: option.value }, option.label, ' ', option.description)));
  return renderToStaticMarkup(evaluate<React.ReactNode>([helpers, declaration(page, 'directFxSaveEstimate'), declaration(page, 'EstimateRow'), declaration(page, 'EarnActionEditor'), 'EarnActionEditor(props);'].join('\n'), {
    props, ChoiceCards, AmountField: ({ emptyBalanceAction }: { emptyBalanceAction?: React.ReactNode }) => emptyBalanceAction ?? null,
    TokenSelect: () => null, labelToken: (key: string) => key === 'fxUSDBasePool' ? 'fxSP' : key,
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => React.createElement('a', { href }, children),
  }));
}
const config = { cooldownPeriodSeconds: 5400n, instantRedeemFeeRatio: 2n * 10n ** 16n, totalAssetsWei: 12n * 10n ** 18n, totalSupplyWei: 10n * 10n ** 18n };

test('Earn keeps the shared percentage and Max defaults for deposits and whole-share withdrawals', () => {
  for (const mode of ['deposit', 'withdraw']) {
    const fields: Record<string, unknown>[] = [];
    const props = { mode, token: 'fxUSD', instant: false, shares: '', amount: '', config, estimateConfig: null, walletData: null,
      configLoading: false, onTokenChange() {}, onAmountChange() {}, onSharesChange() {}, onWithdrawalMethodChange() {}, onDeposit() {}, balanceUnavailable: false };
    renderToStaticMarkup(evaluate<React.ReactNode>([helpers, declaration(page, 'directFxSaveEstimate'), declaration(page, 'EstimateRow'), declaration(page, 'EarnActionEditor'), 'EarnActionEditor(props);'].join('\n'), {
      props, ChoiceCards: () => null, AmountField: (field: Record<string, unknown>) => { fields.push(field); return null; }, TokenSelect: () => null,
      labelToken: (key: string) => key,
    }));
    assert.equal(fields.length, 1);
    assert.equal(fields[0].showShortcuts, undefined);
    assert.equal(fields[0].showPercentages, undefined);
    assert.equal(fields[0].showMax, undefined);
    assert.equal((fields[0].balanceState as { status: string }).status, 'disconnected');
    assert.equal(fields[0].value, '');
    assert.equal(fields[0].allowAll, mode === 'withdraw' ? true : undefined, 'withdrawal retains its exact whole-share sentinel');
    assert.equal(fields[0].maxAmount, undefined, 'visibility introduces no guessed spending maximum');
  }
});
test('withdrawal fees, configured cooldown, queued payout units and unknown terms stay visible', () => {
  const queued = editor('fxUSD', false, config);
  assert.match(queued, /90m/);
  assert.match(queued, /Instant/);
  assert.match(queued, /Instant 2% fee/);
  assert.match(queued, /Claim assets/);
  assert.match(queued, /fxUSD \/ USDC/);
  assert.match(queued, /Settlement<\/span><strong>Claim after cooldown/);
  assert.doesNotMatch(queued, /Network fees apply to the withdrawal request and claim/);
  const missing = editor('fxUSD', false, null);
  assert.doesNotMatch(missing, /Cooldown and fee unavailable/);
  assert.doesNotMatch(missing, /Vault configuration unavailable/);
  assert.doesNotMatch(missing, /Fee unavailable/);
  assert.match(missing, /aria-label="Cooldown unavailable" data-value-status="unavailable"/);
  assert.match(missing, /aria-label="Instant fee unavailable" data-value-status="unavailable"/);
  assert.doesNotMatch(missing, /Retry vault terms/);
  assert.doesNotMatch(missing, /24h|1% fee|0% fee/);
});

test('instant fee preserves positive dust and exact zero at the review scale', () => {
  for (const instantRedeemFeeRatio of [0n, 1n, 10_000_000_000n, 12_345_678_900_000_000n]) {
    const html = editor('fxUSD', true, { ...config, instantRedeemFeeRatio });
    assert.ok(html.includes(`Instant ${formatUnits(instantRedeemFeeRatio, 16)}% fee`));
  }
});

test('direct fxSP estimates reject excess precision and preserve exact all-share withdrawals', () => {
  const estimate = evaluate<(mode: string, token: string, amount: string, shares: string, terms: object, balance?: bigint) => bigint | undefined>(
    declaration(page, 'directFxSaveEstimate') + '\ndirectFxSaveEstimate;',
  );
  const terms = { totalAssetsWei: 3n, totalSupplyWei: 2n };
  const invalid = '1.0000000000000000009';
  assert.equal(estimate('deposit', 'fxUSDBasePool', invalid, '', terms), undefined);
  assert.equal(estimate('withdraw', 'fxUSDBasePool', '', invalid, terms), undefined);
  assert.equal(estimate('deposit', 'fxUSDBasePool', '0.000000000000000003', '', terms), 2n);
  assert.equal(estimate('withdraw', 'fxUSDBasePool', '', 'all', terms, 3n), 4n);
});

test('instant option retains the numeric fee during refresh and stays quiet without config', () => {
  const updating = editor('fxUSD', true, config, 'withdraw', false, true);
  assert.match(updating, /Instant 2% fee/);
  assert.match(updating, /Settlement<\/span><strong>On confirmation/);
  assert.doesNotMatch(updating, /Claim assets/);
  assert.doesNotMatch(updating, /Updating fee|Fee loading|Fee unavailable/);
  assert.match(editor('fxUSD', true, config), /Instant 2% fee/);
  assert.doesNotMatch(editor('fxUSD', true, null), /Fee unavailable/);
});

test('direct fxSP redemption keeps no-cooldown terms visible outside optional estimate help', () => {
  const html = editor('fxUSDBasePool', false, config);
  assert.match(html, /Estimated payout/);
  assert.match(html, /2\.4 fxSP/);
  assert.match(html, /Settlement<\/span><strong>No cooldown or claim/);
  assert.match(html, /Instant 2% fee/);
  assert.match(html, /data-help="Based on current vault assets and share supply\."/);
  assert.doesNotMatch(html, /data-help="[^"]*no cooldown|24h/);
});

test('Earn keeps zero-balance guidance concise and keeps the editor before historical detail on phones', () => {
  for (const token of ['fxUSD', 'fxUSDBasePool'] as const) {
    const deposit = editor(token, false, config, 'deposit', true);
    assert.equal(deposit.match(/href="\/qr"/g)?.length, 1);
    assert.match(deposit, /Receive assets on Ethereum/);
    assert.doesNotMatch(deposit, /No fxUSD available|choose an asset with a balance/);
  }
  const withdraw = editor('fxUSD', false, config, 'withdraw', true);
  assert.match(withdraw, /Switch to Deposit/);
  assert.doesNotMatch(withdraw, /No fxSAVE yet/);
  assert.ok(pageText.indexOf('<EarnClaimSheet') >= 0 && pageText.indexOf('aria-label="Earn details"') > pageText.indexOf('<EarnClaimSheet'), 'The action precedes historical detail in DOM reading order');
  assert.match(css, /grid-template-areas: 'identity' 'summary' 'action' 'information'/);
  const history = source('../src/components/FxSaveHistory.tsx');
  const sharedPlot = source('../src/components/HistoryPlot.tsx');
  const plotCss = source('../src/components/HistoryPlot.module.css');
  assert.match(history, /import \{[^}]*\bHistoryPlot\b[^}]*\} from '\.\/HistoryPlot'/);
  assert.match(history, /<HistoryPlot\b/);
  assert.match(sharedPlot, /import styles from '\.\/HistoryPlot\.module\.css'/);
  assert.match(sharedPlot, /<svg className=\{styles\.plot\}/);
  const svgRule = plotCss.match(/^\.plot\s*\{([^}]*)\}/m)?.[1] ?? '';
  assert.match(plotCss, /\.card\s*\{[^}]*--plot-height:\s*152px\b/);
  assert.match(svgRule, /height:\s*var\(--plot-height\)/);
  assert.match(svgRule, /color:\s*var\(--mint\)/);
  assert.match(history, /<path d=\{line\} className=\{plot\.trace\}/);
  assert.match(plotCss, /\.trace\s*\{[^}]*stroke:\s*currentColor\b/);
  assert.doesNotMatch(source('../src/components/ProductSections.tsx'), /YieldFlow/);
});

test('direct withdrawal reserves its estimate without inventing an amount', () => {
  const html = editor('fxUSDBasePool', false, null);
  assert.doesNotMatch(html, />Receive<|>0 fxSP</);
  assert.match(html, /aria-label="Estimated fxSP received unavailable"/);
  assert.match(html, /Settlement<\/span><strong>No cooldown or claim/);
});

test('risk and audit access stays outside collapsed help and makes no UI audit claim', () => {
  const controls = source('../src/app/earn/VaultControls.tsx');
  const html = renderToStaticMarkup(evaluate<React.ReactNode>(`${declaration(controls, 'VaultRiskNotice')}\nVaultRiskNotice();`, {
    product: { resourceActions: 'resourceActions' },
    VaultSheet: ({ label, children }: { label: string; children: React.ReactNode }) => React.createElement('section', { 'aria-label': label }, children),
  }));
  assert.match(html, /aria-label="Risk disclosures"/);
  assert.match(html, /aria-label="Protocol risk and audit resources"/);
  assert.match(html, /https:\/\/fxprotocol\.gitbook\.io\/fx-docs\/risk-management\/audit-reports/);
  assert.match(html, /https:\/\/fxprotocol\.gitbook\.io\/fx-docs\/f-x-protocol-mechanisms\/stability-pool/);
  assert.equal((html.match(/rel="noopener noreferrer"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /<details|100% audited|guaranteed/);
  assert.match(pageText, /<VaultRiskNotice \/>/);
});

test('Earn asset picker labels its USD estimates and keeps sub-cent balances visible', () => {
  const helper = declaration(source('../src/components/ProtocolForm.tsx'), 'optionBalanceUsdContent');
  function render(cents: bigint, labelEstimate: boolean) {
    return renderToStaticMarkup(evaluate<React.ReactNode>(`${helper}\noptionBalanceUsdContent({status:'ready',amount:'1'}, 'fxUSD', {}, labelEstimate);`, {
      labelEstimate, usdCentsForTokenBalance: () => cents, formatUsdCents: () => '$1.00',
    }));
  }
  assert.match(declaration(page, 'EarnActionEditor'), /<TokenSelect compact labelUsdEstimates/);
  assert.match(render(100n, true), /Estimated USD value .*\$1\.00/);
  assert.doesNotMatch(render(100n, true), /≈/);
  assert.match(render(0n, true), /&lt;\$0\.01/);
  assert.match(render(100n, false), /≈ \$1\.00/);
});

test('optional help does not introduce signing authority, price-oracle derivation or local-clock readiness', () => {
  const helper = readFileSync(new URL('../src/lib/fxSaveShareValue.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(helper, /planWithdraw|planRedeem|balanceWei|totalSupplyWei|totalAssetsWei|tvlUsd|fetch\(/);
  const summarySource = declaration(page, 'WithdrawalStatus');
  assert.match(summarySource, /!claimUnavailable && claim.status === 'ready'/);
  assert.match(pageText, /aria-label="View yield history"/);
  assert.doesNotMatch(pageText, /label="Value per fxSAVE"/);
  assert.doesNotMatch(declaration(page, 'VaultDetails'), /InfoHelp|MetricLabel/, 'no help buried inside vault details');
  assert.match(pageText, /config=\{activeReadWarnings.includes\('vault configuration'\) \? null : displayConfig\}/, 'failed live terms cannot appear current in choices');
  assert.match(pageText, /estimateConfig=\{readPending.config \|\| activeReadWarnings.includes\('vault configuration'\) \? null : config\}/, 'estimates require live config');
});

test('large vault totals keep compact USD summary and exact underlying amounts in vault details', () => {
  const totalAssetsWei = parseUnits('70893681.65091987654321', 18);
  const market = { apy: 6.3, tvlUsd: 12_500_000, observedAt: Date.now() };
  function renderTotal(config: object | null, fxSaveApy: object | null, fxSaveApyStatus = 'ready') {
    return renderToStaticMarkup(evaluate<React.ReactElement>([
      helpers, declaration(page, 'SavingsSummary'), 'SavingsSummary(props);',
    ].join('\n'), { props: { config, readWarnings: [], fxSaveApy, fxSaveApyStatus } }));
  }
  for (const config of [null, { totalAssetsWei }]) {
    assert.match(renderTotal(config, market), /title="\$12,500,000\.00">\$12\.5M<\/h2>/);
    assert.match(renderTotal(config, null, 'loading'), /Loading total deposits in USD/);
    assert.match(renderTotal(config, { ...market, tvlUsd: undefined }), /aria-label="Total deposits in USD unavailable"/);
    assert.match(renderTotal(config, { ...market, observedAt: 1 }), /aria-label="Total deposits in USD unavailable"/);
    assert.match(renderTotal(config, { ...market, tvlUsd: 0 }), /title="\$0\.00">\$0<\/h2>/);
  }
  const config = { totalAssetsWei, totalSupplyWei: parseUnits('63000000.123456', 18), expenseRatio: 0n, harvesterRatio: 0n, threshold: 0n, instantRedeemFeeRatio: 0n, cooldownPeriodSeconds: 3600n };
  const details = renderToStaticMarkup(evaluate<React.ReactElement>([
    helpers, declaration(page, 'formatVaultRatio'), declaration(page, 'VaultExchangeRate'), declaration(page, 'VaultDetails'), 'VaultDetails({ config });',
  ].join('\n'), {
    config, formatBalanceDecimal,
    Disclosure: ({ children }: { children: React.ReactNode }) => React.createElement('section', null, children),
    MetricRows: ({ rows }: { rows: { label: string; value: React.ReactNode }[] }) => React.createElement('dl', null, rows.map(row => React.createElement('div', { key: row.label }, React.createElement('dt', null, row.label), React.createElement('dd', null, row.value)))),
    VaultRiskNotice: () => null, VaultAddress: () => null, FX_SAVE_TOKEN_ADDRESS: FX_TOKENS.fxSAVE.address,
  }));
  assert.match(details, /Total vault assets/);
  assert.match(details, /title="70893681\.65091987654321 fxSP"/);
  assert.match(details, />70,893,681\.65 <small>fxSP<\/small>/);
  assert.match(details, /title="63000000\.123456 fxSAVE"/);
  assert.match(details, />63,000,000\.12 <small>fxSAVE<\/small>/);
  assert.doesNotMatch(details, />70,893,681\.65091 fxSP</);
});
