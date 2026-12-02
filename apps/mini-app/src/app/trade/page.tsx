'use client';

import { useNavigationInputs } from '@/lib/useNavigationInputs';

import { isReviewInputStage } from '@/components/review/actionReviewTypes';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronRight, Layers2 } from 'lucide-react';
import { AppShell, Card } from '@/components/ui';
import { TransactionSettings } from '@/components/TransactionSettings';
import { TradeSections } from '@/components/ProductSections';
import { ActionWorkspace } from '@/components/ProductLayout';
import { ActionReview, type ActionReviewStage } from '@/components/ActionReview';
import { TradeMarketChart } from '@/components/MarketChart';
import {
  ProtocolPositionCard,
  ProtocolPositionList,
  ProtocolPositionNotice,
} from '@/components/ProtocolPositionCard';
import { confirmedPositionReadback, type ConfirmedPositionReadback } from '@/components/review/positionReview';
import { useProtocolPositions } from '@/components/ProtocolPositionProvider';
import { ConfirmedPositionCards } from '@/components/ConfirmedPositionCards';
import { deriveConfirmedPositionHint } from '@/lib/confirmedPositions';
import { confirmedPositionHintKey } from '@/lib/confirmedPositionStorage';
import { carryNewPosition } from '@/lib/positionBorn';
import { AmountField, Segmented, TokenSelect, tokenBalanceFor, useWalletTokenBalances, type TokenBalanceView } from '@/components/ProtocolForm';
import { MAX_FX_SLIPPAGE_PERCENT, clampLeverage, getEthereumClient, leverageBoundsFor, planIncreasePosition, prepareLeverageReview, readLeverageBounds, readSignatureRequiredDraft, restoreSignatureRequiredDraft, signatureDraftIdFromSearch, type LeverageBounds, type PlannedRoute, type TransactionExecutionResult } from '@/lib/fx';
import { calculateVerifiedNativeMax } from '@/lib/fx/nativeMax';
import { useNativeMax } from '@/lib/fx/useNativeMax';
import { routeGasCostCache } from '@/lib/fx/gasCost';
import { fetchGasTierQuotes, selectedGasTierQuote } from '@/lib/fx/gasFeePolicy';
import { readGasTier } from '@/lib/settings';
import { LatestOnlyWarmupQueue, RoutePrefetchStore, type RoutePrefetchDescriptor } from '@/lib/fx/routePrefetch';
import { readPublicTradeOutcome, type PublicTradeOutcome } from '@/lib/fx/publicTradeOutcome';
import { TradeOutcomePreview } from '@/components/TradeOutcomePreview';
import { currentTradeOutcome, settledTradeOutcome, tradeOutcomeKey, type TradeOutcomeState } from '@/lib/tradeOutcome';
import { usePrivyWallet } from '@/lib/wallet';
import { TradeLeverageControl } from '@/components/TradeLeverageControl';
import styles from '@/components/trade-surfaces.module.css';
import workspace from './TradeWorkspace.module.css';
import { groupDigits, positiveDecimal } from '@/lib/amount';
import { amountBlocker } from '@/lib/formBlockers';
import { tokenSymbol } from '@/lib/fx/tokenPresentation';
import { formatUnits } from 'viem';
import { DEFAULT_SLIPPAGE_PERCENT, readSlippagePercent, SETTINGS_KEY, SETTINGS_UPDATED_EVENT } from '@/lib/settings';
import { readTradeDeepLinkContext, resetTransactionAmounts, type TradeDeepLinkContext } from '@/lib/transactionState';
import {
  parseAmount,
  positionInputTokenOptions,
  positionKey,
  tokenAddress,
  tokenDecimals,
  type UiMarket,
  type UiSide,
  type UiToken,
} from '@/app/trade/fxUi';

function createPrefetchSessionId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  if (cryptoApi?.getRandomValues) {
    const words = cryptoApi.getRandomValues(new Uint32Array(2));
    return `trade-${words[0].toString(16)}-${words[1].toString(16)}`;
  }
  throw new Error('Secure randomness is unavailable for the trade prefetch session');
}

function positionHref(market: UiMarket, side: UiSide, positionId: string | number, action?: 'close'): string {
  const key = encodeURIComponent(`${market}:${side}:${positionId}`);
  return `/positions?position=${key}${action ? `&action=${action}` : ''}`;
}

// Subscribe only the URL observer so the static export can render the ticket.
function TradeLinkObserver({ apply, locked }: { apply: (context: TradeDeepLinkContext) => void; locked: boolean }) {
  const params = useSearchParams();
  const market = params.get('market');
  const side = params.get('side');
  const asset = params.get('asset');
  const draft = params.has('fxDraft');
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (locked) return;
    const query = new URLSearchParams();
    if (market !== null) query.set('market', market);
    if (side !== null) query.set('side', side);
    if (asset !== null) query.set('asset', asset);
    const key = query.toString();
    if (draft || !key) { handled.current = null; return; }
    if (key === handled.current) return;
    handled.current = key;
    const context = readTradeDeepLinkContext(key);
    if (context) apply(context);
  }, [market, side, asset, draft, locked, apply]);
  return null;
}

