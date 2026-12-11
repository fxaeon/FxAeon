'use client';

import { useNavigationInputs } from '@/lib/useNavigationInputs';
import { revealDetailHeading } from '@/lib/revealDetailHeading';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowLeft, Check, ExternalLink, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { AppShell } from '@/components/ui';
import { ChoiceCards, MetricRows, PageHeading, ProductSurface, StatusNotice } from '@/components/ProductUI';
import product from '@/components/ProductUI.module.css';
import { ActionReview, type ActionReviewStage } from '@/components/ActionReview';
import { isReviewInputStage } from '@/components/review/actionReviewTypes';
import { planClaimWithPreview } from '@/components/review/claimPreviewPresentation';
import { UnitSwap, useAmountInUnit } from '@/components/review/AmountUsd';
import amountStyles from '@/components/review/ActionReviewPresentation.module.css';
import { AmountField, Segmented, TokenSelect, useWalletTokenBalances, type TokenBalanceMap } from '@/components/ProtocolForm';
import { TransactionSettings } from '@/components/TransactionSettings';
import { useUsdPrices } from '@/components/PriceProvider';
import { formatUsd } from '@/lib/prices';
import {
  assertConfiguredPublicClientChain,
  getFxReadFacade,
  withReadDeadline,
  MAX_FX_SLIPPAGE_PERCENT,
  planDepositFxSave,
  planRedeem,
  planWithdrawFxSave,
  restoreSignatureRequiredDraftFromSearch,
  signatureDraftIdFromSearch,
  type SignatureDraftState,
} from '@/lib/fx';
import { usePrivyWallet } from '@/lib/wallet';
import { DEFAULT_SLIPPAGE_PERCENT, readSlippagePercent, SETTINGS_KEY, SETTINGS_UPDATED_EVENT } from '@/lib/settings';
import { userSafeError } from '@/lib/errors';
import { resetTransactionAmounts } from '@/lib/transactionState';
import { claimAvailability, cooldownRefreshDelayMs, createEarnReadGuard, earnCheckFailure, earnSlippageBlocker } from '@/lib/earnState';
import { selectWalletTasks } from '@/lib/taskState';
import { fetchFxSaveApy, type FxSaveApyResponse } from '@/lib/fxSaveApy';
import { FX_SAVE_APY_MAX_AGE_MS, fxSaveApyObservationIsCurrent, fxSaveObservationIsCurrent, shouldRefreshFxSaveApy } from '@/lib/fxSaveApyCache';
import { FX_SAVE_CONFIG_MAX_AGE_MS, readFxSaveConfig, readFxSaveMarket, saveFxSaveConfig, saveFxSaveMarket, type FxSaveConfigSnapshot } from '@/lib/fxSavePublicCache';
import { formatAmount, parseAmount, type SaveToken } from '@/app/trade/fxUi';
import { tokenSymbol } from '@/lib/fx/tokenPresentation';
import { formatUnits } from 'viem';
import { amountBlocker } from '@/lib/formBlockers';
import presentation from '@/components/SavingsWorkspace.module.css';
import { ActionWorkspace } from '@/components/ProductLayout';
import { MissingValue, ValueOrSkeleton } from '@/components/MissingValue';
import { useFxSaveClaimable } from '@/components/WalletDataProvider';
import { useRefreshAction } from '@/lib/useRefreshAction';
import TokenIcon, { ChainIcon } from '@/components/TokenIcon';
import { MobileFlowSheet } from '@/components/MobileFlowSheet';
import { InfoHelp, MetricLabel } from '@/components/InfoHelp';
import { VaultAddress, VaultRiskNotice } from './VaultControls';
import { FxSaveActivity } from '@/components/FxSaveActivity';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import { FxSaveHistory } from '@/components/FxSaveHistory';
import { createEarnEstimateGuard, quotePublicFxSaveDeposit } from '@/lib/earnPublicEstimate';

type EarnMode = 'deposit' | 'withdraw' | 'claim';
const detailViews = ['Overview', 'Performance', 'Configuration', 'Activity'] as const;
type EarnDetail = typeof detailViews[number];

const EARN_DRAFT_SCOPES = [
  { mode: 'deposit', operation: 'depositFxSave', actionKey: 'earn:deposit' },
  { mode: 'withdraw', operation: 'withdrawFxSave', actionKey: 'earn:withdraw' },
  { mode: 'claim', operation: 'getRedeemTx', actionKey: 'earn:claim' },
] as const;

function isEarnMode(value: unknown): value is EarnMode {
  return value === 'deposit' || value === 'withdraw' || value === 'claim';
}

function isSaveToken(value: unknown): value is SaveToken {
  return value === 'fxUSD' || value === 'usdc' || value === 'fxUSDBasePool';
}

function isEarnResumePath(value: string): boolean {
  try {
    return new URL(value, 'https://fxaeon.local').pathname === '/earn';
  } catch {
    return false;
  }
}

/**
 * Restore only the small, primitive form snapshot written by ActionReview.
 * The draft id is never enough on its own: operation, stable action identity,
 * Ethereum scope, wallet, and same-origin route must all match first.
 */
function restoreEarnDraft(search: string, walletAddress: string): SignatureDraftState | undefined {
  for (const scope of EARN_DRAFT_SCOPES) {
    const restored = restoreSignatureRequiredDraftFromSearch(search, {
      walletAddress: walletAddress as `0x${string}`,
      chainId: 1,
      operation: scope.operation,
      actionKey: scope.actionKey,
    });
    if (!restored || !isEarnResumePath(restored.draft.resumePath)) continue;
    const state = restored.formState;
    if (
      state.mode !== scope.mode
      || !isEarnMode(state.mode)
      || !isSaveToken(state.token)
      || (state.amount !== undefined && typeof state.amount !== 'string')
      || (state.shares !== undefined && typeof state.shares !== 'string')
      || (state.slippage !== undefined && typeof state.slippage !== 'string')
      || (state.instant !== undefined && typeof state.instant !== 'boolean')
    ) continue;
    return state;
  }
  return undefined;
}

function labelToken(token: SaveToken): string {
  return tokenSymbol(token);
}

