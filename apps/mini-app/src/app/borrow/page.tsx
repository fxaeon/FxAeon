'use client';

import { useNavigationInputs } from '@/lib/useNavigationInputs';
import { revealDetailHeading } from '@/lib/revealDetailHeading';

import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/ui';
import { formatUnits } from 'viem';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Check, ChevronRight, Copy, ExternalLink, RefreshCw, X } from 'lucide-react';
import { PositionsPageHeader } from '@/components/PositionsPageHeader';
import TokenIcon, { ChainIcon } from '@/components/TokenIcon';
import { isReviewInputStage } from '@/components/review/actionReviewTypes';
import ConnectWalletButton from '@/components/ConnectWalletButton';
import { PageHeading, ProductSurface, StatusNotice } from '@/components/ProductUI';
import product from '@/components/ProductUI.module.css';
import { BorrowPositionCard, BorrowPositionManager, BorrowPositionsState } from '@/components/BorrowPositionCards';
import { freshDisplayPrices } from '@/lib/displayPrices';
import { normalizeFxProtocolError } from '@/lib/fx/errorNormalization';
import { withReadDeadline } from '@/lib/fx/readFacade';
import { copyText } from '@/lib/clipboard';
import { positionPoolAddress } from '@/lib/fx/policy';
import { BorrowLimitMeter, BorrowRiskSummary } from './BorrowRiskSummary';
import { checkRepaymentQuote, fullWithdrawal, managementLimit, repaymentInput, RepaymentQuoteError } from './borrowManagement';
import { calculateProtocolFee } from '@/lib/fx/protocolFee';
import { readEthLongAccounting } from '@/lib/fx/ethLongAccounting';
import { parseStEthPerWstEth } from '@/lib/fx/wstEthRate';
import { getEthereumClient } from '@/lib/fx/clients';
import { borrowFundingDisplay, formatBorrowFundingEightHour } from '@/lib/fx/borrowFunding';
import { BorrowMarketCosts, BorrowMean, borrowFeesQuery } from './BorrowMarketCosts';
import { oracleObservationQuery } from '@/lib/fx/useOracleObservation';
import { poolCapacityQuery } from '@/lib/fx/usePoolCapacity';
import { BorrowFundingHistory, useBorrowHistoryWindow } from '@/components/BorrowFundingHistory';
import { useBorrowFundingRate } from '@/lib/fx/useBorrowFundingRate';
import { borrowEntryCollateral } from '@/lib/fx/borrowHistoryEntry';
import { calculateVerifiedNativeMax } from '@/lib/fx/nativeMax';
import { useNativeMax } from '@/lib/fx/useNativeMax';
import { routeGasCostCache } from '@/lib/fx/gasCost';
import { fetchGasTierQuotes, selectedGasTierQuote } from '@/lib/fx/gasFeePolicy';
import { readGasTier, SETTINGS_KEY, SETTINGS_UPDATED_EVENT } from '@/lib/settings';
import { borrowLtvCeiling, formatBorrowBasisPoints } from '@/components/review/borrowLimitPresentation';
import { ReviewFactValue } from '@/components/review/ReviewFactValue';
import { InlineAmount } from '@/components/review/AmountUsd';
import { formatReviewFactValue } from '@/components/review/reviewFactFormatting';
import { MetricLabel } from '@/components/InfoHelp';
import { MissingValue } from '@/components/MissingValue';
import { confirmedPositionReadback, type ConfirmedPositionReadback } from '@/components/review/positionReview';
import { ActionReview, type ActionReviewStage } from '@/components/ActionReview';
import { useProtocolPositions } from '@/components/ProtocolPositionProvider';
import { ProtocolPositionNotice } from '@/components/ProtocolPositionCard';
import { ConfirmedPositionCards } from '@/components/ConfirmedPositionCards';
import { AmountField, TokenSelect, useWalletTokenBalances } from '@/components/ProtocolForm';
import { useUsdPrices } from '@/components/PriceProvider';
import {
  planDepositAndMint,
  planRepayAndWithdraw,
  readDebtRatioRange,
  type DebtRatioRange,
  restoreSignatureRequiredDraftFromSearch,
  signatureDraftIdFromSearch,
  type PlannedRoute,
  type SignatureDraftState,
  type TransactionExecutionResult,
} from '@/lib/fx';
import { usePrivyWallet } from '@/lib/wallet';
import {
  ETH_MARKET_TOKENS,
  BTC_MARKET_TOKENS,
  parseZeroAmount,
  positionCollateralDecimals,
  positionDebtDecimals,
  positionIsStale,
  positionKey,
  tokenAddress,
  tokenDecimals,
  type UiMarket,
  type UiPosition,
  type UiToken,
} from '@/app/trade/fxUi';
import shortcutStyles from '@/components/AmountShortcuts.module.css';
import presentation from '@/components/BorrowWorkspace.module.css';
import { ActionWorkspace } from '@/components/ProductLayout';
import { borrowSelectionIsActionable } from './selectionEligibility';
import { positionCollateralSymbol } from '@/lib/positionUnits';
import { positionTokenPresentation } from '@/lib/positionPresentation';
import { priceKeyForSymbol } from '@/lib/prices';
import { resetTransactionAmounts } from '@/lib/transactionState';
import { TransactionSettings } from '@/components/TransactionSettings';
import { BorrowMarketTerms, useBorrowRebalance } from './BorrowMarketTerms';
import { BorrowSensitivity } from '@/components/BorrowSensitivity';
import { borrowCapacity, borrowMaximumPreset, BORROW_LIMIT_GUARD_BPS, collateralUsdWad, loanToValueBps, tokenAmountForUsdWad, withdrawableCollateralUsd } from '@/lib/fx/borrowLimits';
import { decimalInputError, formatSignificantDecimal, formatSignificantDecimalUp, positiveDecimal } from '@/lib/amount';
import { formatReviewTriggerAmount } from '@/components/review/actionReviewModel';
import { amountBlocker } from '@/lib/formBlockers';
import { tokenSymbol } from '@/lib/fx/tokenPresentation';

type BorrowMode = 'mint' | 'manage';
type ManagementAction = 'none' | 'add' | 'borrow' | 'repay' | 'withdraw' | 'combined';

const BORROW_DRAFT_SCOPES = [
  { mode: 'mint', operation: 'depositAndMint', actionKey: 'borrow:new' },
  { mode: 'mint', operation: 'depositAndMint', actionKey: 'borrow:add' },
  { mode: 'manage', operation: 'repayAndWithdraw', actionKey: 'borrow:manage' },
] as const;

function isBorrowMode(value: unknown): value is BorrowMode {
  return value === 'mint' || value === 'manage';
}

function isBorrowMarket(value: unknown): value is UiMarket {
  return value === 'ETH' || value === 'BTC';
}

function isBorrowToken(value: unknown): value is UiToken {
  return typeof value === 'string' && (
    ETH_MARKET_TOKENS.includes(value as UiToken) || BTC_MARKET_TOKENS.includes(value as UiToken)
  );
}

function isBorrowResumePath(value: string): boolean {
  try {
    const url = new URL(value, 'https://fxaeon.local');
    return url.origin === 'https://fxaeon.local' && url.pathname === '/borrow';
  } catch {
    return false;
  }
}

type BorrowDraftRestore = {
  state: SignatureDraftState;
  actionKey: (typeof BORROW_DRAFT_SCOPES)[number]['actionKey'];
};

/** Restore only validated primitive form state from this wallet's History. */
function restoreBorrowDraft(search: string, walletAddress: string): BorrowDraftRestore | undefined {
  for (const scope of BORROW_DRAFT_SCOPES) {
    const restored = restoreSignatureRequiredDraftFromSearch(search, {
      walletAddress: walletAddress as `0x${string}`,
      chainId: 1,
      operation: scope.operation,
      actionKey: scope.actionKey,
    });
    if (!restored || !isBorrowResumePath(restored.draft.resumePath)) continue;
    const state = restored.formState;
    if (
      state.mode !== scope.mode
      || !isBorrowMode(state.mode)
      || (state.market !== undefined && !isBorrowMarket(state.market))
      || (state.token !== undefined && !isBorrowToken(state.token))
      || (state.deposit !== undefined && typeof state.deposit !== 'string')
      || (state.mint !== undefined && typeof state.mint !== 'string')
      || (state.repay !== undefined && typeof state.repay !== 'string')
      || (state.withdraw !== undefined && typeof state.withdraw !== 'string')
      || (state.selectedKey !== undefined && typeof state.selectedKey !== 'string')
    ) continue;
    return { state, actionKey: scope.actionKey };
  }
  return undefined;
}