// A manual market/side/asset choice supersedes an explicit URL. Removing
// just its context also lets a subsequent link to the original market work.
function clearTradeLink() {
  const url = new URL(window.location.href);
  if (!['market', 'side', 'asset'].some(key => url.searchParams.has(key))) return;
  for (const key of ['market', 'side', 'asset']) url.searchParams.delete(key);
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}

export default function TradePage() {
  const router = useRouter();
  const wallet = usePrivyWallet();
  // Trade inputs are settled against the Ethereum FX token registry. Read
  // those funds before wallet network switching so review stays informative.
  const walletBalances = useWalletTokenBalances(wallet.address, 1, wallet.chainId);
  const positionState = useProtocolPositions();
  const [confirmedPosition, setConfirmedPosition] = useState<ConfirmedPositionReadback | null>(null);
  const [market, setMarket] = useState<UiMarket>('ETH');
  const [side, setSide] = useState<UiSide>('long');
  const [token, setToken] = useState<UiToken>('ETH');
  const [amount, setAmount] = useState('');
  const [leverage, setLeverage] = useState(2);
  const [slippage, setSlippage] = useState(String(DEFAULT_SLIPPAGE_PERCENT));
  const savedSlippageRef = useRef(DEFAULT_SLIPPAGE_PERCENT);
  const [leverageBounds, setLeverageBounds] = useState<LeverageBounds>(() => leverageBoundsFor('ETH', 'long'));
  const [highlightedPositionKey, setHighlightedPositionKey] = useState('');
  const [reviewRevision, setReviewRevision] = useState(0);
  const [resumeReview, setResumeReview] = useState(0);
  const [reviewStage, setReviewStage] = useState<ActionReviewStage>('input');
  const reviewStageRef = useRef<ActionReviewStage>('input');
  const [nativeMaxAmount, setNativeMaxAmount] = useState<string | null>(null);
  const [gasTier, setGasTier] = useState(readGasTier);
  const slippageValue = Number(slippage);
  const ethBalance = tokenBalanceFor(walletBalances.balances, 'ETH');
  const maxBalanceWei = ethBalance?.status === 'ready' && ethBalance.amount ? parseAmount(ethBalance.amount, 'ETH') : null;
  const nativeMaxContext = reviewStage === 'input' && token === 'ETH' && wallet.address && maxBalanceWei
    && Number.isFinite(leverage) && leverage >= leverageBounds.min && leverage <= leverageBounds.max
    && Number.isFinite(slippageValue) && slippageValue > 0 && slippageValue <= MAX_FX_SLIPPAGE_PERCENT
    ? JSON.stringify(['trade', wallet.address.toLowerCase(), wallet.chainId, wallet.isEmbedded, maxBalanceWei.toString(), market, side, leverage, slippageValue, leverageBounds.min, leverageBounds.max, gasTier])
    : null;
  const nativeMax = useNativeMax({
    contextKey: nativeMaxContext,
    calculate: () => calculateVerifiedNativeMax({
      balanceWei: maxBalanceWei!,
      initialCandidateWei: parseAmount(amount, 'ETH') ?? undefined,
      buildRoutes: (candidate) => planIncreasePosition({ market, type: side, positionId: 0,
        userAddress: wallet.address!, leverage, inputTokenAddress: tokenAddress('ETH'), amount: candidate, slippage: slippageValue }),
      estimateRoutes: async (routes) => {
        const feeTierQuote = wallet.isEmbedded ? selectedGasTierQuote(await fetchGasTierQuotes(1), gasTier) : undefined;
        return Promise.all(routes.map((route) => routeGasCostCache.getOrRefresh(route, { feeTierQuote })));
      },
    }),
    onAmount: (maximum) => {
      const formatted = maximum === null ? '' : formatUnits(maximum, 18);
      setNativeMaxAmount(maximum === null ? null : formatted);
      setAmount(formatted);
    },
  });
  const { cancel: cancelNativeMax } = nativeMax;
  // Counts returns to the editor, so the route is warmed again from the
  // current chain once a review has planned its own (see the warm-up below).
  const [editorEpoch, setEditorEpoch] = useState(0);
  const handleReviewStageChange = useCallback((stage: ActionReviewStage) => {
    if (stage === 'input' && reviewStageRef.current !== 'input') setEditorEpoch((epoch) => epoch + 1);
    reviewStageRef.current = stage;
    setReviewStage(stage);
  }, []);
  const [outcome, setOutcome] = useState<TradeOutcomeState | null>(null);
  const [publicOutcome, setPublicOutcome] = useState<({key: string; status: 'ready'} & PublicTradeOutcome) | {key: string; status: 'pending' | 'failed'} | null>(null);
  const prefetchStoreRef = useRef<RoutePrefetchStore | null>(null);
  const warmupQueueRef = useRef(new LatestOnlyWarmupQueue());
  const prefetchSessionRef = useRef(createPrefetchSessionId());
  const prefetchDescriptorRef = useRef<RoutePrefetchDescriptor | null>(null);
  const [foreground, setForeground] = useState(false);
  const previousWalletContextRef = useRef<string | null>(null);
  // Connecting from the disconnected review rail must preserve the ticket.
  // Once a wallet has been selected, later account/network changes still
  // invalidate the wallet-scoped inputs and force a fresh review.
  const lastConnectedWalletRef = useRef<string | null>(null);
  const lastConnectedChainRef = useRef<number | undefined>(undefined);
  const explicitDeepLinkRef = useRef<TradeDeepLinkContext | null>(null);
  const walletHydrated = Boolean(wallet.address && wallet.chainId);
  const currentTicketRef = useRef('');
  const prefetchedTicketRef = useRef('');
  const restoredDraftRef = useRef(false);

  // Keep the unsigned snapshot primitive-only so History can restore the
  // editable ticket without ever persisting a quote, calldata, or route.
  // Memoising it also prevents ActionReview from rewriting the same local
  // draft on every unrelated price/position refresh.
  const draftState = useMemo(() => ({
    market,
    side,
    token,
    amount,
    leverage,
    slippage,
  }), [amount, leverage, market, side, slippage, token]);
  const draftActionKey = useMemo(() => `trade:${market}:${side}:${token}`, [market, side, token]);


  useNavigationInputs({ page: 'trade', identity: `${wallet.address?.toLowerCase() ?? 'disconnected'}:${wallet.chainId ?? ''}`, ready: wallet.ready, stage: reviewStage, value: draftState, restore: (state) => {
    setMarket(state.market as UiMarket); setSide(state.side as UiSide); setToken(state.token as UiToken);
    setAmount(state.amount as string); setLeverage(state.leverage as number); setSlippage(state.slippage as string);
  } });

  const resetTradeContext = useCallback((nextMarket: UiMarket = 'ETH', nextSide: UiSide = 'long', nextToken: UiToken = 'ETH') => {
    const defaults = resetTransactionAmounts();
    setMarket(nextMarket);
    setSide(nextSide);
    setToken(nextToken);
    setAmount(defaults.amount);
    setLeverage(defaults.leverage);
    setNativeMaxAmount(null);
    cancelNativeMax();
    setReviewStage('input');
    prefetchStoreRef.current?.invalidate();
    warmupQueueRef.current.discardPending();
    prefetchDescriptorRef.current = null;
    prefetchedTicketRef.current = '';
    setReviewRevision((revision) => revision + 1);
  }, [cancelNativeMax]);

  const applyTradeLink = useCallback((context: TradeDeepLinkContext) => {
    explicitDeepLinkRef.current = walletHydrated ? null : context;
    const options = positionInputTokenOptions(context.market, context.side);
    resetTradeContext(context.market, context.side, options.find(option => option === context.asset) ?? options[0]);
  }, [resetTradeContext, walletHydrated]);

  const changeMarket = useCallback((nextMarket: UiMarket) => {
    clearTradeLink();
    explicitDeepLinkRef.current = null;
    resetTradeContext(nextMarket, side, nextMarket === 'ETH' ? 'ETH' : 'WBTC');
  }, [resetTradeContext, side]);

  const changeSide = useCallback((nextSide: UiSide) => {
    clearTradeLink();
    explicitDeepLinkRef.current = null;
    const supported = positionInputTokenOptions(market, nextSide);
    resetTradeContext(market, nextSide, supported.includes(token) ? token : supported[0]);
  }, [market, resetTradeContext, token]);

  const changeToken = useCallback((nextToken: UiToken) => {
    clearTradeLink();
    explicitDeepLinkRef.current = null;
    resetTradeContext(market, side, nextToken);
  }, [market, resetTradeContext, side]);
  currentTicketRef.current = JSON.stringify([wallet.address, wallet.chainId, wallet.isEmbedded, walletBalances.balances.ETH?.amount ?? '', market, side, token, amount, leverage, slippage, leverageBounds.min, leverageBounds.max]);

  useEffect(() => {
    const context = `${wallet.address?.toLowerCase() ?? ''}:${wallet.chainId ?? ''}`;
    const previous = previousWalletContextRef.current;
    const currentAddress = wallet.address?.toLowerCase() ?? null;
    const previousAddress = previous?.split(':')[0] ?? '';
    const walletChanged = Boolean(lastConnectedWalletRef.current)
      && lastConnectedWalletRef.current !== currentAddress;
    const chainChanged = wallet.chainId !== undefined
      && lastConnectedChainRef.current !== undefined
      && lastConnectedChainRef.current !== wallet.chainId;
    // A disconnected review rail owns the first wallet connection. Preserve
    // its editable ticket while the address/chain arrive in separate React
    // updates; identity changes after an established session still reset it.
    if (previous !== null && previous !== context && previousAddress && (walletChanged || chainChanged)) {
      // Keep ActionReview mounted after execution starts and through its
      // result screen. Its submitted route and progress belong to that wallet.
      // Leave the refs untouched so Edit can apply this reset on input.
      if (reviewStage === 'executing' || reviewStage === 'result') return;
      const explicit = explicitDeepLinkRef.current;
      const market = explicit?.market ?? 'ETH';
      const side = explicit?.side ?? 'long';
      const defaultToken = explicit?.asset && positionInputTokenOptions(market, side).includes(explicit.asset as UiToken)
        ? explicit.asset as UiToken
        : market === 'ETH' ? 'ETH' : 'WBTC';
      resetTradeContext(market, side, defaultToken);
      // Keep the URL context through a two-step browser-wallet hydration
      // (address first, chain second), then let normal user selections win.
      if (wallet.address && wallet.chainId) explicitDeepLinkRef.current = null;
    }
    previousWalletContextRef.current = context;
    if (currentAddress) lastConnectedWalletRef.current = currentAddress;
    if (wallet.chainId !== undefined) lastConnectedChainRef.current = wallet.chainId;
  }, [resetTradeContext, reviewStage, wallet.address, wallet.chainId]);

  useEffect(() => {
    const update = () => {
      const active = document.visibilityState === 'visible' && navigator.onLine;
      if (!active) {
        prefetchStoreRef.current?.invalidate();
        prefetchDescriptorRef.current = null;
      }
      setForeground(active);
    };
    update();
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    savedSlippageRef.current = readSlippagePercent();
    setSlippage(String(savedSlippageRef.current));
  }, []);

  // History links carry only an opaque local-draft id. Restore the validated
  // primitive ticket after the wallet is known, then consume that id so a
  // refresh cannot repeatedly replay an old signature-required draft. The
  // route is planned and simulated afresh by ActionReview; no executable
  // transaction data is restored from storage.
  useEffect(() => {
    if (reviewStage === 'executing' || reviewStage === 'result') return;
    if (restoredDraftRef.current || !wallet.address || wallet.chainId !== 1) return;
    const draftId = signatureDraftIdFromSearch(window.location.search);
    if (!draftId) return;
    const draft = readSignatureRequiredDraft(draftId);
    if (!draft || draft.operation !== 'increasePosition') return;
    let resumePath: URL;
    try { resumePath = new URL(draft.resumePath, window.location.origin); } catch { return; }
    if (resumePath.origin !== window.location.origin || resumePath.pathname !== '/trade') return;
    const state = draft.formState;
    if (!state) return;
    const nextMarket = state.market === 'BTC' ? 'BTC' : state.market === 'ETH' ? 'ETH' : null;
    const nextSide = state.side === 'short' ? 'short' : state.side === 'long' ? 'long' : null;
    const nextToken = typeof state.token === 'string' && nextMarket
      && positionInputTokenOptions(nextMarket, nextSide ?? 'long').includes(state.token as UiToken)
      ? state.token as UiToken
      : null;
    const nextAmount = typeof state.amount === 'string' && state.amount.length <= 128 && /^(?:\d+\.?\d*|\.\d+)$/.test(state.amount)
      ? state.amount
      : null;
    const nextLeverage = typeof state.leverage === 'number' && Number.isFinite(state.leverage) ? state.leverage : null;
    const nextSlippage = typeof state.slippage === 'string' && state.slippage.length <= 32 && Number.isFinite(Number(state.slippage))
      ? state.slippage
      : null;
    if (!nextMarket || !nextSide || !nextToken || nextAmount === null || nextLeverage === null || nextSlippage === null
      || nextLeverage <= 0 || Number(nextSlippage) <= 0 || Number(nextSlippage) > MAX_FX_SLIPPAGE_PERCENT
      || draft.actionKey !== `trade:${nextMarket}:${nextSide}:${nextToken}`) return;
    const restored = restoreSignatureRequiredDraft(draftId, {
      walletAddress: wallet.address as `0x${string}`,
      chainId: wallet.chainId,
      operation: 'increasePosition',
      actionKey: draft.actionKey,
    });
    if (!restored) return;
    restoredDraftRef.current = true;
    setMarket(nextMarket);
    setSide(nextSide);
    setToken(nextToken);
    setAmount(nextAmount);
    setLeverage(nextLeverage);
    setSlippage(nextSlippage);
    setReviewStage('input');
    setResumeReview((revision) => revision + 1);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('fxDraft');
    window.history.replaceState(window.history.state, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
  }, [reviewStage, wallet.address, wallet.chainId]);

  useEffect(() => {
    const onSettingsUpdated = (event: Event) => {
      if (event.type === 'storage' && (event as StorageEvent).key !== SETTINGS_KEY) return;
      const savedSlippage = readSlippagePercent();
      if (savedSlippage !== savedSlippageRef.current) setSlippage(String(savedSlippage));
      savedSlippageRef.current = savedSlippage;
      setGasTier(readGasTier());
    };
    window.addEventListener(SETTINGS_UPDATED_EVENT, onSettingsUpdated);
    window.addEventListener('storage', onSettingsUpdated);
    return () => { window.removeEventListener(SETTINGS_UPDATED_EVENT, onSettingsUpdated); window.removeEventListener('storage', onSettingsUpdated); };
  }, []);

  const tokenOptions = positionInputTokenOptions(market, side);
  const sideLabel = side === 'long' ? 'Long' : 'Short';
  const validAmount = positiveDecimal(amount, tokenDecimals(token));
  const selectedTokenBalance: TokenBalanceView = wallet.address
    ? tokenBalanceFor(walletBalances.balances, token) ?? (walletBalances.status === 'loading'
      ? { status: 'loading' }
      : { status: 'unavailable', reason: walletBalances.reason })
    : { status: 'disconnected' };

  useEffect(() => {
    let active = true;
    const chosenSlippage = Number(slippage);
    if (!Number.isFinite(chosenSlippage) || chosenSlippage <= 0 || chosenSlippage > MAX_FX_SLIPPAGE_PERCENT) return;
    const fallback = leverageBoundsFor(market, side, chosenSlippage);
    setLeverageBounds(fallback);
    void readLeverageBounds(market, side, undefined, chosenSlippage).then((next) => {
      if (active) setLeverageBounds(next);
    }).catch(() => {
      // The input remains guarded by the conservative fallback while a public
      // RPC is unavailable; the SDK is still the final route authority.
    });
    return () => { active = false; };
  }, [market, side, slippage]);

  useEffect(() => {
    // A refreshed pool limit must not turn an empty/invalid draft into a
    // signable minimum-leverage trade while the user is editing it.
    setLeverage((current) => Number.isFinite(current) ? clampLeverage(current, leverageBounds) : current);
  }, [leverageBounds]);

  const leverageError = leverage > 0 && leverage < leverageBounds.min
    ? `Minimum pool leverage is ${leverageBounds.min.toFixed(1)}×.`
    : null;

  useEffect(() => {
    if (!tokenOptions.includes(token)) setToken(tokenOptions[0]);
  }, [token, tokenOptions]);

  useEffect(() => {
    if (!highlightedPositionKey) return;
    const timer = window.setTimeout(() => setHighlightedPositionKey(''), 8_000);
    return () => window.clearTimeout(timer);
  }, [highlightedPositionKey]);

  useEffect(() => { setNativeMaxAmount(null); }, [nativeMaxContext]);

  const changeLeverage = useCallback((value: number) => {
    cancelNativeMax();
    setLeverage(value);
    setNativeMaxAmount(null);
  }, [cancelNativeMax]);

  const changeAmount = useCallback((value: string) => {
    cancelNativeMax();
    setAmount(value);
    setNativeMaxAmount(null);
  }, [cancelNativeMax]);
  // The ticket previews the route warmed for exactly its current inputs; any
  // change gives a new key, so earlier figures can never describe this ticket.
  const warmAmountWei = validAmount ? parseAmount(validAmount, token) : null;
  const outcomeKey = warmAmountWei && Number.isFinite(leverage)
    && leverage >= leverageBounds.min && leverage <= leverageBounds.max
    && Number.isFinite(slippageValue) && slippageValue > 0 && slippageValue <= MAX_FX_SLIPPAGE_PERCENT
    ? tradeOutcomeKey({
      walletAddress: wallet.address ?? 'disconnected', walletChainId: wallet.address ? wallet.chainId ?? null : null, market, side, token,
      amountWei: warmAmountWei, leverage, slippagePercent: slippageValue,
      leverageMin: leverageBounds.min, leverageMax: leverageBounds.max,
    })
    : null;

  // Keep one short-lived route warm while the ticket is valid. This is a
  // display/review optimization only: ActionReview still simulates and
  // validates the exact route before review and before opening the wallet.
  // The ticket's outcome preview reads the same warm-up; it never plans its own.
  useEffect(() => {
    const store = prefetchStoreRef.current ?? (prefetchStoreRef.current = new RoutePrefetchStore());
    const warmupQueue = warmupQueueRef.current;
    store.invalidate();
    prefetchDescriptorRef.current = null;
    const amountWei = validAmount ? parseAmount(validAmount, token) : null;
    if (!foreground || !wallet.address || !amountWei || !Number.isFinite(leverage)
      || leverage < leverageBounds.min || leverage > leverageBounds.max
      || !Number.isFinite(slippageValue) || slippageValue <= 0 || slippageValue > MAX_FX_SLIPPAGE_PERCENT
      || !outcomeKey) {
      return;
    }

    let active = true;
    const ticket = currentTicketRef.current;
    const key = outcomeKey;
    // A preview settles only for the warm-up still current: a newer input
    // runs this effect again and deactivates the old one first.
    const settle = (state: TradeOutcomeState) => {
      if (active && reviewStageRef.current === 'input' && currentTicketRef.current === ticket) setOutcome(state);
    };
    // Warming the same ticket again (after a review, or back from the
    // background) keeps its figures in place until the new ones land; a
    // ticket whose last warm-up failed shows its placeholder while it retries.
    setOutcome((current) => current?.key === key && current.status === 'failed' ? { key, status: 'pending' } : current);
    const timer = window.setTimeout(() => {
      if (reviewStageRef.current !== 'input' || document.visibilityState !== 'visible' || !navigator.onLine) {
        settle({ key, status: 'failed' });
        return;
      }
      warmupQueue.submit(async () => {
        try {
          if (!active || reviewStageRef.current !== 'input' || currentTicketRef.current !== ticket
            || document.visibilityState !== 'visible' || !navigator.onLine) return;
          const blockNumber = await getEthereumClient().getBlockNumber();
          if (!active || reviewStageRef.current !== 'input' || currentTicketRef.current !== ticket || document.visibilityState !== 'visible' || !navigator.onLine) {
            settle({ key, status: 'failed' });
            return;
          }
          const descriptor: RoutePrefetchDescriptor = {
            sessionId: prefetchSessionRef.current,
            walletAddress: wallet.address!,
            walletChainId: wallet.chainId ?? null,
            routeChainId: 1,
            market,
            side,
            inputTokenAddress: tokenAddress(token),
            amountWei,
            leverage,
            slippagePercent: slippageValue,
            leverageMin: leverageBounds.min,
            leverageMax: leverageBounds.max,
            blockNumber,
          };
          prefetchDescriptorRef.current = descriptor;
          prefetchedTicketRef.current = ticket;
          await store.prime(descriptor, () => planIncreasePosition({
            market,
            type: side,
            positionId: 0,
            userAddress: wallet.address!,
            leverage,
            inputTokenAddress: tokenAddress(token),
            amount: amountWei,
            slippage: slippageValue,
          })).then(
            (routes) => {
              if (prefetchDescriptorRef.current === descriptor) settle(settledTradeOutcome(key, routes));
            },
            // A failed warm-up shows no preview; the review plans afresh.
            () => settle({ key, status: 'failed' }),
          );
        } catch {
          // Prefetch is best-effort. The normal plan builder remains available
          // whenever the RPC or SDK is unavailable during the warm-up.
          settle({ key, status: 'failed' });
        }
      });
    }, 80);
    return () => {
      active = false;
      window.clearTimeout(timer);
      store.invalidate();
      warmupQueue.discardPending();
      prefetchDescriptorRef.current = null;
    };
  }, [editorEpoch, foreground, leverage, leverageBounds.max, leverageBounds.min, market, outcomeKey, side, slippageValue, token, validAmount, wallet.address, wallet.chainId]);
  // Public facts never enter the wallet-scoped route prefetch store.
  useEffect(() => {
    if (wallet.address || !foreground || !outcomeKey || !warmAmountWei || reviewStageRef.current !== 'input') return;
    let active = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let expiryTimer: ReturnType<typeof setTimeout>;
    let inFlight = false;
    const key = outcomeKey;
    const load = async () => {
      if (!active || document.visibilityState !== 'visible' || !navigator.onLine || reviewStageRef.current !== 'input') return;
      inFlight = true;
      setPublicOutcome(current => current?.key === key && current.status === 'ready' && current.validUntil > Date.now()
        ? current : {key, status: 'pending'});
      try {
        const result = await readPublicTradeOutcome({market, type: side, inputTokenAddress: tokenAddress(token), amount: warmAmountWei, leverage, slippage: slippageValue}, {signal: controller.signal});
        if (!active) return;
        setPublicOutcome({key, status: 'ready', ...result});
        clearTimeout(expiryTimer);
        expiryTimer = setTimeout(() => {
          if (active) setPublicOutcome(current => current?.key === key && current.status === 'ready' && current.validUntil <= Date.now()
            ? {key, status: inFlight ? 'pending' : 'failed'} : current);
        }, Math.max(1, result.validUntil - Date.now()));
        // Refresh in the background while the prior exact-ticket facts remain
        // valid. The separate expiry timer always removes them at their bound.
        timer = setTimeout(() => { void load(); }, Math.max(1, result.validUntil - Date.now() - 15_000));
      } catch {
        if (!active) return;
        setPublicOutcome(current => current?.key === key && current.status === 'ready' && current.validUntil > Date.now()
          ? current : {key, status: 'failed'});
        timer = setTimeout(() => { void load(); }, 15_000);
      } finally {
        inFlight = false;
      }
    };
    timer = setTimeout(() => { void load(); }, 80);
    return () => { active = false; controller.abort(); clearTimeout(timer); clearTimeout(expiryTimer); };
  }, [editorEpoch, foreground, leverage, market, outcomeKey, side, slippageValue, token, wallet.address, warmAmountWei]);
  const shownPublicOutcome = foreground && !wallet.address && outcomeKey
    ? publicOutcome?.key === outcomeKey && (publicOutcome.status !== 'ready' || publicOutcome.validUntil > Date.now()) ? publicOutcome : {key: outcomeKey, status: 'pending' as const}
    : null;
  const shownOutcome = foreground ? currentTradeOutcome(outcome, outcomeKey) : null;

  const prefetchedPlan = useCallback(async (): Promise<PlannedRoute | readonly PlannedRoute[] | null> => {
    // Latch at the click boundary, before a pending warm-up timer or block read
    // can launch a duplicate plan. An already-started exact quote stays usable.
    reviewStageRef.current = 'planning';
    const descriptor = prefetchDescriptorRef.current;
    if (!descriptor || !prefetchStoreRef.current) return null;
    const ticket = currentTicketRef.current;
    if (prefetchedTicketRef.current !== ticket) return null;
    const store = prefetchStoreRef.current;
    const routes = await store.readValidated(descriptor, async () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine
        || currentTicketRef.current !== ticket || prefetchDescriptorRef.current !== descriptor) return null;
      const [blockNumber, bounds] = await Promise.all([
        getEthereumClient().getBlockNumber({ cacheTime: 0 }),
        readLeverageBounds(descriptor.market, descriptor.side, undefined, descriptor.slippagePercent),
      ]);
      if (document.visibilityState !== 'visible' || !navigator.onLine
        || currentTicketRef.current !== ticket || prefetchDescriptorRef.current !== descriptor) return null;
      return { ...descriptor, blockNumber, leverageMin: bounds.min, leverageMax: bounds.max };
    });
    if (!routes && prefetchDescriptorRef.current === descriptor) {
      // A timed-out/invalidated warm-up must not publish a preview if the
      // editor becomes active again before its old promise settles.
      store.invalidate();
      prefetchDescriptorRef.current = null;
    }
    return routes;
  }, []);

  const planBuilder = useMemo(() => {
    if (!wallet.address || !validAmount) return null;
    const amountWei = parseAmount(validAmount, token);
    if (!amountWei || !Number.isFinite(leverage) || leverage < leverageBounds.min || leverage > leverageBounds.max || !Number.isFinite(slippageValue) || slippageValue <= 0 || slippageValue > MAX_FX_SLIPPAGE_PERCENT) return null;
    return async () => {
      const prepared = await prepareLeverageReview({
        leverage,
        currentBounds: leverageBounds,
        readBounds: () => readLeverageBounds(market, side, undefined, slippageValue),
        buildPlan: () => planIncreasePosition({
        market,
        type: side,
        positionId: 0,
        userAddress: wallet.address!,
        leverage,
        inputTokenAddress: tokenAddress(token),
        amount: amountWei,
        slippage: slippageValue,
        }),
      });
      setLeverageBounds((current) => current.min === prepared.bounds.min
        && current.max === prepared.bounds.max
        && current.source === prepared.bounds.source
        ? current
        : prepared.bounds);
      if (prepared.adjusted) {
        setLeverage(prepared.leverage);
        throw new RangeError(`Pool leverage limits changed to ${prepared.bounds.min.toFixed(1)}×–${prepared.bounds.max.toFixed(1)}×. The target was updated; review it again.`);
      }
      return prepared.plan;
    };
  }, [leverage, leverageBounds, market, side, slippageValue, token, validAmount, wallet.address]);

  // The primary action says what the ticket still needs before it can be reviewed.
  const reviewBlocker = !wallet.address ? null
    : amountBlocker(amount, tokenDecimals(token), tokenSymbol(token), selectedTokenBalance)
      ?? (!Number.isFinite(leverage) || leverage < leverageBounds.min || leverage > leverageBounds.max ? `Choose ${leverageBounds.min.toFixed(1)}×–${leverageBounds.max.toFixed(1)}× leverage` : null)
      ?? (!Number.isFinite(slippageValue) || slippageValue <= 0 || slippageValue > MAX_FX_SLIPPAGE_PERCENT ? 'Set slippage in settings' : null);

  const marketPositions = positionState.positions.filter((position) => position.market === market);
  const marketHasPendingPosition = positionState.pendingPositions.some((hint) => hint.market === market);
  const showPositionSection = Boolean(wallet.address && (
    marketPositions.length > 0 || marketHasPendingPosition
      || positionState.status === 'partial' || positionState.status === 'unavailable'
  ));
  const highlightedPosition = marketPositions.find((position) => positionKey(position) === highlightedPositionKey);
  const previewPositions = highlightedPosition
    ? [highlightedPosition, ...marketPositions.filter((position) => positionKey(position) !== highlightedPositionKey).slice(-1)]
    : marketPositions.slice(-2).reverse();

  // A confirmed result usually leads to the new position: have its page ready.
  useEffect(() => {
    if (reviewStage === 'result') router.prefetch('/positions');
  }, [reviewStage, router]);

  // "View position" on the new position's result: once the chain has returned
  // the position, the split chosen above travels into the position's own bar;
  // until then its page shows the receipt's syncing row. A second tap while
  // the page changes does nothing.
  const viewingNewPositionRef = useRef(false);
  const viewNewPosition = useCallback(({ key, href }: { key: string; href: string }) => {
    if (viewingNewPositionRef.current) return;
    viewingNewPositionRef.current = true;
    carryNewPosition({
      key,
      readable: positionState.positions.some((position) => positionKey(position) === key),
      navigate: () => router.push(href),
    });
  }, [positionState.positions, router]);

  const handleOpenComplete = async (execution: TransactionExecutionResult, route: PlannedRoute) => {
    if (execution.status !== 'confirmed' || execution.operation !== 'increasePosition' || execution.chainId !== 1
      || execution.walletAddress.toLowerCase() !== wallet.address?.toLowerCase()) return;
    const confirmedAt = Date.now();
    void walletBalances.refresh(true);
    if (await positionState.trackConfirmedPosition(execution, route)) {
      const hint = deriveConfirmedPositionHint({ route, result: execution, walletAddress: execution.walletAddress });
      if (hint) setHighlightedPositionKey(confirmedPositionHintKey(hint));
    }
    const read = await positionState.refresh({ afterConfirmation: true });
    setConfirmedPosition(confirmedPositionReadback(execution, route, read, confirmedAt));
  };

  return (
    <AppShell tabs>
      <Suspense fallback={null}><TradeLinkObserver apply={applyTradeLink} locked={reviewStage === 'executing' || reviewStage === 'result'} /></Suspense>
      <div className={workspace.root}>
      <ActionWorkspace className={`${workspace.workspace} trade-workspace`}>
        <header className={`${workspace.heading} trade-page-heading`}>
          <div><h1 className="text-display text-[30px] font-semibold leading-tight">Trade</h1></div>
          <div className={`${styles.tradePageActions} trade-page-actions`}>
            <Link href="/positions" className={`${styles.positionsShortcut} glass-press inline-flex min-h-11 items-center gap-2 text-[13px] font-semibold`}><Layers2 className="h-4 w-4" aria-hidden="true" />Positions</Link>
            {/* The ticket's settings live with the route's other controls, so the form starts at its first decision. */}
            {isReviewInputStage(reviewStage) && <TransactionSettings scope="Trade" slippage slippagePercent={slippage} onSlippageChange={setSlippage} />}
          </div>
        </header>

        <div className={workspace.layout} data-trade-layout data-review={!isReviewInputStage(reviewStage) || undefined}>
        {isReviewInputStage(reviewStage) && <div className={`${workspace.market} ${styles.marketColumn}`} data-trade-market>
          <TradeMarketChart market={market} onMarketChange={changeMarket} />
        </div>}
        <div className={workspace.order} data-trade-ticket>
          {/* The editor and review deliberately share one card. ActionReview
              replaces this content in place, keeping the user's exact draft stable while the wallet is opened. */}
          <Card data-result-container className={`${styles.tradeTicket} trade-ticket ${isReviewInputStage(reviewStage) ? '' : styles.tradeTicketReview}`}>
            {isReviewInputStage(reviewStage) && <div className={`${styles.sideControl} ${workspace.ticketHead}`} inert={reviewStage === 'planning'}>
              <h2>Open position</h2>
              <Segmented tone="sides" value={side} onChange={changeSide} ariaLabel="Position side" options={[
                { value: 'long', label: 'Long', sub: 'Price rises' },
                { value: 'short', label: 'Short', sub: 'Price falls' },
              ]} />
            </div>}
            <ActionReview
              key={reviewRevision}
              surface="content"
              planBuilder={planBuilder}
              prefetchedPlan={prefetchedPlan}
              blocker={reviewBlocker}
              label={`Open ${market} ${sideLabel}`}
              operationLabel={`Open ${market} ${sideLabel}`}
              onStageChange={handleReviewStageChange}
              preparationFacts={[
                { label: 'Amount', value: `${groupDigits(validAmount ?? amount)} ${tokenSymbol(token)}` },
                { label: 'Target leverage', value: `${leverage}×` },
                { label: 'Position', value: 'New position' },
                { label: 'Slippage', value: `${slippageValue}%` },
              ]}
              draftState={draftState}
              draftActionKey={draftActionKey}
              draftResumePath="/trade"
              resumeReview={resumeReview}
              editor={
                <div className={styles.fieldStack}>
                  <AmountField compact label="Amount" symbol={token} value={amount} onChange={changeAmount} maxDecimals={tokenDecimals(token)} showMax showUnitPrice={false} constraintError={token === 'ETH' ? nativeMax.error : undefined} maxAmount={token === 'ETH' ? nativeMaxAmount : undefined} onMax={token === 'ETH' ? nativeMax.resolveMax : undefined} maxPending={token === 'ETH' && nativeMax.pending} balanceState={selectedTokenBalance} tokenSelector={<TokenSelect compact label="Input asset" value={token} options={tokenOptions} onChange={changeToken} balances={wallet.address ? walletBalances.balances : undefined} balanceStatus={wallet.address ? (walletBalances.status !== 'idle' ? walletBalances.status : undefined) : 'disconnected'} />} />
                  <TradeLeverageControl value={leverage} onChange={changeLeverage} min={leverageBounds.min} max={leverageBounds.max} error={leverageError} side={side} amount={validAmount} token={token} />
                  {/* Complete tickets show quote facts; wallet-scoped routes stay separate from public facts. */}
                  {wallet.address ? shownOutcome && shownOutcome.status !== 'failed' && <TradeOutcomePreview market={market} side={side} route={shownOutcome.status === 'ready' ? shownOutcome.route : null} />
                    : shownPublicOutcome && shownPublicOutcome.status !== 'failed' && <TradeOutcomePreview market={market} side={side} route={null} facts={shownPublicOutcome.status === 'ready' ? shownPublicOutcome.facts : undefined} />}
                </div>
              }
              confirmedPosition={confirmedPosition}
              onComplete={handleOpenComplete}
              onViewNewPosition={viewNewPosition}
            />
          </Card>
        </div>
        {isReviewInputStage(reviewStage) && <div className={workspace.context}><TradeSections market={market} side={side}
          openPositions={wallet.address && positionState.status === 'ready' ? marketPositions.length : null}
          positionsStatus={!wallet.address ? 'disconnected' : positionState.status === 'ready' ? 'ready' : positionState.status === 'idle' || positionState.status === 'loading' ? 'loading' : 'unavailable'} /></div>}
        </div>

        {isReviewInputStage(reviewStage) && showPositionSection && (
          <section aria-labelledby="trade-open-positions-title" className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <h2 id="trade-open-positions-title" className="text-[15px] font-semibold">Your positions</h2>
              <Link href="/positions" className="glass-press inline-flex min-h-11 items-center gap-1 px-1 text-[13px] font-semibold text-mint">Manage all <ChevronRight className="h-4 w-4" aria-hidden="true" /></Link>
            </div>
            <ProtocolPositionNotice status={positionState.status} failedGroups={positionState.failedGroups} hasPositions={positionState.positions.length + positionState.pendingPositions.length > 0} refreshing={positionState.refreshing} onRefresh={() => void positionState.refresh()} compact />
            <ConfirmedPositionCards market={market} />
            {marketPositions.length > 0 && (
              // Each row opens its position, where every action and figure is.
              <ProtocolPositionList label="Your positions">
                {previewPositions.map((position) => {
                  const key = positionKey(position);
                  return <ProtocolPositionCard key={key} position={position} href={positionHref(position.market, position.side, position.info.positionId)} highlighted={key === highlightedPositionKey} />;
                })}
              </ProtocolPositionList>
            )}
          </section>
        )}

      </ActionWorkspace>
      </div>
    </AppShell>
  );
}