export default function EarnPage() {
  const wallet = usePrivyWallet();
  const claimableQuery = useFxSaveClaimable({ address: wallet.address, enabled: Boolean(wallet.address) });
  const refreshClaimable = claimableQuery.refresh;
  const priceSnapshot = useUsdPrices();
  const refreshIdentity = `${wallet.address?.toLowerCase() ?? ''}:${wallet.chainId ?? ''}`;
  const refreshAction = useRefreshAction(refreshIdentity);
  const runRefreshAction = refreshAction.run;
  const [mode, setMode] = useState<EarnMode>('deposit');
  const [token, setToken] = useState<SaveToken>('fxUSD');
  const [amount, setAmount] = useState('');
  const [shares, setShares] = useState('');
  // A new withdrawal starts with the no-instant-fee path. Explicit selections
  // and signature-required drafts remain authoritative after that.
  const [instant, setInstant] = useState(false);
  const [slippage, setSlippage] = useState(String(DEFAULT_SLIPPAGE_PERCENT));
  const savedSlippageRef = useRef(DEFAULT_SLIPPAGE_PERCENT);
  const [loading, setLoading] = useState(false);
  const [readPending, setReadPending] = useState({ config: true, balance: true, redeemStatus: true });
  const [error, setError] = useState('');
  const [config, setConfig] = useState<SaveConfig | null>(null);
  const [displaySnapshot, setDisplaySnapshot] = useState<FxSaveConfigSnapshot | null>(null);
  const [publicDepositEstimate, setPublicDepositEstimate] = useState<{ key: string; shares: bigint; readAt: number } | null>(null);
  const [failedEstimateKey, setFailedEstimateKey] = useState('');
  const [estimateRefreshEpoch, setEstimateRefreshEpoch] = useState(0);
  const publicEstimateGuard = useRef(createEarnEstimateGuard());
  const [data, setData] = useState<SaveData | null>(null);
  const [readWarnings, setReadWarnings] = useState<string[]>([]);
  const [fxSaveApy, setFxSaveApy] = useState<FxSaveApyResponse | null>(null);
  const [fxSaveApyStatus, setFxSaveApyStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [reviewRevision, setReviewRevision] = useState(0);
  const [resumeReview, setResumeReview] = useState(0);
  const [reviewStage, setReviewStage] = useState<ActionReviewStage>('input');
  const [detail, setDetail] = useState<EarnDetail>('Overview');
  const historyTab = useRef<HTMLButtonElement>(null);
  const openHistory = () => {
    setDetail('Performance');
    historyTab.current?.focus({ preventScroll: true });
    historyTab.current?.scrollIntoView({ block: 'center' });
  };
  const vaultOverviewRef = useRef<HTMLDivElement>(null);
  const [viewEarningsRequested, setViewEarningsRequested] = useState(false);
  const claimTriggerRef = useRef<HTMLButtonElement>(null);
  const restoredDraftIdRef = useRef<string | null>(null);
  const contextAppliedRef = useRef(false);
  const previousWalletContextRef = useRef<string | null>(null);
  const lastConnectedWalletRef = useRef<string | null>(null);
  const lastConnectedChainRef = useRef<number | undefined>(undefined);
  const readGuard = useRef(createEarnReadGuard());
  const dataRef = useRef<SaveData | null>(null);
  const refreshApyRef = useRef<() => Promise<void>>(async () => undefined);
  const fxSaveApyRef = useRef<FxSaveApyResponse | null>(null);
  useEffect(() => { dataRef.current = data; }, [data]);
  // fxSAVE routes are Ethereum-only even when the connected wallet is
  // currently displaying another supported chain. Read the selected address
  // against Ethereum's reviewed public client, not wallet.chainId.
  const balanceSnapshot = useWalletTokenBalances(wallet.address, 1);
  const refreshBalances = balanceSnapshot.refresh;
  const refreshPrices = priceSnapshot.refresh;
  const saveBalances = useMemo<TokenBalanceMap | undefined>(() => {
    if (balanceSnapshot.status === 'idle') return undefined;
    return {
      ...balanceSnapshot.balances,
      usdc: balanceSnapshot.balances.USDC,
    };
  }, [balanceSnapshot.balances, balanceSnapshot.status]);
  const saveBalanceStatus = wallet.address
    ? (balanceSnapshot.status === 'idle' ? 'loading' : balanceSnapshot.status)
    : undefined;
  const publicEstimateKey = mode === 'deposit' && token !== 'fxUSDBasePool'
    ? `${token}:${amount}` : '';
  useEffect(() => {
    const invalidate = () => {
      setPublicDepositEstimate(null);
      setEstimateRefreshEpoch(epoch => epoch + 1);
    };
    document.addEventListener('visibilitychange', invalidate);
    window.addEventListener('online', invalidate);
    window.addEventListener('offline', invalidate);
    return () => {
      document.removeEventListener('visibilitychange', invalidate);
      window.removeEventListener('online', invalidate);
      window.removeEventListener('offline', invalidate);
    };
  }, []);
  useEffect(() => {
    const guard = publicEstimateGuard.current;
    const request = guard.next();
    let expiryTimer: number | undefined;
    let retryTimer: number | undefined;
    const depositWei = mode === 'deposit' && token !== 'fxUSDBasePool'
      ? parseAmount(amount, token === 'usdc' ? 'USDC' : 'fxUSD') : null;
    if (depositWei && depositWei > 0n && token !== 'fxUSDBasePool'
      && document.visibilityState === 'visible' && navigator.onLine) {
      const load = () => {
        if (!guard.current(request) || document.visibilityState !== 'visible' || !navigator.onLine) return;
        setFailedEstimateKey('');
        void quotePublicFxSaveDeposit(token, depositWei).then((sharesOut) => {
          if (!guard.current(request)) return;
          setPublicDepositEstimate({ key: publicEstimateKey, shares: sharesOut, readAt: Date.now() });
          expiryTimer = window.setTimeout(() => {
            if (!guard.current(request)) return;
            setPublicDepositEstimate(null);
            setEstimateRefreshEpoch(epoch => epoch + 1);
          }, 30_000);
        }).catch(() => {
          if (!guard.current(request)) return;
          setPublicDepositEstimate(null);
          setFailedEstimateKey(publicEstimateKey);
          if (document.visibilityState === 'visible' && navigator.onLine) retryTimer = window.setTimeout(load, 15_000);
        });
      };
      const debounceTimer = window.setTimeout(() => {
        load();
      }, 80);
      return () => {
        window.clearTimeout(debounceTimer);
        if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
        if (retryTimer !== undefined) window.clearTimeout(retryTimer);
        guard.invalidate();
      };
    }
    return () => guard.invalidate();
  }, [amount, estimateRefreshEpoch, mode, publicEstimateKey, token]);
  const resetEarnContext = useCallback((nextMode: EarnMode = 'deposit', nextToken: SaveToken = 'fxUSD', preserveWithdrawalMethod = false) => {
    const defaults = resetTransactionAmounts();
    setPublicDepositEstimate(null);
    setMode(nextMode);
    setToken(nextToken);
    setAmount(defaults.amount);
    setShares(defaults.shares);
    if (!preserveWithdrawalMethod) setInstant(false);
    setReviewStage('input');
    setReviewRevision((revision) => revision + 1);
  }, []);

  const changeMode = useCallback((nextMode: EarnMode) => {
    resetEarnContext(nextMode, 'fxUSD', true);
  }, [resetEarnContext]);

  const changeToken = useCallback((nextToken: SaveToken) => {
    if (nextToken === token) return;
    setPublicDepositEstimate(null);
    if (mode === 'withdraw') {
      // Receive-asset changes leave the fxSAVE input unit unchanged.
      setToken(nextToken);
      setResumeReview(0);
      setReviewStage('input');
      setReviewRevision((revision) => revision + 1);
      return;
    }
    resetEarnContext(mode, nextToken, true);
  }, [mode, token, resetEarnContext]);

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
      // Keep a submitted hash and its result tied to the original wallet.
      // Preserve the old refs so Edit applies this reset on input.
      if (reviewStage === 'executing' || reviewStage === 'result') return;
      resetEarnContext();
    }
    previousWalletContextRef.current = context;
    if (currentAddress) lastConnectedWalletRef.current = currentAddress;
    if (wallet.chainId !== undefined) lastConnectedChainRef.current = wallet.chainId;
  }, [resetEarnContext, reviewStage, wallet.address, wallet.chainId]);

  useEffect(() => {
    savedSlippageRef.current = readSlippagePercent();
    setSlippage(String(savedSlippageRef.current));
  }, []);
  useEffect(() => {
    const onSettingsUpdated = (event: Event) => {
      if (event.type === 'storage' && (event as StorageEvent).key !== SETTINGS_KEY) return;
      const savedSlippage = readSlippagePercent();
      // A gas-only update must not replace the slippage of a resumed draft.
      // Explicit choices in this form also apply when the saved value is the
      // same, via TransactionSettings' controlled change callback.
      if (savedSlippage !== savedSlippageRef.current) setSlippage(String(savedSlippage));
      savedSlippageRef.current = savedSlippage;
    };
    window.addEventListener(SETTINGS_UPDATED_EVENT, onSettingsUpdated);
    window.addEventListener('storage', onSettingsUpdated);
    return () => { window.removeEventListener(SETTINGS_UPDATED_EVENT, onSettingsUpdated); window.removeEventListener('storage', onSettingsUpdated); };
  }, []);

  useEffect(() => {
    if (contextAppliedRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('fxDraft')) return;
    const nextMode = params.get('mode');
    const nextToken = params.get('token');
    const explicitMode = isEarnMode(nextMode) ? nextMode : null;
    if (explicitMode || isSaveToken(nextToken)) {
      resetEarnContext(explicitMode ?? 'deposit', isSaveToken(nextToken) ? nextToken : 'fxUSD');
    }
    contextAppliedRef.current = true;
    return () => { contextAppliedRef.current = false; };
  }, [resetEarnContext]);

  // History links carry only an opaque local draft id. Consume it once the
  // matching wallet is available, then remove it with replaceState so a
  // reload cannot repeatedly reapply an old form snapshot.
  useEffect(() => {
    if (reviewStage === 'executing' || reviewStage === 'result') return;
    if (typeof window === 'undefined' || !wallet.address || wallet.chainId !== 1) return;
    const draftId = signatureDraftIdFromSearch(window.location.search);
    if (!draftId || restoredDraftIdRef.current === draftId) return;
    const state = restoreEarnDraft(window.location.search, wallet.address);
    restoredDraftIdRef.current = draftId;
    if (!state) return;
    const restoredMode = state.mode;
    if (!isEarnMode(restoredMode)) return;
    setMode(restoredMode);
    if (isSaveToken(state.token)) setToken(state.token);
    if (typeof state.amount === 'string') setAmount(state.amount);
    if (typeof state.shares === 'string') setShares(state.shares);
    if (typeof state.instant === 'boolean') setInstant(state.instant);
    if (typeof state.slippage === 'string') setSlippage(state.slippage);
    setReviewStage('input');
    setReviewRevision((revision) => revision + 1);
    setResumeReview((revision) => revision + 1);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('fxDraft');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // History is optional in embedded/older webviews; restoration is still
      // complete when the URL cannot be rewritten.
    }
  }, [reviewStage, wallet.address, wallet.chainId]);

  const draftState = useMemo<SignatureDraftState>(() => ({
    mode,
    token,
    amount,
    shares,
    instant,
    slippage,
  }), [amount, instant, mode, shares, slippage, token]);


  useNavigationInputs({ page: 'earn', identity: `${wallet.address?.toLowerCase() ?? 'disconnected'}:${wallet.chainId ?? ''}`, ready: wallet.ready, stage: reviewStage, value: draftState, restore: (state) => {
    setMode(state.mode as EarnMode); setToken(state.token as SaveToken);
    setAmount(state.amount as string); setShares(state.shares as string);
    setInstant(state.instant as boolean); setSlippage(state.slippage as string);
  } });

  // APY is display-only data from the official f(x) feed. It is independent
  // from SDK reads and can never affect a transaction plan or review.
  useEffect(() => {
    let disposed = false;
    let inFlight: Promise<void> | null = null;
    let controller: AbortController | null = null;

    const cachedQuote = readFxSaveMarket();
    if (cachedQuote) {
      fxSaveApyRef.current = cachedQuote;
      setFxSaveApy(cachedQuote);
      setFxSaveApyStatus('ready');
    }

    const loadApy = (force = false): Promise<void> => {
      // Do not create network work for a hidden/offline tab. The recovery
      // events below provide one retry when the route becomes usable again.
      if (disposed || document.visibilityState !== 'visible' || !navigator.onLine) return Promise.resolve();
      if (inFlight) return inFlight;
      if (!shouldRefreshFxSaveApy(fxSaveApyRef.current, force)) return Promise.resolve();
      if (fxSaveApyRef.current && !fxSaveApyObservationIsCurrent(fxSaveApyRef.current)) {
        fxSaveApyRef.current = null;
        setFxSaveApy(null);
      }
      controller = new AbortController();
      if (!fxSaveApyRef.current) setFxSaveApyStatus('loading');
      const request = fetchFxSaveApy(controller.signal)
        .then((snapshot) => {
          if (disposed || controller?.signal.aborted) return;
          fxSaveApyRef.current = snapshot;
          saveFxSaveMarket(snapshot);
          setFxSaveApy(snapshot);
          setFxSaveApyStatus('ready');
        })
        .catch(() => {
          if (disposed || controller?.signal.aborted) return;
          setFxSaveApyStatus(fxSaveApyObservationIsCurrent(fxSaveApyRef.current) ? 'ready' : 'unavailable');
        })
        .finally(() => {
          if (inFlight === request) inFlight = null;
          controller = null;
        });
      inFlight = request;
      return request;
    };

    refreshApyRef.current = () => loadApy(true);
    loadApy();
    const marketRefresh = window.setInterval(loadApy, 60_000);
    const suspend = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) controller?.abort();
    };
    const recover = () => {
      suspend();
      loadApy();
    };
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('online', recover);
    window.addEventListener('offline', suspend);
    return () => {
      disposed = true;
      window.clearInterval(marketRefresh);
      controller?.abort();
      refreshApyRef.current = async () => undefined;
      document.removeEventListener('visibilitychange', recover);
      window.removeEventListener('online', recover);
      window.removeEventListener('offline', suspend);
    };
  }, []);

  useEffect(() => {
    if (!fxSaveApy) return;
    const expire = () => {
      if (fxSaveApyRef.current !== fxSaveApy) return;
      fxSaveApyRef.current = null;
      setFxSaveApy(null);
      setFxSaveApyStatus('unavailable');
    };
    if (!fxSaveApyObservationIsCurrent(fxSaveApy)) { expire(); return; }
    const timer = window.setTimeout(expire, Math.max(1, fxSaveApy.observedAt + FX_SAVE_APY_MAX_AGE_MS - Date.now()));
    return () => window.clearTimeout(timer);
  }, [fxSaveApy]);

  useEffect(() => { setDisplaySnapshot(readFxSaveConfig()); }, []);

  const publishConfig = useCallback((value: SaveConfig) => {
    const snapshot = { config: value, observedAt: Date.now() };
    setConfig(value);
    setDisplaySnapshot(snapshot);
    saveFxSaveConfig(snapshot);
  }, []);

  const load = useCallback(async (force = false) => {
    const request = readGuard.current.begin(force);
    if (request === null) return;
    const address = wallet.address;
    setLoading(true);
    setReadPending({ config: true, balance: Boolean(address), redeemStatus: Boolean(address) });
    setError('');
    const previous = dataRef.current?.walletAddress?.toLowerCase() === address?.toLowerCase() ? dataRef.current : null;
    let nextData: SaveData | null = address ? {
      walletAddress: address, balance: previous?.balance ?? null, redeemStatus: previous?.redeemStatus ?? null, claimable: null,
    } : null;
    dataRef.current = nextData;
    setData(nextData);
    if (!address) setReadWarnings(warnings => warnings.filter(item => item === 'vault configuration'));
    try {
      await withReadDeadline(assertConfiguredPublicClientChain(1));
      if (!readGuard.current.isCurrent(request)) return;
      const sdk = getFxReadFacade();
      const publish = async <T,>(key: keyof typeof readPending, warning: string, read: () => Promise<T>, apply: (value: T) => void) => {
        try {
          const value = await read();
          if (!readGuard.current.isCurrent(request)) return;
          apply(value);
          setReadWarnings(warnings => warnings.filter(item => item !== warning));
        } catch {
          if (!readGuard.current.isCurrent(request)) return;
          setReadWarnings(warnings => warnings.includes(warning) ? warnings : [...warnings, warning]);
        } finally {
          if (readGuard.current.isCurrent(request)) setReadPending(pending => ({ ...pending, [key]: false }));
        }
      };
      const reads = [publish('config', 'vault configuration', () => sdk.getFxSaveConfig({}), publishConfig)];
      if (address && nextData) {
        reads.push(publish('balance', 'balance', () => sdk.getFxSaveBalance({ userAddress: address }), value => {
          nextData = { ...nextData!, balance: value };
          dataRef.current = nextData;
          setData(dataRef.current);
        }));
        reads.push(publish('redeemStatus', 'redemption status', () => sdk.getFxSaveRedeemStatus({ userAddress: address }), value => {
          nextData = { ...nextData!, redeemStatus: value };
          dataRef.current = nextData;
          setData(dataRef.current);
        }));
      }
      await Promise.all(reads);
    } catch (cause) {
      if (!readGuard.current.isCurrent(request)) return;
      setError(userSafeError(cause, ''));
      // A failed chain guard means none of the account-scoped reads are
      // current. Keep any previous snapshot visible for context, but prevent
      // every planner from treating it as authorization for a new action.
      setReadWarnings(address ? ['vault configuration', 'balance', 'redemption status'] : ['vault configuration']);
    } finally {
      readGuard.current.finish(request);
      if (readGuard.current.isCurrent(request)) {
        setLoading(false);
        setReadPending({ config: false, balance: false, redeemStatus: false });
      }
    }
  }, [publishConfig, wallet.address]);

  useEffect(() => {
    const guard = readGuard.current;
    guard.invalidate();
    guard.activate();
    void load(true);
    return () => guard.invalidate();
  }, [load]);

  useEffect(() => {
    if (!displaySnapshot) return;
    const expire = () => {
      setDisplaySnapshot(null);
      void load(false);
    };
    const timer = window.setTimeout(expire, Math.max(0, displaySnapshot.observedAt + FX_SAVE_CONFIG_MAX_AGE_MS - Date.now()));
    return () => window.clearTimeout(timer);
  }, [displaySnapshot, load]);
  const displayConfig = displaySnapshot && fxSaveObservationIsCurrent(displaySnapshot.observedAt, Date.now(), FX_SAVE_CONFIG_MAX_AGE_MS)
    ? displaySnapshot.config : null;

  const walletDataBase = data?.walletAddress.toLowerCase() === wallet.address?.toLowerCase() ? data : null;
  const walletData = useMemo(() => walletDataBase
    ? { ...walletDataBase, claimable: claimableQuery.status === 'ready' ? claimableQuery.data : null }
    : null, [claimableQuery.data, claimableQuery.status, walletDataBase]);
  const activeReadWarnings = claimableQuery.status === 'unavailable' ? [...readWarnings, 'claim status'] : readWarnings;
  const claimable = walletData?.claimable;
  const hasWalletData = walletData !== null;
  const cooldownState = claimable ?? walletData?.redeemStatus;
  const hasCooldownState = cooldownState !== null && cooldownState !== undefined;
  const cooldownPending = Boolean(cooldownState?.hasPendingRedeem);
  const cooldownComplete = Boolean(cooldownState?.isCooldownComplete);
  const cooldownRedeemableAt = cooldownState?.redeemableAt ?? null;
  useEffect(() => {
    if (!hasWalletData || !hasCooldownState || cooldownComplete || !cooldownPending) return;
    const delay = cooldownRefreshDelayMs(cooldownRedeemableAt);
    if (delay === null) return;
    const refreshWhenForeground = () => {
      if (document.visibilityState === 'visible') void Promise.allSettled([load(false), refreshClaimable()]);
    };
    const timer = window.setTimeout(refreshWhenForeground, delay);
    window.addEventListener('focus', refreshWhenForeground);
    document.addEventListener('visibilitychange', refreshWhenForeground);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshWhenForeground);
      document.removeEventListener('visibilitychange', refreshWhenForeground);
    };
  }, [cooldownComplete, cooldownPending, cooldownRedeemableAt, hasCooldownState, hasWalletData, load, refreshClaimable]);

  const slippageIssue = token !== 'fxUSDBasePool' && (mode === 'deposit' || mode === 'withdraw' && instant)
    ? earnSlippageBlocker(Number(slippage), mode === 'deposit', MAX_FX_SLIPPAGE_PERCENT) : null;
  const planBuilder = useMemo(() => {
    if (!wallet.address || !walletData) return null;
    if (!config || readPending.config || readWarnings.includes('vault configuration') || slippageIssue) return null;
    if (mode === 'claim') {
      if (claimableQuery.status !== 'ready' || !claimAvailability(walletData?.claimable).canReview) return null;
      return () => planClaimWithPreview(
        () => planRedeem({ userAddress: wallet.address! }),
        () => getFxReadFacade().getFxSaveClaimable({ userAddress: wallet.address! }),
        wallet.address!,
      );
    }
    if (mode === 'deposit') {
      if (readPending.balance || readWarnings.includes('balance')) return null;
      const amountWei = parseAmount(amount, token === 'usdc' ? 'USDC' : token === 'fxUSDBasePool' ? 'fxUSDBasePool' : 'fxUSD');
      if (!amountWei) return null;
      const slippageValue = Number(slippage);
      return () => planDepositFxSave({
        userAddress: wallet.address!,
        tokenIn: token,
        amount: amountWei,
        ...(token === 'fxUSDBasePool' ? {} : { slippage: slippageValue }),
      });
    }
    const sharesWei = shares.toLowerCase() === 'all'
      ? walletData?.balance?.balanceWei ?? null
      : parseAmount(shares, 'fxSAVE');
    if (readPending.balance || readWarnings.includes('balance') || !sharesWei || !walletData?.balance || sharesWei > walletData.balance.balanceWei) return null;
    const slippageValue = Number(slippage);
    return () => planWithdrawFxSave({
      userAddress: wallet.address!,
      tokenOut: token,
      amount: sharesWei,
      instant: token === 'fxUSDBasePool' ? false : instant,
      slippage: instant && token !== 'fxUSDBasePool' ? slippageValue : undefined,
    });
  }, [amount, claimableQuery.status, config, instant, mode, readPending, readWarnings, shares, slippage, slippageIssue, token, wallet.address, walletData]);

  const claimState = claimAvailability(walletData?.claimable);
  const refreshEarn = useCallback(() => runRefreshAction([
    () => load(true), refreshBalances, refreshClaimable, refreshPrices, () => refreshApyRef.current(),
  ]), [load, refreshBalances, refreshClaimable, refreshPrices, runRefreshAction]);
  const reviewLabel = mode === 'claim' ? 'Review claim' : mode === 'withdraw' ? 'Review withdrawal' : 'Review deposit';
  // Deposit and withdrawal say what is missing; the exact share balance (not the
  // display-rounded one) decides whether a withdrawal fits.
  const reviewBlocker = !wallet.address || mode === 'claim' ? null
    : mode === 'deposit'
      ? amountBlocker(amount, token === 'usdc' ? 6 : 18, labelToken(token), saveBalances?.[token], { emptyLabel: 'Deposit' })
      : amountBlocker(shares, 18, 'fxSAVE', !readWarnings.includes('balance') && walletData?.balance ? { status: 'ready', amount: formatUnits(walletData.balance.balanceWei, 18) } : undefined, { allowAll: true, emptyLabel: 'Withdraw' });
  const missingActionReads = mode !== 'claim' && (readWarnings.includes('vault configuration') || readWarnings.includes('balance'));
  const operationLabel = mode === 'claim' ? 'Claim withdrawal' : mode === 'withdraw' ? 'Withdraw fxSAVE' : 'Deposit into fxSAVE';
  const warningTitle = activeReadWarnings.includes('balance') ? 'fxSAVE balance unavailable'
    : activeReadWarnings.includes('claim status') || activeReadWarnings.includes('redemption status') ? 'Withdrawal status unavailable'
      : 'Vault data unavailable';
  const readFailure = activeReadWarnings.length > 0 || Boolean(error) || fxSaveApyStatus === 'unavailable';
  const inputStage = isReviewInputStage(reviewStage);
  useEffect(() => {
    if (!viewEarningsRequested || !inputStage) return;
    const frame = window.requestAnimationFrame(() => {
      const summary = vaultOverviewRef.current;
      if (!summary) return;
      summary.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      summary.focus({ preventScroll: true });
      setViewEarningsRequested(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [inputStage, viewEarningsRequested]);

  // Editing an amount or switching the form should not rebuild the history plot.
  const historyChart = useMemo(() => <FxSaveHistory currentApy={<div className={presentation.quotedApy}>
    <MetricLabel minimalHelp label="Current APY" definition="fxSaveApy" />
    {fxSaveApy && fxSaveApyStatus === 'ready' ? <strong>{fxSaveApy.apy.toFixed(2)}%</strong>
      : <strong><MissingValue width="sm" status={fxSaveApyStatus === 'loading' ? 'loading' : 'unavailable'} label={fxSaveApyStatus === 'loading' ? 'Loading current vault APY' : 'Current vault APY unavailable'} /></strong>}
  </div>} />, [fxSaveApy, fxSaveApyStatus]);

  return (
    <AppShell>
      <ActionWorkspace className={presentation.workspace} density="compact">
        <PageHeading title="Earn" />
        <div className={presentation.vaultLayout} data-review={!inputStage || mode === 'claim'} data-claim-flow={mode === 'claim'}>
        {(inputStage || mode === 'claim') && <header className={presentation.vaultIdentity} data-claim-background={mode === 'claim'}>
          <TokenIcon symbol="fxSAVE" size={38} className={presentation.vaultMark} />
          <div className={presentation.titleRow}>
            <h2>fxSAVE</h2>
            <span className={presentation.vaultStandard}>ERC-4626 Vault</span>
            <div className={presentation.vaultTools}>
            <button type="button" disabled={loading || refreshAction.refreshing} onClick={() => void refreshEarn()} aria-label={readFailure ? 'Retry fxSAVE data' : 'Refresh fxSAVE state'} title={readFailure ? 'Retry fxSAVE data' : 'Refresh fxSAVE state'} className={presentation.refresh}>
              <RefreshCw size={16} aria-hidden="true" className={loading || refreshAction.refreshing ? 'animate-spin' : ''} />
            </button>
            {mode !== 'claim' && <TransactionSettings scope="fxSAVE" slippage={token !== 'fxUSDBasePool' && (mode === 'deposit' || instant)} slippagePercent={slippage} onSlippageChange={setSlippage} />}
            </div>
          </div>
          <div className={presentation.metadata}>
            <div className={presentation.contractLinks}>
              <VaultAddress />
              <a href={`https://etherscan.io/address/${FX_SAVE_TOKEN_ADDRESS}`} target="_blank" rel="noopener noreferrer"
                title="View fxSAVE vault contract on Etherscan" aria-label="View fxSAVE vault contract on Etherscan (opens in a new tab)"><ExternalLink size={13} aria-hidden="true" /></a>
            </div>
            <div className={presentation.vaultOrigin}>
              <span><ChainIcon chainId={1} size={14} />Ethereum</span>
              <span title="fxUSD/USDC Stability Pool"><TokenIcon symbol="fxUSD" size={14} />Stability Pool</span>
            </div>
          </div>
        </header>}
        {(inputStage || mode === 'claim') && <div ref={vaultOverviewRef} tabIndex={-1} role="region" aria-label="fxSAVE vault overview" className={presentation.summarySlot} data-claim-background={mode === 'claim'}>
          <SavingsSummary configLoading={readPending.config}
            config={displayConfig} fxSaveApy={fxSaveApy} fxSaveApyStatus={fxSaveApyStatus} onHistory={openHistory} />
        </div>}
        <div className={presentation.actionColumn}>
        <EarnClaimSheet mode={mode} stage={reviewStage} onClose={() => changeMode('withdraw')} triggerRef={claimTriggerRef}>
        <ProductSurface data-result-container className={presentation.panel} data-flow-stage={reviewStage} data-claim-flow={mode === 'claim'}>
          <ActionReview
            key={reviewRevision}
            surface="content"
            planBuilder={planBuilder}
            retryCheckInEditor={mode === 'claim' ? undefined : earnCheckFailure}
            retryUnavailableReads={missingActionReads && !readPending.config && !readPending.balance ? () => void load(true) : undefined}
            disabled={mode === 'claim' && Boolean(wallet.address) && !claimState.canReview}
            blocker={reviewBlocker ?? slippageIssue}
            label={reviewLabel}
            operationLabel={operationLabel}
            draftActionKey={mode === 'claim' ? 'earn:claim' : mode === 'withdraw' ? 'earn:withdraw' : 'earn:deposit'}
            draftResumePath="/earn"
            draftState={draftState}
            resumeReview={resumeReview}
            onStageChange={setReviewStage}
            onComplete={refreshEarn}
            onViewEarnings={() => setViewEarningsRequested(true)}
            savingsApy={fxSaveApy}
            savingsApyStatus={fxSaveApyStatus}
            editor={<>
              {mode !== 'claim' ? <div className={presentation.actionTabs}>
                <Segmented value={mode} onChange={changeMode} ariaLabel="fxSAVE action" options={[
                  { value: 'deposit', label: 'Deposit' }, { value: 'withdraw', label: 'Withdraw' },
                ]} />
              </div> : <div className={presentation.claimHeading}>
                <button type="button" onClick={() => changeMode('withdraw')} className={presentation.back}><ArrowLeft size={17} aria-hidden="true" />Back to fxSAVE</button>
                <h2>Withdrawal details</h2>
              </div>}
              <span role="status" className="sr-only">{wallet.address && (error || (activeReadWarnings.length ? warningTitle : loading ? 'Reading fxSAVE data' : ''))}</span>
              <EarnActionEditor mode={mode} token={token} onTokenChange={changeToken} amount={amount} onAmountChange={(value) => { setPublicDepositEstimate(null); setAmount(value); }}
                shares={shares} onSharesChange={setShares} instant={instant} onWithdrawalMethodChange={(method) => { setInstant(method === 'instant'); setToken(method === 'direct' ? 'fxUSDBasePool' : token === 'fxUSDBasePool' ? 'fxUSD' : token); }}
                config={activeReadWarnings.includes('vault configuration') ? null : displayConfig} walletData={walletData}
                estimateConfig={readPending.config || activeReadWarnings.includes('vault configuration') ? null : config}
                publicDepositEstimate={publicDepositEstimate?.key === publicEstimateKey && Date.now() - publicDepositEstimate.readAt < 30_000
                  ? publicDepositEstimate.shares : null}
                estimateLoading={token === 'fxUSDBasePool' ? readPending.config : failedEstimateKey !== publicEstimateKey && Boolean(parseAmount(amount, token === 'usdc' ? 'USDC' : 'fxUSD'))}
                claimLoading={claimableQuery.status === 'loading'} onRetryClaim={() => void refreshClaimable()}
                configLoading={readPending.config} onRetryConfig={() => void load(true)}
                onDeposit={() => changeMode('deposit')}
                balances={saveBalances} balanceStatus={saveBalanceStatus} balanceUnavailable={readWarnings.includes('balance')} />
            </>}
          />
        </ProductSurface>
        </EarnClaimSheet>
        {wallet.address && (inputStage || mode === 'claim') && <WithdrawalStatus data={walletData} readWarnings={activeReadWarnings}
          claimBackground={mode === 'claim'} onClaim={() => changeMode('claim')} claimTriggerRef={claimTriggerRef} />}
        </div>
        {inputStage && mode !== 'claim' && <div className={presentation.vaultInfo}>
          <div className={`${product.detailNav} ${presentation.detailNav}`} role="group" aria-label="Earn details">
            {detailViews.map(label => <button key={label} type="button" ref={label === 'Performance' ? historyTab : undefined}
              aria-pressed={detail === label} aria-controls="earn-details-content" onClick={event => {
                setDetail(label);
                revealDetailHeading(event.currentTarget);
              }}>{label}</button>)}
          </div>
          <div id="earn-details-content" className={presentation.detailStack}>
            <div id="earn-performance" hidden={detail !== 'Overview' && detail !== 'Performance'}>
              {historyChart}
            </div>
            {(detail === 'Overview' || detail === 'Configuration') &&
            <div className={presentation.termsCard}>
              <VaultDetails loading={readPending.config} config={displayConfig}
                retry={!readPending.config && readWarnings.includes('vault configuration') && (mode !== 'withdraw' || detail === 'Configuration') ? () => void load(true) : undefined} />
            </div>}
            {(detail === 'Overview' || detail === 'Activity') && <FxSaveActivity />}
          </div>
        </div>}
        </div>
      </ActionWorkspace>
    </AppShell>
  );
}

/** Keep the claim editor and its review in one mobile dialog. The shared sheet
 * context suppresses ActionReview's nested sheet, retaining one focus trap and
 * one Back stop as the stage changes. Desktop stays inline. */
function EarnClaimSheet({ mode, stage, children, onClose, triggerRef }: {
  mode: EarnMode; stage: ActionReviewStage; children: ReactNode; onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
}) {
  if (mode !== 'claim') return <>{children}</>;
  return <MobileFlowSheet title={isReviewInputStage(stage) ? 'Withdrawal details' : stage === 'result' ? 'Transaction details' : 'Review claim'}
    onClose={onClose} triggerRef={triggerRef} dismissible={stage !== 'planning' && stage !== 'executing'}>
    {children}
  </MobileFlowSheet>;
}

type SaveConfig = Awaited<ReturnType<ReturnType<typeof getFxReadFacade>['getFxSaveConfig']>>;
type SaveData = {
  walletAddress: string;
  balance: Awaited<ReturnType<ReturnType<typeof getFxReadFacade>['getFxSaveBalance']>> | null;
  redeemStatus: Awaited<ReturnType<ReturnType<typeof getFxReadFacade>['getFxSaveRedeemStatus']>> | null;
  claimable: Awaited<ReturnType<ReturnType<typeof getFxReadFacade>['getFxSaveClaimable']>> | null;
};

function SavingsSummary({ configLoading, config, fxSaveApy, fxSaveApyStatus, onHistory }: {
  configLoading: boolean;
  config: SaveConfig | null;
  fxSaveApy: FxSaveApyResponse | null; fxSaveApyStatus: 'loading' | 'ready' | 'unavailable'; onHistory: () => void;
}) {
  const currentApy = fxSaveApyStatus === 'ready' && fxSaveApyObservationIsCurrent(fxSaveApy) ? fxSaveApy : null;
  // The protocol's reported USD TVL and an fxSP spot valuation are different metrics.
  const tvlUsd = currentApy?.tvlUsd ?? null;
  return <div className={presentation.overview}>
    <div className={presentation.balanceTop}>
      <div className={presentation.rate}>
        <small><button type="button" onClick={onHistory} aria-label="View yield history" aria-controls="earn-performance">APY</button><InfoHelp label="APY" definition="fxSaveApy" minimal /></small>
        <strong>{currentApy
          ? <ValueOrSkeleton value={`${currentApy.apy.toFixed(2)}%`} width="sm" label="fxSAVE APY" />
          : <MissingValue width="sm" status={fxSaveApyStatus === 'loading' ? 'loading' : 'unavailable'} label={fxSaveApyStatus === 'loading' ? 'Loading fxSAVE APY' : 'fxSAVE APY unavailable'} />}</strong>
      </div>
      <div className={presentation.balanceCopy}>
        <p><MetricLabel minimalHelp label="Total Deposits" definition="vaultHoldings" /></p>
        <h2 title={tvlUsd !== null ? formatUsd(tvlUsd) : undefined}>{tvlUsd !== null
          ? formatVaultUsd(tvlUsd)
          : <MissingValue width="md" status={fxSaveApyStatus === 'loading' ? 'loading' : 'unavailable'} label={fxSaveApyStatus === 'loading' ? 'Loading total deposits in USD' : 'Total deposits in USD unavailable'} />}</h2>
      </div>
    </div>
    <dl className={presentation.supplyRow}>
      <dt>Total supply</dt>
      <dd>{config?.totalSupplyWei !== undefined
        ? `${formatDisplayAmount(config.totalSupplyWei, 18, 0)} fxSAVE` : <MissingValue width="xl" status={configLoading ? 'loading' : 'unavailable'} label={configLoading ? 'Loading total supply' : 'Total supply unavailable'} />}</dd>
    </dl>
  </div>;
}

function WithdrawalStatus({ data, claimBackground, readWarnings, onClaim, claimTriggerRef }: {
  data: SaveData | null; claimBackground: boolean; readWarnings: readonly string[]; onClaim: () => void;
  claimTriggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const claim = claimAvailability(data?.claimable);
  const redemption = data?.claimable ?? data?.redeemStatus;
  const hasPending = Boolean(data?.claimable?.hasPendingRedeem || data?.redeemStatus?.hasPendingRedeem);
  const claimUnavailable = readWarnings.includes('claim status') || readWarnings.includes('redemption status');
  const withdrawalTask = selectWalletTasks({ walletAddress: data?.walletAddress ?? '', transactions: [], claimable: claimUnavailable ? null : data?.claimable })
    .find((task) => task.kind === 'withdrawal');
  if (!hasPending) return null;
  return <div className={presentation.accountSlot} data-claim-background={claimBackground}>
    <div className={presentation.pendingTask}>
      {!claimUnavailable && claim.status === 'ready'
        ? <ReadyClaimBanner onClaim={onClaim} claimTriggerRef={claimTriggerRef} />
        : <StatusNotice title={withdrawalTask?.title ?? 'Withdrawal pending'}
          tone="neutral" action={<button ref={claimTriggerRef} type="button" onClick={onClaim}>View</button>}>
          {claimUnavailable ? <MissingValue width="lg" status="unavailable" label="Withdrawal status unavailable" /> : withdrawalTask?.detail ?? (redemption?.redeemableAt ? `Available ${formatTimestamp(redemption.redeemableAt)}` : 'Waiting for the configured cooldown.')}
        </StatusNotice>}
    </div>
  </div>;
}

/** Only rendered from a fresh, wallet-scoped claimable result. Keep the action
 * prominent without repeating the explanation already in the claim sheet. */
function ReadyClaimBanner({ onClaim, claimTriggerRef }: {
  onClaim: () => void; claimTriggerRef: RefObject<HTMLButtonElement | null>;
}) {
  return <div className={presentation.readyClaim} role="status">
    <span><Check size={17} aria-hidden="true" /><strong>Ready to claim</strong></span>
    <button ref={claimTriggerRef} type="button" onClick={onClaim}>Review claim</button>
  </div>;
}

function VaultTermsRetry({ label, onRetry }: { label: string; onRetry: () => void }) {
  return <button type="button" className={presentation.refresh} title={label} aria-label={label} onClick={onRetry}>
    <RefreshCw size={15} aria-hidden="true" />
  </button>;
}

function EarnActionEditor({ mode, token, onTokenChange, amount, onAmountChange, shares, onSharesChange, instant, onWithdrawalMethodChange,
  config, estimateConfig, publicDepositEstimate, estimateLoading, claimLoading, onRetryClaim, configLoading, onRetryConfig, onDeposit, walletData, balances, balanceStatus, balanceUnavailable,
}: {
  mode: EarnMode; token: SaveToken; onTokenChange: (value: SaveToken) => void; amount: string; onAmountChange: (value: string) => void;
  shares: string; onSharesChange: (value: string) => void; instant: boolean; onWithdrawalMethodChange: (value: 'cooldown' | 'instant' | 'direct') => void;
  config: SaveConfig | null; estimateConfig: SaveConfig | null; publicDepositEstimate: bigint | null; onDeposit: () => void; walletData?: SaveData | null;
  estimateLoading: boolean; claimLoading: boolean; onRetryClaim: () => void;
  configLoading: boolean; onRetryConfig: () => void;
  balances?: TokenBalanceMap; balanceStatus?: 'loading' | 'ready' | 'unavailable' | 'disconnected'; balanceUnavailable: boolean;
}) {
  const disconnected = { status: 'disconnected' as const };
  const amountBalance = walletData ? balances?.[token] ?? { status: balanceStatus ?? 'loading' as const } : disconnected;
  // The exact share balance: the field rounds its own figure down, and its
  // presets and over-balance check must agree with the review's exact limit.
  const shareBalance = !walletData ? disconnected : balanceUnavailable ? { status: 'unavailable' as const }
    : walletData.balance ? { status: 'ready' as const, amount: formatUnits(walletData.balance.balanceWei, 18) } : { status: 'loading' as const };
  const directEstimate = directFxSaveEstimate(mode, token, amount, shares, estimateConfig, balanceUnavailable ? undefined : walletData?.balance?.balanceWei);
  const depositEstimate = token === 'fxUSDBasePool' ? directEstimate : publicDepositEstimate;
  const zeroExternalBalance = mode === 'deposit' && amountBalance.status === 'ready'
    && typeof amountBalance.amount === 'string' && /^0+(?:\.0+)?$/.test(amountBalance.amount);
  const zeroShareBalance = mode === 'withdraw' && shareBalance.status === 'ready'
    && typeof shareBalance.amount === 'string' && /^0+(?:\.0+)?$/.test(shareBalance.amount);
  const direct = token === 'fxUSDBasePool';
  const picker = <TokenSelect compact labelUsdEstimates label={mode === 'deposit' ? 'Asset' : 'Receive'} value={token}
    options={mode === 'deposit' ? ['fxUSD', 'usdc', 'fxUSDBasePool'] as const : ['fxUSD', 'usdc'] as const} onChange={onTokenChange} balances={balances} balanceStatus={walletData ? balanceStatus : 'disconnected'} />;
  return <div className={presentation.editor} data-mode={mode}>
    {mode === 'deposit' && <>
      <AmountField referenceStyle label="Amount" labelContent="Deposit" symbol={labelToken(token)} value={amount} onChange={onAmountChange}
        compact maxDecimals={token === 'usdc' ? 6 : 18} balanceState={amountBalance} tokenSelector={picker} />
      {zeroExternalBalance && <p className={presentation.fundingGuide}>
        <Link href="/qr">Receive assets on Ethereum</Link> or choose an asset with a balance.
      </p>}
      <section className={presentation.outcome} aria-label="Deposit outcome">
        {depositEstimate != null ?
        <EstimateRow label="Estimated fxSAVE received" amount={depositEstimate} symbol="fxSAVE"
          note={token === 'fxUSDBasePool' ? 'Based on current vault assets and share supply.' : undefined} />
        : <div className={presentation.outcomeRow}><span><TokenIcon symbol="fxSAVE" size={15} />Estimated fxSAVE received</span>
          <strong>{amount ? <MissingValue width="lg" status={estimateLoading ? 'loading' : 'unavailable'} label={estimateLoading ? 'Loading deposit estimate' : 'Deposit estimate unavailable'} /> : '0 fxSAVE'}</strong></div>}
      </section>
    </>}
    {mode === 'withdraw' && <>
      <AmountField referenceStyle label="Amount" labelContent="Withdraw" symbol="fxSAVE" value={shares} onChange={onSharesChange}
        compact balanceState={shareBalance} allowAll maxDecimals={18} />
      {zeroShareBalance && <p className={presentation.fundingGuide}><button type="button" onClick={onDeposit}>Switch to Deposit</button> to use fxUSD, USDC, or fxSP.</p>}
      <section className={presentation.outcome} aria-label="Withdrawal outcome">
        <div className={presentation.withdrawOptions}>
          <ChoiceCards value={direct ? 'direct' : instant ? 'instant' : 'cooldown'}
            onChange={(value) => onWithdrawalMethodChange(value as 'cooldown' | 'instant' | 'direct')} label="Withdrawal method" options={[
              { value: 'cooldown', label: 'After cooldown', description: config ? formatCooldown(config.cooldownPeriodSeconds) : <MissingValue width="xs" status={configLoading ? 'loading' : 'unavailable'} label={configLoading ? 'Loading cooldown' : 'Cooldown unavailable'} /> },
              { value: 'instant', label: 'Instant', description: config ? `${formatRatio(config.instantRedeemFeeRatio)} fee` : <MissingValue width="sm" status={configLoading ? 'loading' : 'unavailable'} label={configLoading ? 'Loading instant fee' : 'Instant fee unavailable'} /> },
              { value: 'direct', label: 'fxSP', description: 'Direct' },
            ]} />
          {!config && !configLoading && <VaultTermsRetry label="Retry vault terms" onRetry={onRetryConfig} />}
        </div>
        <div className={presentation.withdrawResult}>
          {direct ? <EstimateRow label="Estimated fxSP received" amount={directEstimate} symbol="fxSP" loading={configLoading} note="Based on current vault assets and share supply." />
            : instant ? <>
              <div className={presentation.receiveRow}><span>Receive asset</span>{picker}</div>
              <div className={presentation.outcomeRow}><span>Estimated payout</span><strong>{shares ? 'Quoted at review' : `0 ${labelToken(token)}`}</strong></div>
            </> : <div className={presentation.outcomeRow}><span>Claim assets</span><strong>fxUSD / USDC</strong></div>}
          <div className={presentation.outcomeRow}><span>Settlement</span><strong>{direct ? 'No cooldown or claim' : instant ? 'On confirmation' : 'Claim after cooldown'}</strong></div>
        </div>
      </section>
    </>}
    {mode === 'claim' && (walletData ? <ClaimState data={walletData} loading={claimLoading} retry={onRetryClaim} /> : <p className={presentation.helper}>Connect the requesting wallet to view its withdrawal.</p>)}
  </div>;
}

function directFxSaveEstimate(
  mode: EarnMode,
  token: SaveToken,
  amount: string,
  shares: string,
  config: SaveConfig | null,
  walletShareBalance?: bigint,
): bigint | undefined {
  if (!config || config.totalAssetsWei <= 0n || config.totalSupplyWei <= 0n) return undefined;
  if (mode === 'deposit' && token === 'fxUSDBasePool') {
    const depositWei = parseAmount(amount, 'fxUSDBasePool');
    return depositWei && depositWei > 0n
      ? depositWei * config.totalSupplyWei / config.totalAssetsWei
      : undefined;
  }
  if (mode === 'withdraw' && token === 'fxUSDBasePool') {
    const sharesWei = shares.toLowerCase() === 'all' ? walletShareBalance : parseAmount(shares, 'fxSAVE');
    return sharesWei && sharesWei > 0n
      ? sharesWei * config.totalAssetsWei / config.totalSupplyWei
      : undefined;
  }
  return undefined;
}

function VaultAmount({ value, symbol, decimals = 18 }: { value: bigint; symbol: string; decimals?: number }) {
  const { usd, showUsd, toggle } = useAmountInUnit(formatUnits(value, decimals), symbol);
  const token = `${formatDisplayAmount(value, decimals, decimals)} ${symbol}`;
  if (usd === null) return <>{token}</>;
  const dollars = <span title="Estimated USD value"><span className="sr-only">Estimated USD value </span>{formatUsd(usd)}</span>;
  return <>
    <span data-amount-unit={showUsd ? 'usd' : 'token'}>{showUsd ? dollars : token}</span>
    <small className={amountStyles.besideCounterpart} data-usd-state="estimate">
      <UnitSwap toUsd={!showUsd} onToggle={toggle} className={amountStyles.unitSwapInline}>{showUsd ? token : dollars}</UnitSwap>
    </small>
  </>;
}

function EstimateRow({ label, amount, symbol, note, loading }: { label: string; amount?: bigint; loading?: boolean; symbol: 'fxSP' | 'fxSAVE'; note?: string }) {
  return <div className={presentation.estimateRow}>
    <div><span><TokenIcon symbol={symbol} size={15} /><MetricLabel minimalHelp label={label} help={note} /></span>
      <strong>{amount !== undefined ? <VaultAmount value={amount} symbol={symbol} /> : <MissingValue width="lg" status={loading ? 'loading' : 'unavailable'} label={label + (loading ? ' loading' : ' unavailable')} />}</strong></div>
  </div>;
}

function ClaimState({ data, loading, retry }: { data: SaveData; loading: boolean; retry: () => void }) {
  const state = claimAvailability(data.claimable);
  if (state.status === 'unavailable') return <section className={presentation.claimState} aria-label="Withdrawal details"><div className={presentation.cardTitle}><h3>Claim status</h3>
    {!loading && <VaultTermsRetry label="Retry claim status" onRetry={retry} />}</div><MissingValue width="lg" status={loading ? 'loading' : 'unavailable'} label={loading ? 'Loading claim status' : 'Claim status unavailable'} /></section>;
  if (state.status === 'empty') return <StatusNotice tone="neutral" title="No withdrawal queued">{state.message}</StatusNotice>;
  // Only the wallet-scoped, fresh claimable read can supply this card. A
  // redeem-status fallback must not imply the claim is ready or expose a
  // previous wallet's amounts. Pending shares are fxSP, not fxSAVE.
  const pending = data.claimable!.pendingSharesWei;
  const preview = data.claimable?.previewReceive;
  const redeemableAt = data.claimable?.redeemableAt;
  const ready = state.status === 'ready';
  return <section className={presentation.claimState} aria-label="Withdrawal details" data-claim-status={state.status}>
    <div className={presentation.claimResultHeading}>
      <span className={presentation.claimResultIcon}><Check size={23} aria-hidden="true" /></span>
      <div className={presentation.claimResultCopy}>
        <h3>{ready ? 'Withdrawal ready' : 'Withdrawal queued'}</h3>
        {ready ? <p>Your queued redemption can now be claimed.</p>
          : <p className={presentation.claimProduct}><TokenIcon symbol="fxSAVE" size={14} />fxSAVE<span aria-hidden="true">·</span><ChainIcon chainId={1} size={14} />Ethereum</p>}
      </div>
    </div>
    <dl className={presentation.claimRows}>
      <div><dt>Amount queued</dt><dd><VaultAmount value={pending} symbol="fxSP" /></dd></div>
      {ready && <div><dt>Claimable assets</dt><dd>fxUSD / USDC</dd></div>}
      <div><dt>Claim status</dt><dd className={ready ? presentation.claimReady : undefined}>{ready ? 'Ready to claim' : 'Waiting'}</dd></div>
      {!ready && redeemableAt ? <div><dt>Available to claim</dt><dd>{formatTimestamp(redeemableAt)}</dd></div> : null}
      {/* The live preview is display-only. Never present it as a minimum or receipt. */}
      {preview && <>
        <div className={presentation.claimPreviewStart}><dt>Estimated fxUSD payout</dt><dd><VaultAmount value={preview.amountYieldOutWei} symbol="fxUSD" /></dd></div>
        <div><dt>Estimated USDC payout</dt><dd><VaultAmount value={preview.amountStableOutWei} symbol="USDC" decimals={6} /></dd></div>
      </>}
    </dl>
    <p className={presentation.claimCaveat}>
      {!ready && <>No payout yet. </>}
      {preview ? 'A fresh read is required before review. ' : 'Claimable amounts require fresh contract reads before review. '}
      {!ready && !redeemableAt && <>Waiting for the configured cooldown. </>}
      Final amounts may change.
    </p>
  </section>;
}

function VaultDetails({ config, loading, retry }: { config: SaveConfig | null; loading: boolean; retry?: () => void }) {
  const missing = (label: string, width: 'sm' | 'md' | 'lg' | 'xl') => <MissingValue width={width} status={loading ? 'loading' : 'unavailable'} label={label + (loading ? ' loading' : ' unavailable')} />;
  const amount = (wei: bigint, unit: 'fxSP' | 'fxSAVE') => <span title={`${formatUnits(wei, 18)} ${unit}`}>{formatDisplayAmount(wei, 18, 18)} <small>{unit}</small></span>;
  const rateWei = config && config.totalSupplyWei > 0n ? config.totalAssetsWei * 10n ** 18n / config.totalSupplyWei : null;
  const rate = !config || rateWei === null ? null : rateWei === 0n && config.totalAssetsWei > 0n
    ? '< 0.000000000000000001' : `≈ ${formatDisplayAmount(rateWei, 18, 18)}`;
  return <section aria-label="Vault details & transparency">
    <header className={presentation.cardTitle}><h3>Vault Configuration</h3>
      <div className={presentation.termsActions}>
        {retry && <VaultTermsRetry label="Retry vault configuration" onRetry={retry} />}
        <a href={`https://etherscan.io/address/${FX_SAVE_TOKEN_ADDRESS}`} target="_blank" rel="noopener noreferrer"
          aria-label="View fxSAVE vault contract on Etherscan (opens in a new tab)">Etherscan <ExternalLink size={12} aria-hidden="true" /></a>
      </div>
    </header>
    <div className={presentation.configGroups}>
      <MetricRows label="Vault Configuration" rows={[
        { label: 'Vault Contract', value: <VaultAddress /> },
        { label: 'Exchange Rate', value: rate !== null ? <span>1 fxSAVE <span className={presentation.rateQuote}>{rate} <small>fxSP</small></span></span> : missing('Exchange Rate', 'xl') },
        { label: 'Total vault assets', value: config ? amount(config.totalAssetsWei, 'fxSP') : missing('Total vault assets', 'lg') },
        { label: 'Total Supply', value: config ? amount(config.totalSupplyWei, 'fxSAVE') : missing('Total Supply', 'lg') },
      ]} />
      <MetricRows label="Vault parameters" rows={[
        { label: 'Batch Deposit Threshold', value: config ? amount(config.threshold, 'fxSP') : missing('Batch Deposit Threshold', 'lg') },
        { label: 'Performance fee', value: config ? <span className={config.expenseRatio === 0n ? presentation.zeroFee : undefined}>{formatVaultRatio(config.expenseRatio)}</span> : missing('Performance fee', 'sm') },
        { label: 'Harvester bounty', value: config ? formatVaultRatio(config.harvesterRatio) : missing('Harvester bounty', 'sm') },
      ]} />
      <MetricRows label="Withdrawal terms" rows={[
        { label: 'Queued Withdrawal Cooldown', value: config ? formatCooldown(config.cooldownPeriodSeconds) : missing('Queued Withdrawal Cooldown', 'sm') },
        { label: 'Instant Withdrawal Fee', value: config ? `${formatDisplayAmount(config.instantRedeemFeeRatio, 16, 16)}%` : missing('Instant Withdrawal Fee', 'sm') },
      ]} />
    </div>
    <VaultRiskNotice />
  </section>;
}

function formatVaultUsd(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);
}

function formatDisplayAmount(value: bigint | undefined, decimals = 18, digits = 5): string {
  const formatted = formatAmount(value, decimals, digits);
  if (formatted === '—') return formatted;
  const [integer, fraction] = formatted.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction ? `${grouped}.${fraction}` : grouped;
}
/** The base pool's instant fee ratio has 1e18 precision. */
function formatRatio(value: bigint): string { return `${formatDisplayAmount(value, 16)}%`; }
/** fxSAVE's own expense and harvester ratios have 1e9 precision (a 0.01% bounty reads 100000). */
function formatVaultRatio(value: bigint): string { return `${formatDisplayAmount(value, 7, 7)}%`; }
function formatCooldown(seconds: bigint): string {
  if (seconds % 3600n === 0n) return `${seconds / 3600n}h`;
  if (seconds % 60n === 0n) return `${seconds / 60n}m`;
  return `${seconds}s`;
}
function formatTimestamp(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp * 1000));
}