const FundingChart = memo(BorrowFundingHistory);
const EMPTY_POSITIONS: UiPosition[] = [];
const ETH_COLLATERAL_TOKENS = ETH_MARKET_TOKENS.filter((item) => !['USDC', 'USDT', 'fxUSD'].includes(item));
const BTC_COLLATERAL_TOKENS = BTC_MARKET_TOKENS.filter((item) => item === 'WBTC');
const COLLATERAL_TOKENS = [...ETH_COLLATERAL_TOKENS, ...BTC_COLLATERAL_TOKENS];

function borrowAmount(value: string, token: UiToken): bigint | null {
  const input = value.trim();
  return decimalInputError(input, tokenDecimals(token), { allowZero: true }) ? null : parseZeroAmount(input, token);
}

function collateralTokensForMarket(market: UiMarket): readonly UiToken[] {
  return market === 'ETH' ? ETH_COLLATERAL_TOKENS : BTC_COLLATERAL_TOKENS;
}

// Keep the static editor available while Next resolves a client-side navigation.
function BorrowLocationObserver({ onSearch }: { onSearch: (search: string) => void }) {
  const search = useSearchParams().toString();
  useEffect(() => onSearch(search), [search, onSearch]);
  return null;
}

export default function BorrowPage() {
  const wallet = usePrivyWallet();
  const sharedPositions = useProtocolPositions();
  const trackConfirmedPosition = sharedPositions.trackConfirmedPosition;
  const [mode, setMode] = useState<BorrowMode>('mint');
  const [managementAction, setManagementAction] = useState<ManagementAction>('none');
  const initialCollateral = () => borrowEntryCollateral(typeof window === 'undefined' ? '' : window.location.search) ?? 'ETH';
  const [market, setMarket] = useState<UiMarket>(() => initialCollateral() === 'WBTC' ? 'BTC' : 'ETH');
  const [selectedKey, setSelectedKey] = useState('new');
  const [token, setToken] = useState<UiToken>(initialCollateral);
  const [deposit, setDeposit] = useState('');
  const [mint, setMint] = useState('');
  const [repay, setRepay] = useState('');
  const [withdraw, setWithdraw] = useState('');
  const [reviewRevision, setReviewRevision] = useState(0);
  const [resumeReview, setResumeReview] = useState(0);
  const [reviewStage, setReviewStage] = useState<ActionReviewStage>('input');
  const [confirmedPosition, setConfirmedPosition] = useState<ConfirmedPositionReadback | null>(null);
  const managerTriggerRef = useRef<HTMLElement>(null);
  const overviewHeadingRef = useRef<HTMLHeadingElement>(null);
  const managerSnapshotRef = useRef<UiPosition | null>(null);
  const [entrySearch, setEntrySearch] = useState<string | null>(null);
  const appliedPosition = useRef<string | null>(null);
  const previousWalletContextRef = useRef<string | null>(null);
  const lastConnectedWalletRef = useRef<string | null>(null);
  const lastConnectedChainRef = useRef<number | undefined>(undefined);
  const restoredDraftRef = useRef<string | null>(null);
  // Borrowing is Ethereum-only in the official SDK. Keep the read tied to the
  // selected address while using Ethereum's reviewed client regardless of the
  // wallet's currently displayed chain.
  const balanceSnapshot = useWalletTokenBalances(wallet.address, 1);
  const refreshBalances = balanceSnapshot.refresh;
  const balanceStatus = wallet.address
    ? (balanceSnapshot.status === 'idle' ? 'loading' : balanceSnapshot.status)
    : undefined;
  const balanceStateFor = (key: string) => wallet.address
    ? balanceSnapshot.balances[key] ?? { status: balanceStatus ?? 'loading' as const }
    : undefined;
  const refreshPositions = sharedPositions.refresh;
  const refreshAfterAction = useCallback(async (execution: TransactionExecutionResult, route: PlannedRoute) => {
    const confirmedAt = Date.now();
    await trackConfirmedPosition(execution, route);
    const [read] = await Promise.all([refreshPositions({ afterConfirmation: true }), refreshBalances()]);
    setConfirmedPosition(confirmedPositionReadback(execution, route, read, confirmedAt));
  }, [refreshBalances, refreshPositions, trackConfirmedPosition]);

  const positions = useMemo(() => {
    const currentAddress = sharedPositions.walletAddress?.toLowerCase();
    const walletAddress = wallet.address?.toLowerCase();
    if (!walletAddress || currentAddress !== walletAddress) return EMPTY_POSITIONS;
    return sharedPositions.positions.filter((position) => position.side === 'long');
  }, [sharedPositions.positions, sharedPositions.walletAddress, wallet.address]);
  const selected = positions.find((position) => positionKey(position) === selectedKey);
  const selectedStale = selected ? positionIsStale(selected, sharedPositions.failedGroups) : false;
  const selectedActionable = borrowSelectionIsActionable({
    walletAddress: wallet.address,
    snapshotWalletAddress: sharedPositions.walletAddress,
    selectedKey,
    hasSelectedPosition: Boolean(selected),
    selectedStale,
  });
  const [gasTier, setGasTier] = useState(readGasTier);
  useEffect(() => {
    const update = (event: Event) => {
      if (event.type !== 'storage' || (event as StorageEvent).key === SETTINGS_KEY) setGasTier(readGasTier());
    };
    window.addEventListener(SETTINGS_UPDATED_EVENT, update);
    window.addEventListener('storage', update);
    return () => { window.removeEventListener(SETTINGS_UPDATED_EVENT, update); window.removeEventListener('storage', update); };
  }, []);
  const maxBalance = balanceSnapshot.balances.ETH;
  const maxBalanceWei = maxBalance?.status === 'ready' && maxBalance.amount ? parseZeroAmount(maxBalance.amount, 'ETH') : null;
  const maxDebtWei = parseZeroAmount(mint, 'fxUSD');
  const nativeMaxContext = reviewStage === 'input' && mode === 'mint' && (selectedKey === 'new' || managementAction === 'add' || managementAction === 'combined')
    && token === 'ETH' && wallet.address && maxBalanceWei && maxDebtWei !== null && selectedActionable
    ? JSON.stringify(['borrow', wallet.address.toLowerCase(), wallet.chainId, wallet.isEmbedded, maxBalanceWei.toString(), market, selectedKey,
      selected?.info.rawDebts.toString(), selected?.info.rawColls.toString(), maxDebtWei.toString(), gasTier])
    : null;
  const nativeMax = useNativeMax({
    contextKey: nativeMaxContext,
    calculate: () => calculateVerifiedNativeMax({
      balanceWei: maxBalanceWei!, initialCandidateWei: parseZeroAmount(deposit, 'ETH') ?? undefined,
      buildRoutes: async (amountWei) => {
        const route = await planDepositAndMint({ market, positionId: selectedKey === 'new' ? 0 : selected!.info.positionId,
          userAddress: wallet.address!, depositTokenAddress: tokenAddress('ETH'), depositAmount: amountWei, mintAmount: maxDebtWei! });
        return Array.isArray(route) ? route : [route];
      },
      estimateRoutes: async (routes) => {
        const feeTierQuote = wallet.isEmbedded ? selectedGasTierQuote(await fetchGasTierQuotes(1), gasTier) : undefined;
        return Promise.all(routes.map((route) => routeGasCostCache.getOrRefresh(route, { feeTierQuote })));
      },
    }),
    onAmount: (maximum) => setDeposit(maximum === null ? '' : formatUnits(maximum, 18)),
  });
  const { cancel: cancelNativeMax } = nativeMax;
  const decisionBefore = useMemo(() => selected ? [
    { label: 'Collateral', value: formatPositionCollateral(selected) },
    { label: 'Debt', value: formatPositionDebt(selected) },
  ] : undefined, [selected]);
  // Borrowing limits come from the pool's own debt-ratio range (the one Trade's
  // leverage bounds use), applied to collateral at display prices with a guard.
  const limitMarket = selected?.market ?? market;
  const funding = useBorrowFundingRate(limitMarket);
  const fundingDisplay = funding.rate ? borrowFundingDisplay(funding.rate) : null;
  const poolAddress = positionPoolAddress(limitMarket, 'long');
  const [poolCopy, setPoolCopy] = useState<{ address: string; copied: boolean } | null>(null);
  const poolCopyResult = poolCopy?.address === poolAddress ? poolCopy : null;
  const PoolCopyIcon = poolCopyResult ? (poolCopyResult.copied ? Check : X) : Copy;
  const [limitRevision, setLimitRevision] = useState(0);
  const limitScope = `${limitMarket}:${wallet.chainId ?? 'disconnected'}`;
  const [poolLimit, setPoolLimit] = useState<{ scope: string; range: DebtRatioRange | null; pending: boolean }>({ scope: limitScope, range: null, pending: true });
  // Never carry one pool's verified range into a newly selected market, even
  // during the render before its effect starts the replacement read.
  const debtRange = poolLimit.scope === limitScope ? poolLimit.range : null;
  const limitPending = poolLimit.scope !== limitScope || poolLimit.pending;
  useEffect(() => {
    let active = true;
    setPoolLimit({ scope: limitScope, range: null, pending: true });
    void withReadDeadline(readDebtRatioRange(limitMarket, 'long')).then((range) => {
      if (range.source !== 'live' || range.min < 0n || range.max <= range.min || range.max >= 10n ** 18n) throw new Error('Invalid live borrowing limit');
      if (active) setPoolLimit({ scope: limitScope, range, pending: false });
    }).catch(() => { if (active) setPoolLimit({ scope: limitScope, range: null, pending: false }); });
    return () => { active = false; };
  }, [limitMarket, limitScope, limitRevision]);
  const retryLimit = !debtRange && !limitPending ? <button type="button" className={presentation.retryLimit} aria-label="Retry borrowing limit" title="Retry borrowing limit" onClick={() => setLimitRevision(revision => revision + 1)}><RefreshCw size={16} aria-hidden="true" /></button> : null;
  const limitPrices = freshDisplayPrices(useUsdPrices());
  const limitPrice = (symbol: string): number | undefined => {
    const key = priceKeyForSymbol(symbol);
    return key ? limitPrices[key] : undefined;
  };
  // Exact 18-decimal USD, so collateral worth a fraction of a cent still has a limit.
  const valueUsd = (raw: bigint, decimals: number, symbol: string): bigint | null => collateralUsdWad(raw, decimals, limitPrice(symbol));
  const collateralTokens = selectedKey === 'new' ? COLLATERAL_TOKENS : collateralTokensForMarket(market);
  const withdrawalTokens = collateralTokensForMarket(selected?.market ?? market);
  const activeTokenOptions = mode === 'manage' ? withdrawalTokens : collateralTokens;

  const draftState = useMemo<SignatureDraftState>(() => ({
    mode,
    market,
    selectedKey,
    token,
    deposit,
    mint,
    repay,
    withdraw,
  }), [deposit, market, mint, mode, repay, selectedKey, token, withdraw]);

  useNavigationInputs({ page: 'borrow', identity: `${wallet.address?.toLowerCase() ?? 'disconnected'}:${wallet.chainId ?? ''}`, ready: wallet.ready, stage: reviewStage, value: { ...draftState, managementAction }, restore: (state) => {
    setMode(state.mode as BorrowMode); setMarket(state.market as UiMarket); setToken(state.token as UiToken);
    setSelectedKey(state.selectedKey as string); setManagementAction(state.managementAction as ManagementAction);
    setDeposit(state.deposit as string); setMint(state.mint as string); setRepay(state.repay as string); setWithdraw(state.withdraw as string);
  } });

  const draftActionKey = mode === 'manage'
    ? 'borrow:manage'
    : selectedKey === 'new'
      ? 'borrow:new'
      : 'borrow:add';

  const resetTransactionContext = useCallback((nextToken: UiToken = 'ETH') => {
    cancelNativeMax();
    const defaults = resetTransactionAmounts();
    setToken(nextToken);
    setDeposit(defaults.deposit);
    setMint(defaults.mint);
    setRepay(defaults.repay);
    setWithdraw(defaults.withdraw);
    setReviewStage('input');
    // Remounting the review state machine immediately discards a prepared
    // route, including a route that was just displayed in the review sheet.
    setReviewRevision((revision) => revision + 1);
  }, [cancelNativeMax]);

  const changeMode = useCallback((nextMode: BorrowMode) => {
    setMode(nextMode);
    resetTransactionContext(collateralTokensForMarket(market)[0]);
  }, [market, resetTransactionContext]);

  const changePosition = useCallback((nextKey: string) => {
    const next = positions.find((position) => positionKey(position) === nextKey);
    if (!next) return;
    setManagementAction('add');
    setMode('mint');
    setMarket(next.market);
    setSelectedKey(nextKey);
    resetTransactionContext(collateralTokensForMarket(next.market)[0]);
  }, [positions, resetTransactionContext]);

  const changeToken = useCallback((nextToken: UiToken) => {
    if (selectedKey === 'new') setMarket(nextToken === 'WBTC' ? 'BTC' : 'ETH');
    resetTransactionContext(nextToken);
    if (selectedKey === 'new') setMint(mint);
  }, [mint, resetTransactionContext, selectedKey]);

  useEffect(() => {
    const context = `${wallet.address?.toLowerCase() ?? ''}:${wallet.chainId ?? ''}`;
    const previous = previousWalletContextRef.current;
    const currentAddress = wallet.address?.toLowerCase() ?? null;
    const walletChanged = Boolean(lastConnectedWalletRef.current)
      && lastConnectedWalletRef.current !== currentAddress;
    const chainChanged = wallet.chainId !== undefined
      && lastConnectedChainRef.current !== undefined
      && lastConnectedChainRef.current !== wallet.chainId;
    if (previous !== null && previous !== context && (walletChanged || chainChanged)) {
      // Preserve an in-flight execution and its result for the wallet that
      // submitted it. Keeping the refs lets Edit apply this reset on input.
      if (reviewStage === 'executing' || reviewStage === 'result') return;
      setManagementAction('none');
      setMode('mint');
      setMarket('ETH');
      setSelectedKey('new');
      resetTransactionContext('ETH');
    }
    previousWalletContextRef.current = context;
    if (currentAddress) lastConnectedWalletRef.current = currentAddress;
    if (wallet.chainId !== undefined) lastConnectedChainRef.current = wallet.chainId;
  }, [resetTransactionContext, reviewStage, wallet.address, wallet.chainId]);

  // History links carry only an opaque local-draft id. Restore the validated
  // primitive form after the exact Ethereum wallet is available, then consume
  // the query id so a reload cannot replay the same snapshot. ActionReview
  // still plans and simulates a fresh SDK route before signing.
  useEffect(() => {
    if (reviewStage === 'executing' || reviewStage === 'result') return;
    if (typeof window === 'undefined' || !wallet.address || wallet.chainId !== 1) return;
    const draftId = signatureDraftIdFromSearch(window.location.search);
    if (!draftId) return;
    const attemptKey = `${draftId}:${wallet.address.toLowerCase()}:${wallet.chainId}`;
    if (restoredDraftRef.current === attemptKey) return;
    const restored = restoreBorrowDraft(window.location.search, wallet.address);
    if (!restored) {
      restoredDraftRef.current = attemptKey;
      return;
    }

    const { state, actionKey } = restored;
    const restoredMode = state.mode;
    if (!isBorrowMode(restoredMode)) {
      restoredDraftRef.current = attemptKey;
      return;
    }
    const restoredMarket = isBorrowMarket(state.market) ? state.market : 'ETH';
    const restoredPositionKey = typeof state.selectedKey === 'string' ? state.selectedKey : '';
    if ((actionKey === 'borrow:new' && restoredPositionKey !== 'new')
      || (actionKey === 'borrow:add' && (!restoredPositionKey || restoredPositionKey === 'new'))
      || (actionKey === 'borrow:manage' && (!restoredPositionKey || restoredPositionKey === 'new'))) {
      restoredDraftRef.current = attemptKey;
      return;
    }
    // Existing-position drafts must wait for the provider snapshot so a
    // temporary empty loading state cannot silently turn an add/manage action
    // into a new position.
    if (restoredPositionKey !== 'new') {
      const restoredPosition = positions.find((position) => positionKey(position) === restoredPositionKey);
      if (!restoredPosition) {
        const positionsForWallet = sharedPositions.walletAddress?.toLowerCase() === wallet.address.toLowerCase();
        const readSettled = sharedPositions.status !== 'loading' && sharedPositions.status !== 'idle';
        if (!positionsForWallet || !readSettled) return;
        restoredDraftRef.current = attemptKey;
        return;
      }
      if (restoredPosition.market !== restoredMarket) {
        restoredDraftRef.current = attemptKey;
        return;
      }
    }

    const restoredTokens = collateralTokensForMarket(restoredMarket);
    const restoredToken = typeof state.token === 'string' && restoredTokens.includes(state.token as UiToken)
      ? state.token as UiToken
      : restoredTokens[0];
    restoredDraftRef.current = attemptKey;
    setMode(restoredMode);
    setManagementAction('combined');
    setMarket(restoredMarket);
    setSelectedKey(restoredPositionKey);
    setToken(restoredToken);
    if (typeof state.deposit === 'string') setDeposit(state.deposit);
    if (typeof state.mint === 'string') setMint(state.mint);
    if (typeof state.repay === 'string') setRepay(state.repay);
    if (typeof state.withdraw === 'string') setWithdraw(state.withdraw);
    setReviewStage('input');
    setReviewRevision((revision) => revision + 1);
    setResumeReview((revision) => revision + 1);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('fxDraft');
      url.searchParams.delete('collateral');
      url.searchParams.delete('position');
      url.searchParams.delete('market');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // History is optional in embedded/older webviews; restoration is still
      // complete when the URL cannot be rewritten.
    }
  }, [entrySearch, positions, reviewStage, sharedPositions.status, sharedPositions.walletAddress, wallet.address, wallet.chainId]);

  useEffect(() => {
    if (entrySearch === null || reviewStage === 'executing' || reviewStage === 'result') return;
    const url = new URL(window.location.href);
    const params = url.searchParams;
    if (params.toString() !== entrySearch || params.has('fxDraft')) return;
    if (!params.has('position')) {
      appliedPosition.current = null;
      const asset = params.get('collateral');
      if (params.getAll('collateral').length !== 1 || (asset !== 'ETH' && asset !== 'wstETH' && asset !== 'WBTC')) return;
      setMode('mint');
      setManagementAction('none');
      setMarket(asset === 'WBTC' ? 'BTC' : 'ETH');
      setSelectedKey('new');
      setResumeReview(0);
      resetTransactionContext(asset);
      // Consume this entry so selecting the same search result again starts a fresh form.
      params.delete('collateral');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      return;
    }
    if (!wallet.address || sharedPositions.walletAddress?.toLowerCase() !== wallet.address.toLowerCase()) return;
    const requestedMarket = params.get('market');
    const requestedId = Number(params.get('position'));
    const positionEntry = JSON.stringify([wallet.address.toLowerCase(), entrySearch]);
    if (appliedPosition.current === positionEntry || (requestedMarket !== 'ETH' && requestedMarket !== 'BTC')
      || !Number.isSafeInteger(requestedId) || requestedId <= 0) return;
    const requested = positions.find((position) => (
      position.side === 'long'
      && position.market === requestedMarket
      && position.info.positionId === requestedId
    ));
    if (!requested) return;
    appliedPosition.current = positionEntry;
    setMode('mint');
    setManagementAction('combined');
    setMarket(requested.market);
    setSelectedKey(positionKey(requested));
    resetTransactionContext(collateralTokensForMarket(requested.market)[0]);
  }, [entrySearch, positions, resetTransactionContext, reviewStage, sharedPositions.walletAddress, wallet.address]);

  useEffect(() => {
    setSelectedKey((current) => {
      // Never retarget already-entered amounts when a selected position vanishes.
      if (mode === 'mint') return current || 'new';
      return current && current !== 'new' ? current : positions[0] ? positionKey(positions[0]) : '';
    });
  }, [mode, positions]);

  useEffect(() => {
    if (mode === 'manage' && selected) setMarket(selected.market);
  }, [mode, selected]);

  useEffect(() => {
    if (!activeTokenOptions.includes(token)) setToken(activeTokenOptions[0]);
  }, [activeTokenOptions, token]);

  const existingDebt = selected?.info.rawDebts ?? 0n;
  const repayAll = repay.trim().toLowerCase() === 'all';
  const repayWei = repayAll ? existingDebt : borrowAmount(repay, 'fxUSD');
  const withdrawWei = borrowAmount(withdraw, token);
  const depositWei = borrowAmount(deposit, token);
  const mintWei = borrowAmount(mint, 'fxUSD');
  const closing = mode === 'manage' && existingDebt > 0n && repayWei === existingDebt;
  const rateQuery = useQuery({
    queryKey: ['borrow-wsteth-rate'],
    enabled: closing && token === 'wstETH',
    queryFn: async () => {
      const rate = await readEthLongAccounting({ client: getEthereumClient() });
      return parseStEthPerWstEth(rate.stEthPerWstEth) ?? null;
    },
    staleTime: 30_000,
    refetchInterval: 30_000,
    retry: false,
  });
  const fullAmount = closing && selected
    ? fullWithdrawal(selected.info.rawColls, positionCollateralDecimals(selected), token, rateQuery.isStale ? undefined : rateQuery.data ?? undefined)
    : null;
  const validClose = closing && fullAmount !== null && fullAmount > 0n && withdrawWei === fullAmount;
  const repayBalance = balanceStateFor('fxUSD');
  const availableFxUsd = repayBalance?.status === 'ready' ? repayBalance.amount : undefined;

  const planBuilder = useMemo(() => {
    if (!wallet.address) return null;
    if (!selectedActionable) return null;
    if (mode === 'mint') {
      if (depositWei === null || mintWei === null || (depositWei === 0n && mintWei === 0n) || selectedKey === 'new' && depositWei === 0n) return null;
      return () => planDepositAndMint({
        market,
        positionId: selectedKey === 'new' ? 0 : selected?.info.positionId ?? 0,
        userAddress: wallet.address!,
        depositTokenAddress: tokenAddress(token),
        depositAmount: depositWei,
        mintAmount: mintWei,
      });
    }
    if (!selected || repayWei === null || withdrawWei === null || (!repayWei && !withdrawWei)
      || repayWei > existingDebt || (closing && !validClose)) return null;
    return async () => {
      const route = await planRepayAndWithdraw({
        market: selected.market,
        positionId: selected.info.positionId,
        userAddress: wallet.address!,
        repayAmount: repayWei,
        withdrawAmount: withdrawWei,
        withdrawTokenAddress: tokenAddress(token),
      });
      return repayWei === 0n ? route : checkRepaymentQuote(route, repayWei, closing,
        availableFxUsd == null ? undefined : { status: 'ready', amount: availableFxUsd });
    };
  }, [availableFxUsd, closing, depositWei, existingDebt, market, mintWei, mode, repayWei, selected, selectedActionable, selectedKey, token, validClose, wallet.address, withdrawWei]);

  const borrowCheckFailure = useCallback((cause: unknown) => {
    if (cause instanceof RepaymentQuoteError) return cause.message;
    const reason = normalizeFxProtocolError(
      cause,
      'The transaction could not be prepared. Check the inputs and network, then try again.',
      mode === 'mint' ? 'depositAndMint' : 'repayAndWithdraw',
    );
    return `No transaction was sent. ${reason}`;
  }, [mode]);

  const walletAddress = wallet.address?.toLowerCase();
  const initialRead = Boolean(walletAddress)
    && (sharedPositions.walletAddress?.toLowerCase() !== walletAddress
      || (sharedPositions.status === 'loading' && sharedPositions.lastVerifiedAt === null));
  const longPoolReadUnavailable = sharedPositions.status === 'unavailable'
    || sharedPositions.failedGroups.some((group) => group.side === 'long');
  const positionReadUnavailable = Boolean(walletAddress)
    && longPoolReadUnavailable
    && positions.length === 0;
  const repayRequested = repayAll || (repayWei ?? 0n) > 0n;
  const withdrawalRequested = (withdrawWei ?? 0n) > 0n;
  const manageOperationLabel = repayRequested && withdrawalRequested
    ? 'Repay fxUSD and withdraw collateral'
    : repayRequested
      ? 'Repay fxUSD'
      : withdrawalRequested
        ? 'Withdraw collateral'
        : 'Manage debt';

  const newPosition = mode === 'mint' && selectedKey === 'new';
  const [detail, setDetail] = useState<'market' | 'rates' | 'risk'>('market');
  const showPublicDetails = newPosition && isReviewInputStage(reviewStage);
  const yearly = useBorrowHistoryWindow(limitMarket, '1Y', showPublicDetails);
  const publicQueries = useQueryClient();
  useEffect(() => {
    if (!showPublicDetails || !yearly.foreground) return;
    // Mounted panels already subscribe. Start the selected market's other
    // panel reads independently so changing tabs can reuse their results.
    if (detail === 'risk') void publicQueries.prefetchQuery(borrowFeesQuery(limitMarket));
    if (detail === 'rates') {
      void publicQueries.prefetchQuery(oracleObservationQuery(limitMarket, 'long'));
      void publicQueries.prefetchQuery(poolCapacityQuery(limitMarket, 'long'));
    }
  }, [publicQueries, limitMarket, showPublicDetails, yearly.foreground, detail]);
  const poolMax = debtRange ? formatUnits(debtRange.max, 16) + '%' : null;
  const view = newPosition ? 'new' : 'positions';
  const chooseView = (next: 'new' | 'positions') => {
    setManagementAction('none');
    if (next === 'new') {
      setMode('mint'); setSelectedKey('new'); resetTransactionContext(collateralTokensForMarket(market)[0]);
      requestAnimationFrame(() => overviewHeadingRef.current?.focus({ preventScroll: true }));
    } else {
      const first = selected ?? positions[0];
      setMode('manage'); setSelectedKey(first ? positionKey(first) : '');
      if (first) setMarket(first.market);
      resetTransactionContext(collateralTokensForMarket(first?.market ?? market)[0]);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-borrow-positions-heading]')?.focus({ preventScroll: true }));
    }
  };
  const chooseManagement = (action: ManagementAction) => {
    if (!selected || selectedStale) return;
    setManagementAction(action);
    if (action !== 'combined') changeMode(action === 'add' || action === 'borrow' ? 'mint' : 'manage');
  };
  const showDeposit = newPosition || mode === 'mint' && (managementAction === 'add' || managementAction === 'combined');
  const showMint = newPosition || mode === 'mint' && (managementAction === 'borrow' || managementAction === 'combined');
  const rebalance = useBorrowRebalance(limitMarket, showPublicDetails);
  const showRepay = mode === 'manage' && (managementAction === 'repay' || managementAction === 'combined');
  const showWithdraw = mode === 'manage' && (managementAction === 'withdraw' || managementAction === 'combined');
  const feeQuery = useQuery({ ...borrowFeesQuery(limitMarket), enabled: showRepay || showDeposit });
  const fees = !feeQuery.isStale && feeQuery.data?.market === limitMarket && feeQuery.data.readAt <= Date.now()
    ? feeQuery.data : null;
  const existingCollateralUsd = selected
    ? valueUsd(selected.info.rawColls, positionCollateralDecimals(selected), positionCollateralSymbol(selected)) : 0n;
  // On zap-in the fee base is the converted collateral. Pro-rate the input
  // for this display estimate and leave the actual conversion to the SDK.
  const netDeposit = depositWei && fees ? depositWei - calculateProtocolFee(depositWei, fees.supply) : depositWei;
  const depositUsd = netDeposit === null ? null : netDeposit === 0n ? 0n : valueUsd(netDeposit, tokenDecimals(token), token);
  const collateralAfterUsd = mode === 'mint' && existingCollateralUsd !== null && depositUsd !== null ? existingCollateralUsd + depositUsd : null;
  const capacity = debtRange && collateralAfterUsd !== null && collateralAfterUsd > 0n ? borrowCapacity({ collateralUsd: collateralAfterUsd, existingDebt, range: debtRange }) : null;
  const limitBps = debtRange ? debtRange.max * (10_000n - BORROW_LIMIT_GUARD_BPS) / 10n ** 18n : 0n;
  const debtAfter = existingDebt + (mintWei ?? 0n);
  const ltvBps = capacity && collateralAfterUsd !== null ? loanToValueBps(debtAfter, collateralAfterUsd) : null;
  // The position's loan-to-value now, against the live limit, stated as the
  // meter states them, so the review can show before → after. Verified figures
  // only: a current position, a fresh price and the pool's live range.
  const currentLtv = selected && !selectedStale && debtRange && existingCollateralUsd !== null && existingCollateralUsd > 0n && limitBps > 0n
    ? `${borrowLtvCeiling(existingDebt, existingCollateralUsd)} of ${formatBorrowBasisPoints(limitBps)} limit`
    : null;
  const reviewBefore = useMemo(() => decisionBefore && currentLtv
    ? [...decisionBefore, { label: 'Loan-to-value', value: currentLtv }]
    : decisionBefore, [currentLtv, decisionBefore]);
  // A ceiling rounds down (what may still be borrowed) and a floor rounds up
  // (what must be borrowed), so a figure shown is always safe to type.
  const fxUsdLimit = (value: bigint) => formatSignificantDecimal(formatUnits(value, 18), 4);
  const fxUsdMinimum = (value: bigint) => formatSignificantDecimalUp(formatUnits(value, 18), 4);
  const symbol = tokenSymbol(token);
  const collateralBalance = balanceStateFor(token);
  const estimatedPayment = repayWei && fees ? repaymentInput(repayWei, closing, fees.repay) : null;
  const paymentDisplay = estimatedPayment === null ? null : positionTokenPresentation(estimatedPayment, 18, true);
  const optionalCollateral = !newPosition && showMint;
  const reviewLabel = mode === 'mint' ? 'Review borrowing' : repayRequested && !withdrawalRequested ? 'Review repayment' : 'Review position changes';
  const mintBlocker = (): string | null => {
    if (showDeposit) {
      const depositIssue = amountBlocker(deposit, tokenDecimals(token), symbol, collateralBalance, { emptyLabel: reviewLabel, optional: optionalCollateral });
      if (depositIssue === 'Enter an amount') { if (newPosition) return 'Enter collateral'; }
      else if (depositIssue) return depositIssue;
    }
    if (showMint && mintWei === null) return 'Enter a valid amount';
    if (newPosition && !mintWei) return 'Enter an amount to borrow';
    if (!mintWei && !depositWei) return 'Enter an amount';
    if (capacity && mintWei) {
      if (mintWei > capacity.maxAdditional) return capacity.maxAdditional > 0n ? `Borrow at most ${fxUsdLimit(capacity.maxAdditional)} fxUSD` : 'Add collateral to borrow';
      if (newPosition && mintWei < capacity.minAdditional) return `Borrow at least ${fxUsdMinimum(capacity.minAdditional)} fxUSD`;
    }
    if (selected && (!depositWei || fees)) {
      const limit = managementLimit(debtAfter, collateralAfterUsd, debtRange);
      if (limit === 'low') return 'Add less collateral or borrow more';
      if (limit === 'high') return 'Add more collateral to reach the pool limit';
    }
    return null;
  };
  // The SDK sizes ETH, WETH and stETH withdrawals in stETH units.
  const withdrawalPrice = limitPrice(token === 'ETH' || token === 'WETH' ? 'stETH' : token);
  const remainingDebt = repayWei === null || repayWei > existingDebt ? null : existingDebt - repayWei;
  const withdrawLimitWei = selected && existingCollateralUsd !== null && debtRange && remainingDebt !== null && !closing
    ? tokenAmountForUsdWad(withdrawableCollateralUsd(existingCollateralUsd, remainingDebt, debtRange), tokenDecimals(token), withdrawalPrice)
    : null;
  const manageBlocker = (): string | null => {
    if (!selected) return null;
    if (repayWei === null || withdrawWei === null) return 'Enter a valid amount';
    if (remainingDebt === null) return 'Repay at most your debt';
    if (showRepay) {
      const payment = estimatedPayment ?? repayWei;
      const repayment = payment > 0n ? formatUnits(payment, 18) : repay;
      const issue = amountBlocker(repayment, 18, 'fxUSD', repayBalance, { emptyLabel: reviewLabel, optional: showWithdraw });
      if (issue === 'Enter an amount') return 'Enter an amount to repay';
      if (issue) return issue;
    }
    if (!repayWei && !withdrawWei) return showWithdraw && !showRepay ? 'Enter an amount to withdraw' : 'Enter an amount';
    if (closing) {
      if (fullAmount === null) return 'Check the wstETH rate to close';
      return validClose ? null : 'Withdraw all collateral to close';
    }
    if (withdrawWei && withdrawLimitWei !== null && withdrawWei > withdrawLimitWei) {
      if (withdrawLimitWei === 0n) return 'Repay debt to withdraw';
      return `Withdraw at most ${formatSignificantDecimal(formatUnits(withdrawLimitWei, tokenDecimals(token)), 4)} ${symbol}`;
    }
    const withdrawnUsd = withdrawWei === 0n ? 0n : collateralUsdWad(withdrawWei, tokenDecimals(token), withdrawalPrice);
    if (existingCollateralUsd !== null && withdrawnUsd !== null) {
      const limit = managementLimit(remainingDebt, existingCollateralUsd - withdrawnUsd, debtRange);
      if (limit === 'low') return 'Repay less or withdraw more collateral';
      if (limit === 'high') return 'Repay more to reach the pool limit';
    }
    return null;
  };
  // A BTC position has one collateral asset: the field then names it rather than offering a one-row picker.
  const picker = activeTokenOptions.length > 1 ? <TokenSelect compact label={mode === 'manage' ? 'Receive collateral as' : 'Collateral asset'} value={token}
    options={activeTokenOptions} onChange={changeToken} balances={wallet.address ? balanceSnapshot.balances : undefined}
    balanceStatus={wallet.address ? balanceStatus : 'disconnected'} /> : undefined;
  const showPositionEstimate = mode === 'mint' && mintWei !== null && depositWei !== null && !selectedStale && (newPosition || Boolean(selected)) && (mintWei > 0n || depositWei > 0n);
  const showManageEstimate = mode === 'manage' && selected && !selectedStale
    && remainingDebt !== null && withdrawWei !== null && (repayRequested || withdrawalRequested);
  const previousLtv = newPosition ? 'No position' : existingCollateralUsd !== null && existingCollateralUsd > 0n
    ? borrowLtvCeiling(existingDebt, existingCollateralUsd) : null;
  const actionTitle = managementAction === 'combined'
    ? mode === 'mint' ? 'Add collateral and borrow' : 'Repay and withdraw'
    : managementAction === 'add' ? 'Add collateral'
      : managementAction === 'borrow' ? 'Borrow more'
        : managementAction === 'repay' ? 'Repay debt' : 'Withdraw collateral';
  // Presets use the same collateral valuation and guarded bounds as the editor.
  // Work in raw fxUSD units, including for sub-cent collateral and the pool minimum.
  const usableCollateral = !amountBlocker(deposit, tokenDecimals(token), symbol, collateralBalance);
  const maximumPreset = capacity ? borrowMaximumPreset(capacity.maxAdditional, capacity.minAdditional) : 0n;
  const targetAmounts = [50, 60, 75, 'Max'].map(percent => {
    if (!usableCollateral || !capacity || !collateralAfterUsd) return null;
    const amount = typeof percent === 'number' ? collateralAfterUsd * BigInt(percent) / 100n
      : maximumPreset;
    return amount > 0n && amount >= capacity.minAdditional && amount <= capacity.maxAdditional ? amount : null;
  });
  // An omitted debt leg is zero for planning. A draft LTV needs an explicit amount.
  const hasDraftCollateral = Boolean(positiveDecimal(deposit, tokenDecimals(token)));
  const draftDebt = mint && !decimalInputError(mint, 18, { allowZero: true }) ? mintWei : null;
  const completeDraft = hasDraftCollateral && draftDebt !== null;
  const borrowingOutcome = showPositionEstimate && (!newPosition || completeDraft) && <section className={presentation.outcome} aria-label="Borrowing outcome">
    <dl className={presentation.outcomeRows} aria-label="Current amounts and estimated amounts after this action">
      <div><dt>Total debt</dt><dd><span><ReviewFactValue fact={{ label: 'Current debt', value: `${positionTokenPresentation(existingDebt, 18).text} fxUSD` }} /></span><span aria-hidden="true"> → </span><strong><InlineAmount beside amount={formatUnits(debtAfter, 18)} symbol="fxUSD" token={<ReviewFactValue fact={{ label: 'After debt', value: `${positionTokenPresentation(debtAfter, 18).text} fxUSD` }} />} /></strong></dd></div>
    </dl>
    {ltvBps !== null && collateralAfterUsd !== null && limitBps > 0n && debtRange && <BorrowLimitMeter debt={debtAfter} collateralUsd={collateralAfterUsd} limitBps={limitBps} poolMaxRatio={debtRange.max} before={previousLtv} />}
  </section>;
  const targetShortcuts = <div className={shortcutStyles.shortcuts} role="group" aria-label="Target loan-to-value">
    {['50%', '60%', '75%', 'Max'].map((label, index) => {
      const amount = targetAmounts[index];
      return <button type="button" key={label} disabled={amount === null}
        aria-label={index === 3 ? 'Use borrowing maximum' : 'Target LTV ' + label}
        aria-pressed={amount !== null && mintWei === amount} onClick={() => { if (amount !== null) setMint(formatUnits(amount, 18)); }}><span>{label}</span></button>;
    })}
  </div>;
  const actionEditor = <div className={presentation.editor} data-new-position={newPosition || undefined}>
    {!newPosition && <h2 className="sr-only">{actionTitle}</h2>}
    {showDeposit && <AmountField compact referenceStyle={newPosition} label={newPosition ? 'Collateral' : 'Collateral to add'} labelContent={newPosition ? 'Supply Collateral' : undefined} symbol={token} value={deposit}
      onChange={(value) => { cancelNativeMax(); setDeposit(value); }} allowZero maxDecimals={tokenDecimals(token)}
      balanceState={collateralBalance ?? { status: 'disconnected' }} tokenSelector={picker} showPercentages={newPosition}
      emptyBalanceAction={(!optionalCollateral || hasDraftCollateral) && <Link href="/qr">Receive {symbol}</Link>}
      maxAmount={token === 'ETH' ? null : undefined} onMax={token === 'ETH' ? nativeMax.resolveMax : undefined}
      maxPending={token === 'ETH' && nativeMax.pending} constraintError={token === 'ETH' ? nativeMax.error : undefined} />}
    {showMint && <AmountField compact referenceStyle={newPosition} label={newPosition ? 'fxUSD to borrow' : 'Additional fxUSD to borrow'} labelContent={newPosition ? 'Borrow fxUSD' : undefined} symbol="fxUSD" value={mint}
      onChange={setMint} allowZero maxDecimals={18} showPercentages={false} showMax={!newPosition && Boolean(capacity && capacity.maxAdditional > 0n)}
      shortcutContent={newPosition ? targetShortcuts : undefined}
      balanceContent={newPosition ? <span>Max: {capacity ? fxUsdLimit(capacity.maxAdditional) + ' fxUSD' : <MissingValue announce={false} width="lg" status={limitPending ? 'loading' : 'unavailable'} label="Borrow capacity" />}</span> : undefined}
      maxLabel="Use borrowing maximum"
      maxAmount={maximumPreset > 0n ? formatUnits(maximumPreset, 18) : null}
      hint={!newPosition && capacity ? (capacity.maxAdditional > 0n ? `Up to ${fxUsdLimit(capacity.maxAdditional)} fxUSD with this collateral` : 'This collateral cannot borrow more') : undefined} />}
    {showRepay && <AmountField compact label="Repay amount" symbol="fxUSD" value={repay} onChange={setRepay} allowAll allowZero maxDecimals={18}
      emptyBalanceAction={(!showWithdraw || repayRequested) && <Link href="/qr">Receive fxUSD</Link>}
      balanceState={repayBalance} showPercentages={false} hint={selected ? `Debt: ${formatReviewFactValue({ label: 'Debt', value: formatPositionDebt(selected) }).display}` : undefined} />}
    {closing && !validClose && fullAmount !== null && fullAmount > 0n && <button type="button" className={presentation.combined}
      onClick={() => {
        setManagementAction('combined');
        setWithdraw(formatUnits(fullAmount, tokenDecimals(token)));
      }}>Withdraw all {symbol} and close position</button>}
    {closing && token === 'wstETH' && fullAmount === null && !rateQuery.isFetching &&
      <button type="button" className={presentation.combined} onClick={() => void rateQuery.refetch()}>Retry wstETH rate</button>}
    {showWithdraw && <AmountField compact label="Collateral to withdraw" symbol={token} value={withdraw} onChange={setWithdraw}
      allowZero maxDecimals={tokenDecimals(token)} showMax={false} showPercentages={false} tokenSelector={picker}
      hint={closing && fullAmount !== null ? `Full withdrawal: ${positionTokenPresentation(fullAmount, tokenDecimals(token), true).text} ${symbol}`
        : withdrawLimitWei === null ? undefined
        : withdrawLimitWei > 0n ? `Up to ${formatSignificantDecimal(formatUnits(withdrawLimitWei, tokenDecimals(token)), 4)} ${symbol} at current prices`
        : 'Repay debt to withdraw collateral'} />}
    {newPosition ? <BorrowRiskSummary hasCollateral={hasDraftCollateral} collateralUsd={collateralAfterUsd} debt={draftDebt}
      poolMaxRatio={debtRange?.max ?? null} limitPending={limitPending} limitBps={limitBps} retryLimit={retryLimit} /> : borrowingOutcome}
    {showManageEstimate && <section className={presentation.outcome} aria-label="Position changes">
      <dl className={presentation.outcomeRows} aria-label="Current amounts and estimated amounts after this action">
        {(!closing || validClose) && <div><dt>Total debt</dt><dd><span><ReviewFactValue fact={{ label: 'Current debt', value: `${positionTokenPresentation(existingDebt, 18).text} fxUSD` }} /></span><span aria-hidden="true"> → </span><strong><InlineAmount beside amount={formatUnits(remainingDebt!, 18)} symbol="fxUSD" token={<ReviewFactValue fact={{ label: 'After debt', value: `${positionTokenPresentation(remainingDebt!, 18).text} fxUSD` }} />} /></strong></dd></div>}
        {paymentDisplay && <div><dt>Estimated wallet payment</dt><dd title={`${paymentDisplay.exact} fxUSD`}>{paymentDisplay.text} fxUSD</dd></div>}
        {closing && <div><dt>Full repayment</dt><dd>Includes a 0.000000001 fxUSD buffer before fees</dd></div>}
        {withdrawalRequested && <div><dt>Receive asset</dt><dd>{symbol}</dd></div>}
      </dl>
    </section>}
    {withdrawalRequested && !closing && <p className={presentation.helper}>Withdrawing collateral can increase liquidation risk.</p>}
    {!newPosition && managementAction !== 'combined' && <button type="button" className={presentation.combined} onClick={() => setManagementAction('combined')}>
      {mode === 'mint' ? 'Add collateral and borrow together' : 'Repay and withdraw together'}
    </button>}
  </div>;
  const inputStage = isReviewInputStage(reviewStage);
  const showAction = newPosition || Boolean(selected && managementAction !== 'none') || !inputStage;
  const reviewBlocker = !wallet.address || !showAction ? null : mode === 'mint' ? mintBlocker() : manageBlocker();
  if (inputStage && selected) managerSnapshotRef.current = selected;
  const managerPosition = inputStage ? selected : managerSnapshotRef.current ?? selected;
  const managerOpen = view === 'positions' && Boolean(managerPosition) && (managementAction !== 'none' || !inputStage);
  const closeManager = () => {
    if (reviewStage === 'executing') return;
    setManagementAction('none');
    resetTransactionContext(token);
  };
  const review = showAction && <div data-flow-stage={reviewStage} className={presentation.action}>
    <ActionReview key={reviewRevision} surface="content" planBuilder={newPosition || !initialRead && !positionReadUnavailable ? planBuilder : null}
      blocker={reviewBlocker} label={reviewLabel} retryCheckInEditor={borrowCheckFailure}
      triggerLabel={newPosition && capacity && mintWei && positiveDecimal(mint, 18) ? `Borrow ${formatReviewTriggerAmount(mintWei)} fxUSD` : undefined}
      operationLabel={mode === 'mint' ? selected ? 'Update collateral position' : 'Open collateral position' : manageOperationLabel}
      draftActionKey={draftActionKey} draftResumePath="/borrow" draftState={draftState} resumeReview={resumeReview}
      decisionBefore={reviewBefore} editor={actionEditor} onStageChange={setReviewStage} onComplete={refreshAfterAction}
      confirmedPosition={confirmedPosition} onReturnToPosition={({ key }) => {
        // Return within Borrow, preserving the position identity, not the old quote.
        const latest = positions.find(position => positionKey(position) === key);
        if (latest) { changePosition(key); return; }
        setMode('manage'); setSelectedKey(key); setManagementAction('none'); resetTransactionContext(token);
        void refreshPositions();
      }} />
  </div>;

  return <AppShell>
    <Suspense fallback={null}><BorrowLocationObserver onSearch={setEntrySearch} /></Suspense>
    <ActionWorkspace className={presentation.workspace} data-view={view}>
      {view === 'new' && <PageHeading title="Borrow" />}
      <ConfirmedPositionCards />
      {view === 'positions' ? <>
        <PositionsPageHeader product="Borrow" onReturn={() => chooseView('new')} showCreate={positions.length > 0} />
        <section className={presentation.positionsContent} data-testid="borrow-workspace-card" aria-label="Your borrowing positions">
          {wallet.address && !initialRead && !positionReadUnavailable && positions.length > 0 && <>
            <div className={presentation.positionsToolbar}><h2>Open positions <span>{positions.length}</span></h2>
              <button type="button" aria-label="Refresh borrowing positions" disabled={sharedPositions.refreshing} onClick={() => void refreshPositions()}><RefreshCw size={17} aria-hidden="true" /></button>
            </div>
            <ProtocolPositionNotice status={sharedPositions.status} failedGroups={sharedPositions.failedGroups} hasPositions refreshing={sharedPositions.refreshing} onRefresh={() => void refreshPositions()} compact />
          </>}
          {!wallet.address ? <BorrowPositionsState kind="disconnected"><ConnectWalletButton className="button button-primary">Connect wallet</ConnectWalletButton></BorrowPositionsState>
            : initialRead ? <div className={presentation.positionGrid}><BorrowPositionsState kind="loading" /></div>
              : positionReadUnavailable ? <div className={presentation.positionGrid}><BorrowPositionsState kind="unavailable" refreshing={sharedPositions.refreshing} onRetry={() => void refreshPositions()} /></div>
                : positions.length === 0 ? <BorrowPositionsState kind="empty"><button type="button" className="button button-primary" onClick={() => chooseView('new')}>Start borrowing</button></BorrowPositionsState>
                  : <div className={presentation.positionGrid}>
                    {positions.map(position => <BorrowPositionCard key={positionKey(position)} position={position} stale={positionIsStale(position, sharedPositions.failedGroups)} onOpen={trigger => { managerTriggerRef.current = trigger; changePosition(positionKey(position)); }} />)}
                  </div>}
          {!selected && selectedKey && positions.length > 0 && !initialRead && !positionReadUnavailable && <StatusNotice title="Choose another position">The selected position is no longer available.</StatusNotice>}
        </section>
        {managerOpen && managerPosition && <BorrowPositionManager position={managerPosition} stale={selectedStale} inputStage={inputStage} locked={reviewStage === 'executing'} triggerRef={managerTriggerRef} onClose={closeManager}
          limitAction={inputStage && (showMint || showWithdraw) ? <span className={presentation.limitAction}>{retryLimit}</span> : null}>
          {inputStage && <div className={presentation.management} role="group" aria-label="Manage collateral position">
            {([{ value: 'add', label: 'Add collateral', short: 'Add' }, { value: 'borrow', label: 'Borrow more', short: 'Borrow' }, { value: 'repay', label: 'Repay debt', short: 'Repay' }, { value: 'withdraw', label: 'Withdraw collateral', short: 'Withdraw' }] as const).map(action =>
              <button key={action.value} type="button" aria-label={action.label} aria-pressed={managementAction === action.value} disabled={selectedStale || initialRead} onClick={() => chooseManagement(action.value)}>{action.short}</button>)}
          </div>}
          {inputStage && selectedStale && <StatusNotice title="Refresh this position to continue" action={<button type="button" disabled={sharedPositions.refreshing} onClick={() => void refreshPositions()}>Refresh</button>}>The latest collateral and debt could not be verified.</StatusNotice>}
          {review}
        </BorrowPositionManager>}
      </> : <>
      <div className={presentation.layout} data-review={!inputStage}>
      {inputStage && <header className={presentation.vaultIdentity}>
        <div className={presentation.identityRow}>
          <h2 className={presentation.marketTitle} data-long-symbol={symbol.length > 4 || undefined} ref={overviewHeadingRef} tabIndex={-1} aria-label={`Borrow fxUSD / ${symbol}`}>
            <span className={presentation.marketMarks} aria-hidden="true"><TokenIcon symbol="fxUSD" size={32} /><TokenIcon symbol={symbol} size={32} /></span>
            <span>fxUSD <span className={presentation.pairSeparator}>/</span> {symbol}</span>
          </h2>
          <button type="button" className={presentation.positionsAction} onClick={() => chooseView('positions')}>
            Your positions <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
        <div className={presentation.marketContext}>
          <div className={presentation.addressRow}>
            <button type="button" aria-label={`Copy ${limitMarket} borrowing pool contract address`} title={`Copy ${limitMarket} borrowing pool contract address`}
              onClick={async () => setPoolCopy({ address: poolAddress, copied: await copyText(poolAddress) })}>{poolAddress.slice(0, 6)}…{poolAddress.slice(-4)} <PoolCopyIcon size={13} aria-hidden="true" /></button>
            <a href={`https://etherscan.io/address/${poolAddress}`} target="_blank" rel="noopener noreferrer"
              aria-label={`View ${limitMarket} borrowing pool contract on Etherscan (opens in a new tab)`} title={poolAddress}><ExternalLink size={13} aria-hidden="true" /></a>
            <span className="sr-only" role="status">{poolCopyResult && (poolCopyResult.copied ? 'Copied' : 'Copy failed')}</span>
            <span className={presentation.network}><ChainIcon chainId={1} size={14} />Ethereum</span>
          </div>
          <TransactionSettings scope="Borrow" />
        </div>
      </header>}
      {inputStage && <section className={presentation.overview} aria-label="fxUSD borrowing overview">
        <dl className={presentation.metrics}>
          <div><dt><MetricLabel minimalHelp label="Funding Rate" definition="borrowRate" help={fundingDisplay?.title ?? (funding.status === 'unavailable' ? <>The current collateral charge per 8 hours is unavailable. <a href="https://fx.aladdin.club/v2/fxmint" target="_blank" rel="noopener noreferrer">View funding on f(x)</a>.</> : undefined)} /></dt>
            <dd>{funding.rate ? formatBorrowFundingEightHour(funding.rate.netRatio ?? funding.rate.ratio) : <MissingValue announce={false} width="sm" status={funding.status === 'loading' ? 'loading' : 'unavailable'} label={funding.status === 'loading' ? 'Loading funding rate' : 'Funding rate unavailable'} />}</dd>
            <small>{fundingDisplay ? <><span className={fundingDisplay.status === 'Off' ? presentation.fundingStatusOff : presentation.fundingStatusOn}>{funding.rate?.netRatio === undefined ? 'Gross funding' : 'Net funding'} {fundingDisplay.status.toUpperCase()}</span> · 8h</> : <MissingValue width="xl" status={funding.status === 'loading' ? 'loading' : 'unavailable'} label="Funding status" announce={false} />}</small></div>
          <div><dt><MetricLabel minimalHelp label="Avg Funding Cost (1Y)" help="Time-weighted gross funding APR over 365 days. This annualized cost applies to the whole collateral before any short-pool offset." /></dt>
            <dd><BorrowMean overview days={365} data={yearly.data} loading={yearly.loading} /></dd></div>
        </dl>
      </section>}
      <ProductSurface className={presentation.card} data-testid="borrow-workspace-card">
      {review}
      </ProductSurface>
      {inputStage && <div className={presentation.details}>
        <div className={`${product.detailNav} ${presentation.detailNav}`} role="group" aria-label="Borrow details">
          {(['market', 'rates', 'risk'] as const).map(tab => <button key={tab} type="button" aria-pressed={detail === tab}
            aria-controls="borrow-detail-panel" onClick={event => {
              setDetail(tab);
              revealDetailHeading(event.currentTarget);
            }}>{tab === 'market' ? 'Market' : tab === 'rates' ? 'Rates' : 'Risk'}</button>)}
        </div>
        <div id="borrow-detail-panel" className={presentation.detailPanel}>
          {detail !== 'risk' && <div>
            <FundingChart market={limitMarket} overview={detail === 'market'} />
            <BorrowMarketCosts market={limitMarket} data={yearly.data} loading={yearly.loading} funding={funding.rate} fundingLoading={funding.status === 'loading'} />
          </div>}
          {detail !== 'rates' && <BorrowMarketTerms market={limitMarket} collateral={collateralTokensForMarket(limitMarket)} poolMax={poolMax}
            formMax={limitBps > 0n ? formatBorrowBasisPoints(limitBps) : null} limitPending={limitPending} rebalance={rebalance.ratio} rebalancePending={rebalance.loading} />}
          {detail === 'risk' && borrowingOutcome}
          {detail === 'risk' && completeDraft && <BorrowSensitivity debt={debtAfter} collateralUsd={collateralAfterUsd} limitBps={limitBps} />}
        </div>
      </div>}
      </div>
      </>}
    </ActionWorkspace>
  </AppShell>;
}


function formatPositionCollateral(position: UiPosition): string { return `${positionTokenPresentation(position.info.rawColls, positionCollateralDecimals(position)).text} ${positionCollateralSymbol(position)}`; }
function formatPositionDebt(position: UiPosition): string { return `${positionTokenPresentation(position.info.rawDebts, positionDebtDecimals(position)).text} ${position.info.rawDebtsToken}`; }
