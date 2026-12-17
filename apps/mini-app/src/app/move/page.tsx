'use client';

import { useSearchParams } from 'next/navigation';
import { useNavigationInputs } from '@/lib/useNavigationInputs';

import { MetricLabel, InfoHelp } from '@/components/InfoHelp';
import { UnitSwap, useAmountInUnit } from '@/components/review/AmountUsd';
import { formatUsd } from '@/lib/prices';
import presentationStyles from '@/components/review/ActionReviewPresentation.module.css';
import { createPortal } from 'react-dom';
import { readableReviewAmount } from '@/components/review/reviewHierarchy';
import { decimalToUnits, formatBalanceDecimal, groupDigits } from '@/lib/amount';
import { compactAddress } from '@/lib/addressPresentation';
import { useVerifiedWalletName } from '@/components/AccountControls';
import { isReviewInputStage } from '@/components/review/actionReviewTypes';

import { Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import { AlertTriangle, ChevronDown, Code2, Pencil, UserRound, X } from 'lucide-react';
import { formatUnits, isAddress, type Address } from 'viem';
import { amountBlocker } from '@/lib/formBlockers';
import { TransactionSettings } from '@/components/TransactionSettings';
import { AppShell, Card } from '@/components/ui';
import { PageHeading } from '@/components/ProductUI';
import { MissingValue } from '@/components/MissingValue';
import { ActionWorkspace } from '@/components/ProductLayout';
import { ActionReview, type ActionReviewStage } from '@/components/ActionReview';
import type { TokenBalanceView } from '@/components/ProtocolForm';
import { useMoveBalances } from '@/components/WalletDataProvider';
import {
  asFxSdkRpcTransport,
  assertAddress,
  assertBridgeActionTarget,
  advancedBridgePolicy,
  assertChecksummedAddress,
  assertPublicClientChain,
  bridgeDeliveryLowerBound,
  getBridgeApprovalAllowance,
  getFxReadFacade,
  withReadDeadline,
  getPublicClient,
  planBridgeRoute,
  resolveBridgeApprovalTokenAddress,
  resolveBridgeTokenAddress,
  requireRpcUrl,
  restoreSignatureRequiredDraftFromSearch,
  validateAdvancedBridgeContracts,
  type BridgeRouteQuote,
  type FxChainId,
  type PlannedRoute,
} from '@/lib/fx';
import { CANONICAL_MOVE_ASSETS, type CanonicalMoveAsset as BridgeAsset } from '@/lib/moveBalances';
import { configuredRpcUrls } from '@/lib/fx/config';
import { getRpcTransport } from '@/lib/fx/clients';
import { BRIDGE_PREVIEW_TTL, fetchBridgePreview, fetchCanonicalBridgeEstimate, isFreshBridgePreview, readBridgeReceiptEstimate, type BridgePreview } from '@/lib/fx/bridgePreview';
import { usePrivyWallet } from '@/lib/wallet';
import { resetTransactionAmounts } from '@/lib/transactionState';
import TokenIcon, { ChainIcon } from '@/components/TokenIcon';
import styles from '@/components/FlowWorkspace.module.css';
import { MoveAmountField } from './MoveAmountField';
import moveStyles from './Move.module.css';

const ERC20_BALANCE_ABI = [{
  type: 'function',
  name: 'balanceOf',
  stateMutability: 'view',
  inputs: [{ name: 'account', type: 'address' }],
  outputs: [{ name: '', type: 'uint256' }],
}] as const;
const ERC20_DECIMALS_ABI = [{
  type: 'function',
  name: 'decimals',
  stateMutability: 'view',
  inputs: [],
  outputs: [{ name: '', type: 'uint8' }],
}] as const;
const OFT_TOKEN_ABI = [{
  type: 'function',
  name: 'token',
  stateMutability: 'view',
  inputs: [],
  outputs: [{ name: '', type: 'address' }],
}] as const;

type Direction = 'ethereum_to_base' | 'base_to_ethereum';
// Kept in draft compatibility so old signature-required links remain safe;
// the user-facing bridge starts with canonical routes and exposes Advanced OFT
// only after the explicit expert disclosure is opened.
type BridgeMode = 'canonical' | 'advanced';

const MOVE_DRAFT_ACTION_KEYS = {
  ethereum_to_base: {
    canonical: { fxUSD: 'move:ethereum_to_base:canonical:fxUSD', fxSAVE: 'move:ethereum_to_base:canonical:fxSAVE' },
    advanced: { fxUSD: 'move:ethereum_to_base:advanced:fxUSD', fxSAVE: 'move:ethereum_to_base:advanced:fxSAVE' },
  },
  base_to_ethereum: {
    canonical: { fxUSD: 'move:base_to_ethereum:canonical:fxUSD', fxSAVE: 'move:base_to_ethereum:canonical:fxSAVE' },
    advanced: { fxUSD: 'move:base_to_ethereum:advanced:fxUSD', fxSAVE: 'move:base_to_ethereum:advanced:fxSAVE' },
  },
} as const;

type MoveDraftState = {
  direction: Direction;
  mode: BridgeMode;
  token: BridgeAsset;
  amount: string;
  sourceOft: string;
  destinationOft: string;
  approvalToken: string;
  recipientInput: string;
  customRecipient: boolean;
};

const MOVE_DRAFT_CANDIDATES: readonly MoveDraftState[] = (Object.keys(MOVE_DRAFT_ACTION_KEYS) as Direction[]).flatMap((direction) => (
  (Object.keys(MOVE_DRAFT_ACTION_KEYS[direction]) as BridgeMode[]).flatMap((mode) => (
    (Object.keys(MOVE_DRAFT_ACTION_KEYS[direction][mode]) as BridgeAsset[]).map((token) => ({
      direction,
      mode,
      token,
      amount: '',
      sourceOft: '',
      destinationOft: '',
      approvalToken: '',
      recipientInput: '',
      customRecipient: false,
    }))
  ))
));

function moveDraftActionKey(direction: Direction, mode: BridgeMode, token: BridgeAsset): string {
  return MOVE_DRAFT_ACTION_KEYS[direction][mode][token];
}

function draftString(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.length <= 512 ? value : fallback;
}

function draftEnum<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  return typeof value === 'string' && (values as readonly string[]).includes(value) ? value as T : fallback;
}

function draftBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function validRecipient(address: string) {
  return isAddress(address) && !/^0x0{40}$/i.test(address);
}

function ReceiveAmountPlaceholder({ amount, loading }: { amount: string; loading: boolean }) {
  const empty = amount.trim() === '' || /^(?:0+(?:\.0*)?|\.0+)$/.test(amount.trim());
  return <strong className={moveStyles.receiveAmount} data-empty={empty || undefined} aria-hidden={empty || undefined}>
    {empty ? '0.00' : <MissingValue width="lg" announce={loading} status={loading ? 'loading' : 'unavailable'} label={loading ? 'Loading receive amount' : 'Receive amount unavailable'} />}
  </strong>;
}

/** Observe App Router query changes without suspending the static editor. */
function MoveLinkContext({ apply }: { apply: (params: URLSearchParams) => void }) {
  const search = useSearchParams().toString();
  const applyRef = useRef(apply);
  // The same-URL link handler needs the current draft. Updating the handler
  // must not replay the route parameters when the user edits that draft.
  useLayoutEffect(() => { applyRef.current = apply; }, [apply]);
  useEffect(() => {
    applyRef.current(new URLSearchParams(search));
    // Next may reuse both the page and its search params for an identical href.
    // The user could have changed the picker since that URL was first opened.
    function repeatLink(event: MouseEvent) {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!link || link.target && link.target !== '_self' || link.hasAttribute('download')) return;
      const target = new URL(link.href);
      if (target.origin === location.origin && target.pathname.replace(/\/$/, '') === '/move'
          && target.pathname.replace(/\/$/, '') === location.pathname.replace(/\/$/, '') && target.search === location.search) {
        applyRef.current(target.searchParams);
      }
    }
    document.addEventListener('click', repeatLink, true);
    return () => document.removeEventListener('click', repeatLink, true);
  }, [search]);
  return null;
}

export default function MovePage() {
  const wallet = usePrivyWallet();
  const [direction, setDirection] = useState<Direction>('ethereum_to_base');
  const [mode, setMode] = useState<BridgeMode>('canonical');
  const [token, setToken] = useState<BridgeAsset>('fxUSD');
  const [amount, setAmount] = useState('');
  const [sourceOft, setSourceOft] = useState('');
  const [destinationOft, setDestinationOft] = useState('');
  const [approvalToken, setApprovalToken] = useState('');
  const [savedRecipient, setSavedRecipient] = useState<string | null>(null);
  const [recipientDraft, setRecipientDraft] = useState<string | null>(null);
  const recipientInput = recipientDraft ?? savedRecipient ?? '';
  const customRecipient = recipientDraft !== null || savedRecipient !== null;
  const [reviewRevision, setReviewRevision] = useState(0);
  const [resumeReview, setResumeReview] = useState(0);
  const [reviewStage, setReviewStage] = useState<ActionReviewStage>('input');
  const [advancedBalance, setAdvancedBalance] = useState<TokenBalanceView | undefined>(undefined);
  const [previewState, setPreviewState] = useState<{ key: string; status: 'loading' | 'ready' | 'unavailable' | 'expired'; data?: BridgePreview }>();
  const previousWalletContextRef = useRef<string | null>(null);
  // A review-rail connection is part of the current move action. Do not
  // clear its amount/recipient while the first wallet is hydrating; changes
  // after a wallet is selected still invalidate the wallet-scoped form.
  const lastConnectedWalletRef = useRef<string | null>(null);
  const lastConnectedChainRef = useRef<number | undefined>(undefined);

  const sourceChainId: FxChainId = direction === 'ethereum_to_base' ? 1 : 8453;
  const destinationChainId: FxChainId = direction === 'ethereum_to_base' ? 8453 : 1;
  const sourceName = sourceChainId === 1 ? 'Ethereum' : 'Base';
  const destinationName = destinationChainId === 1 ? 'Ethereum' : 'Base';
  const advanced = mode === 'advanced';
  // Canonical and custom OFTs use exact 18-decimal quantities.
  const amountWei = decimalToUnits(amount, 18);
  const recipientValue = customRecipient ? recipientInput.trim() : wallet.address || '';
  const recipientError = customRecipient && recipientValue && !validRecipient(recipientValue)
    ? 'Enter a valid, non-zero destination address.' : undefined;
  const externalRecipient = customRecipient && Boolean(recipientValue) && !recipientError
    && recipientValue.toLowerCase() !== wallet.address?.toLowerCase();
  const previewRecipientKey = customRecipient ? recipientInput.trim().toLowerCase() : wallet.address?.toLowerCase() ?? 'disconnected-default';
  const previewKey = `${wallet.address?.toLowerCase() ?? 'disconnected'}:${sourceChainId}:${destinationChainId}:${token}:${amountWei}:${previewRecipientKey}:${advanced}`;
  const recipientCanEstimate = customRecipient
    ? Boolean(recipientInput.trim() && !recipientError)
    : !wallet.address || validRecipient(wallet.address);
  const canEstimate = amountWei !== null && !advanced && recipientCanEstimate;
  const currentQuote = canEstimate && previewState?.key === previewKey ? previewState : undefined;
  const preview = currentQuote?.status === 'ready' && isFreshBridgePreview(currentQuote.data) ? currentQuote.data : undefined;
  const previewStatus = currentQuote?.status;
  const quotePending = canEstimate && (previewStatus === undefined || previewStatus === 'loading');
  const receiveFigure = preview?.estimatedReceived !== undefined
    ? readableReviewAmount(formatUnits(preview.estimatedReceived, 18)) : undefined;
  const receiveDisplay = receiveFigure ? groupDigits(receiveFigure.value) : '';
  const received = preview?.estimatedReceived !== undefined ? formatUnits(preview.estimatedReceived, 18) : undefined;
  const receiveUnit = useAmountInUnit(received, advanced ? 'OFT' : token);
  const receiveUsd = receiveUnit.usd === null ? null : formatUsd(receiveUnit.usd);
  const receiveNumber = receiveUnit.showUsd ? receiveUsd! : receiveDisplay;
  const receiveLabel = externalRecipient ? 'Estimated amount for recipient' : 'Estimated amount you receive';
  const nativeShortfall = preview?.nativeBalance !== undefined && preview.nativeBalance < preview.nativeFee + (preview.sourceGas ?? 0n);
  const previewNotice = nativeShortfall
    ? preview?.sourceGas === undefined
      ? `Add ETH on ${sourceName} to cover the bridge fee. You’ll also need ETH for gas.`
      : `Add ETH on ${sourceName} to cover the bridge fee and estimated gas.`
    : null;
  useEffect(() => {
    if (!canEstimate || reviewStage !== 'input') {
      setPreviewState(undefined);
      return;
    }
    const quoteAmount = amountWei;
    const estimateRecipient = customRecipient ? recipientInput.trim() : wallet.address;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout>;
    let latest: BridgePreview | undefined;
    let hidden = document.hidden;
    let retryAvailable = true;
    let healthyQuote = false;

    function invalidate(status: 'expired' | 'unavailable', normalExpiry = false) {
      ++generation;
      clearTimeout(timer);
      latest = undefined;
      setPreviewState({ key: previewKey, status: normalExpiry ? 'loading' : status });
      if (!document.hidden && (normalExpiry || retryAvailable)) {
        if (!normalExpiry) retryAvailable = false;
        timer = setTimeout(read, normalExpiry ? 0 : 3_000);
      }
    }
    function scheduleExpiry(data: BridgePreview) {
      clearTimeout(timer);
      timer = setTimeout(() => invalidate('expired', healthyQuote), Math.max(0, data.readAt + BRIDGE_PREVIEW_TTL - Date.now()));
    }
    function read() {
      if (document.hidden) return;
      const id = ++generation;
      // Keep an outstanding failure quiet while its background retry is pending.
      setPreviewState(current => current?.key === previewKey && (current.status === 'unavailable' || current.status === 'expired')
        ? current : { key: previewKey, status: 'loading' });
      const publish = (data: BridgePreview) => {
        if (id !== generation) return;
        if (!isFreshBridgePreview(data)) { invalidate('expired'); return; }
        if (latest?.readAt !== data.readAt) {
          // A read with less than half its TTL left may still be displayed,
          // but cannot replenish the retry budget on a slow or stale RPC.
          healthyQuote = Date.now() - data.readAt <= BRIDGE_PREVIEW_TTL / 2;
          if (healthyQuote) retryAvailable = true;
        }
        latest = latest?.readAt === data.readAt ? { ...latest, ...data } : data;
        setPreviewState({ key: previewKey, status: 'ready', data: latest });
        scheduleExpiry(latest);
      };
      const request = wallet.address
        ? fetchBridgePreview({ sourceChainId, destinationChainId, token, amount: quoteAmount, wallet: wallet.address as Address, recipient: recipientValue as Address }, publish)
        : fetchCanonicalBridgeEstimate({ sourceChainId, destinationChainId, token, amount: quoteAmount, ...(estimateRecipient ? { recipient: estimateRecipient as Address } : {}) });
      void request.then(publish).catch(() => { if (id === generation) invalidate('unavailable'); });
    }
    function restore() {
      if (isFreshBridgePreview(latest)) scheduleExpiry(latest);
      else {
        latest = undefined;
        setPreviewState({ key: previewKey, status: 'loading' });
        timer = setTimeout(read, 80);
      }
    }
    const visibilityChanged = () => {
      if (hidden === document.hidden) return;
      hidden = document.hidden;
      ++generation;
      clearTimeout(timer);
      if (!hidden) { retryAvailable = true; restore(); }
    };
    const reconnect = () => {
      if (!document.hidden && !isFreshBridgePreview(latest)) {
        ++generation;
        clearTimeout(timer);
        retryAvailable = true;
        restore();
      }
    };
    if (!hidden) restore();
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('online', reconnect);
    return () => {
      ++generation;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('online', reconnect);
    };
  }, [amountWei, canEstimate, customRecipient, destinationChainId, previewKey, recipientInput, recipientValue, reviewStage, sourceChainId, token, wallet.address]);
  const draftState = useMemo(() => ({
    direction,
    mode,
    token,
    amount,
    sourceOft,
    destinationOft,
    approvalToken,
    recipientInput: savedRecipient ?? '',
    customRecipient: savedRecipient !== null,
  }), [amount, approvalToken, destinationOft, direction, mode, savedRecipient, sourceOft, token]);

  // Older snapshots can contain an unfinished address. Reopen it for correction
  // instead of treating it as a confirmed destination.
  const restoreRecipient = useCallback((value: string, custom: boolean) => {
    const address = value.trim();
    const valid = custom && validRecipient(address);
    setSavedRecipient(valid ? address : null);
    setRecipientDraft(custom && !valid ? value : null);
  }, []);

  useNavigationInputs({ page: 'move', identity: `${wallet.address?.toLowerCase() ?? 'disconnected'}:${wallet.chainId ?? ''}`, ready: wallet.ready, stage: reviewStage, value: draftState, restore: (state) => {
    setDirection(state.direction as Direction); setMode(state.mode as BridgeMode); setToken(state.token as BridgeAsset);
    setAmount(state.amount as string); setSourceOft(state.sourceOft as string); setDestinationOft(state.destinationOft as string);
    setApprovalToken(state.approvalToken as string);
    restoreRecipient(draftString(state.recipientInput), draftBoolean(state.customRecipient));
  } });

  const draftActionKey = moveDraftActionKey(direction, mode, token);
  const draftRestoreRef = useRef<string | null>(null);

  // History stores only a primitive form snapshot. Try every supported bridge
  // scope and accept a draft only after the wallet, chain, operation, and
  // stable caller-known action key all match. The route is still rebuilt and
  // simulated by ActionReview; no executable route data is restored.
  useEffect(() => {
    if (reviewStage === 'executing' || reviewStage === 'result') return;
    if (!wallet.ready || !wallet.authenticated || !wallet.address || typeof window === 'undefined') return;
    const search = window.location.search;
    if (draftRestoreRef.current === search) return;
    draftRestoreRef.current = search;
    for (const candidate of MOVE_DRAFT_CANDIDATES) {
      const candidateChainId: FxChainId = candidate.direction === 'ethereum_to_base' ? 1 : 8453;
      const restored = restoreSignatureRequiredDraftFromSearch(search, {
        walletAddress: wallet.address as Address,
        chainId: candidateChainId,
        operation: 'buildBridgeTx',
        actionKey: moveDraftActionKey(candidate.direction, candidate.mode, candidate.token),
      });
      if (!restored) continue;
      const state = restored.formState;
      const restoredDirection = draftEnum(state.direction, ['ethereum_to_base', 'base_to_ethereum'] as const, candidate.direction);
      const restoredMode = draftEnum(state.mode, ['canonical', 'advanced'] as const, candidate.mode);
      const restoredToken = draftEnum(state.token, ['fxUSD', 'fxSAVE'] as const, candidate.token);
      // A tampered form snapshot must never silently change the action scope
      // represented by its stable draft key. Older drafts may omit these
      // fields, so only an explicitly conflicting value rejects the draft.
      if ((state.direction !== undefined && restoredDirection !== candidate.direction)
        || (state.mode !== undefined && restoredMode !== candidate.mode)
        || (state.token !== undefined && restoredToken !== candidate.token)) continue;
      setDirection(candidate.direction);
      setMode(restoredMode);
      setToken(candidate.token);
      setAmount(draftString(state.amount));
      setSourceOft(draftString(state.sourceOft));
      setDestinationOft(draftString(state.destinationOft));
      setApprovalToken(draftString(state.approvalToken));
      restoreRecipient(draftString(state.recipientInput), draftBoolean(state.customRecipient));
      setReviewStage('input');
      setReviewRevision((revision) => revision + 1);
      setResumeReview((revision) => revision + 1);
      break;
    }
  }, [restoreRecipient, reviewStage, wallet.address, wallet.authenticated, wallet.ready]);

  const resetBridgeContext = useCallback((nextToken: BridgeAsset = token, preserveRecipient = false) => {
    const defaults = resetTransactionAmounts();
    setToken(nextToken);
    setAmount(defaults.amount);
    setSourceOft('');
    setDestinationOft('');
    setApprovalToken('');
    if (!preserveRecipient) {
      setRecipientDraft(null);
      setSavedRecipient(null);
    }
    setReviewStage('input');
    setReviewRevision((revision) => revision + 1);
  }, [token]);

  function applyMoveLink(params: URLSearchParams) {
    if (params.has('fxDraft') || reviewStage === 'executing' || reviewStage === 'result') return;
    const asset = params.get('token');
    if (asset !== 'fxUSD' && asset !== 'fxSAVE') return;
    const from = params.get('from');
    const chainId = params.get('chainId');
    if (from !== null && from !== 'Ethereum' && from !== 'Base') return;
    if (chainId !== null && chainId !== '1' && chainId !== '8453') return;
    const namedChain = from === 'Base' ? '8453' : from === 'Ethereum' ? '1' : null;
    if (namedChain && chainId && namedChain !== chainId) return;
    const origin = namedChain ?? chainId;
    if (origin === null && !advanced && token === asset) return;
    if (origin !== null) setDirection(origin === '8453' ? 'base_to_ethereum' : 'ethereum_to_base');
    setMode('canonical');
    setResumeReview(0);
    resetBridgeContext(asset, origin === null && !advanced);
  }

  // Resetting the review remounts the editor. Carry the arrow's current angle
  // and the button's focus across that single, user-initiated replacement.
  const pendingReversal = useRef<{ angle: string; focused: boolean } | null>(null);
  const attachRoutePair = useCallback((pair: HTMLDivElement | null) => {
    const reversal = pendingReversal.current;
    if (!pair || !reversal) return;
    pendingReversal.current = null;
    pair.style.setProperty('--route-turn-from', reversal.angle);
    pair.dataset.reversed = '';
    if (reversal.focused) pair.querySelector<HTMLButtonElement>('button[data-direction]')?.focus({ preventScroll: true });
  }, []);

  const changeDirection = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    const arrow = button.querySelector('svg');
    pendingReversal.current = { angle: arrow ? getComputedStyle(arrow).rotate : 'none', focused: document.activeElement === button };
    setDirection((current) => current === 'ethereum_to_base' ? 'base_to_ethereum' : 'ethereum_to_base');
    resetBridgeContext();
  }, [resetBridgeContext]);

  const changeToken = useCallback((nextToken: BridgeAsset) => {
    if (nextToken === token) return;
    resetBridgeContext(nextToken, true);
  }, [token, resetBridgeContext]);

  const changeMode = useCallback((nextMode: BridgeMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    resetBridgeContext();
  }, [mode, resetBridgeContext]);

  function selectRecipient(address: string) {
    const useCustom = Boolean(address && address.toLowerCase() !== wallet.address?.toLowerCase());
    setSavedRecipient(useCustom ? address : null);
    setRecipientDraft(null);
  }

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
      // A network switch can be part of the bridge execution itself. Retain
      // its progress/result, then reset the form when Edit returns to input.
      if (reviewStage === 'executing' || reviewStage === 'result') return;
      resetBridgeContext();
    }
    previousWalletContextRef.current = context;
    if (currentAddress) lastConnectedWalletRef.current = currentAddress;
    if (wallet.chainId !== undefined) lastConnectedChainRef.current = wallet.chainId;
  }, [resetBridgeContext, reviewStage, wallet.address, wallet.chainId]);

  const ethereumBalances = useMoveBalances({ address: wallet.address, chainId: 1, enabled: !advanced });
  const baseBalances = useMoveBalances({ address: wallet.address, chainId: 8453, enabled: !advanced });
  const balanceQuery = sourceChainId === 1 ? ethereumBalances : baseBalances;
  const moveBalances = !advanced ? balanceQuery.data?.balances : undefined;
  const sourceBalanceStatus = !advanced && wallet.address
    ? (balanceQuery.status === 'idle' ? 'loading' : balanceQuery.status)
    : undefined;
  const moveBalanceState: TokenBalanceView | undefined = !wallet.address ? { status: 'disconnected' }
    : advanced ? advancedBalance : moveBalances?.[token]
      ?? (sourceBalanceStatus ? { status: sourceBalanceStatus } : undefined);

  // Custom OFTs do not have a canonical asset identity for the shared wallet
  // cache. Read the validated source OFT's underlying token directly, scoped
  // to this wallet and source chain, and keep stale responses from replacing
  // a newer address/session.
  const advancedBalanceRevision = useRef(0);
  useEffect(() => {
    const revision = advancedBalanceRevision.current + 1;
    advancedBalanceRevision.current = revision;
    if (!advanced || !wallet.address || !sourceOft.trim()) {
      setAdvancedBalance(undefined);
      return;
    }
    let reviewedOft: Address;
    try {
      reviewedOft = assertChecksummedAddress(sourceOft, 'source OFT');
    } catch (cause) {
      setAdvancedBalance({ status: 'unavailable', reason: cause instanceof Error ? cause.message : String(cause) });
      return;
    }
    setAdvancedBalance({ status: 'loading', reason: 'Reading the source OFT balance.' });
    void (async () => {
      try {
        const client = getPublicClient(sourceChainId);
        await assertPublicClientChain(client, sourceChainId);
        const localToken = assertAddress(String(await client.readContract({ address: reviewedOft, abi: OFT_TOKEN_ABI, functionName: 'token' })), 'source OFT underlying token');
        const decimals = await client.readContract({ address: localToken, abi: ERC20_DECIMALS_ABI, functionName: 'decimals' });
        if (Number(decimals) !== 18) throw new Error('source OFT underlying token must expose exactly 18 decimals');
        const balance = await client.readContract({ address: localToken, abi: ERC20_BALANCE_ABI, functionName: 'balanceOf', args: [wallet.address as Address] });
        if (typeof balance !== 'bigint' || balance < 0n) throw new Error('source OFT underlying balance returned malformed data');
        if (advancedBalanceRevision.current !== revision) return;
        setAdvancedBalance({ status: 'ready', amount: formatUnits(balance, 18) });
      } catch (cause) {
        if (advancedBalanceRevision.current !== revision) return;
        setAdvancedBalance({ status: 'unavailable', reason: cause instanceof Error ? cause.message : String(cause) });
      }
    })();
  }, [advanced, sourceChainId, sourceOft, wallet.address]);

  // The action names the missing piece: an empty source balance, the amount, or a recipient.
  const reviewBlocker = !wallet.address ? null
    : amountBlocker(amount, 18, advanced ? 'tokens' : token, moveBalanceState, { emptyLabel: advanced ? undefined : `No ${token} on ${sourceName}` })
      ?? (customRecipient && !recipientInput.trim() ? `Enter a recipient on ${destinationName}` : null)
      ?? (recipientError ? 'Enter a valid address' : null)
      ?? (nativeShortfall ? `Add ETH on ${sourceName} for fees` : null)
      ?? (recipientDraft !== null ? 'Save recipient to review' : null);

  const planBuilder = useMemo(() => {
    if (!wallet.address || !amountWei || recipientDraft !== null) return null;
    return async () => {
      const signer = assertAddress(wallet.address!, 'selected wallet');
      const recipient = assertAddress(recipientValue, 'bridge recipient');
      const lowerBound = bridgeDeliveryLowerBound(amountWei);
      await withReadDeadline(Promise.all([
        assertPublicClientChain(getPublicClient(sourceChainId), sourceChainId),
        assertPublicClientChain(getPublicClient(destinationChainId), destinationChainId),
      ]));
      const sdk = getFxReadFacade();
      let sourceToken: string = token;
      let sourceOftAddress: `0x${string}`;
      let sourceTokenAddress: `0x${string}`;
      let destinationOftAddress: `0x${string}`;
      let destinationTokenAddress: `0x${string}`;
      let approvalTokenAddress: `0x${string}` | undefined;
      let sourceApprovalRequired = sourceChainId === 1;
      let destinationApprovalRequired = false;
      let customPolicy: ReturnType<typeof advancedBridgePolicy> | undefined;

      if (advanced) {
        // Advanced inputs stay explicit and checksummed all the way through
        // review. They are never normalized into an arbitrary executable
        // route; metadata, peers, quoteSend, and the final send target are
        // checked before ActionReview can open a wallet prompt.
        const reviewedSourceOft = assertChecksummedAddress(sourceOft, 'source OFT');
        const reviewedDestinationOft = assertChecksummedAddress(destinationOft, 'destination OFT');
        const reviewedApprovalToken = approvalToken.trim()
          ? assertChecksummedAddress(approvalToken, 'Ethereum underlying approval token')
          : undefined;
        const metadata = await validateAdvancedBridgeContracts({
          sourceClient: getPublicClient(sourceChainId),
          destinationClient: getPublicClient(destinationChainId),
          sourceOftAddress: reviewedSourceOft,
          destinationOftAddress: reviewedDestinationOft,
          ethereumApprovalTokenAddress: reviewedApprovalToken,
          sourceChainId,
          destinationChainId,
        });
        sourceToken = reviewedSourceOft;
        sourceOftAddress = reviewedSourceOft;
        destinationOftAddress = reviewedDestinationOft;
        sourceTokenAddress = metadata.sourceTokenAddress;
        destinationTokenAddress = metadata.destinationTokenAddress;
        sourceApprovalRequired = metadata.sourceApprovalRequired;
        destinationApprovalRequired = metadata.destinationApprovalRequired;
        approvalTokenAddress = metadata.sourceApprovalRequired ? reviewedApprovalToken : undefined;
        customPolicy = advancedBridgePolicy({
          walletAddress: signer,
          chainId: sourceChainId,
          sourceOftAddress: reviewedSourceOft,
          ethereumApprovalTokenAddress: approvalTokenAddress,
          approvalRequired: metadata.sourceApprovalRequired,
        });
      } else {
        sourceOftAddress = resolveBridgeTokenAddress(token, sourceChainId);
        sourceTokenAddress = sourceChainId === 1 ? resolveBridgeApprovalTokenAddress(token, sourceChainId) : sourceOftAddress;
        destinationOftAddress = resolveBridgeTokenAddress(token, destinationChainId);
        destinationTokenAddress = destinationChainId === 1
          ? resolveBridgeApprovalTokenAddress(token, destinationChainId)
          : destinationOftAddress;
        approvalTokenAddress = sourceChainId === 1 ? resolveBridgeApprovalTokenAddress(token, sourceChainId) : undefined;
      }

      const sourceRpcUrls = configuredRpcUrls(sourceChainId);
      // Capture the destination baseline before any source route can reach a
      // wallet prompt. The baseline and quote probes are read-only and
      // independent, so observe them together without changing their safety
      // boundary. Advanced mode also observes the reverse quote concurrently.
      const destinationRpcUrls = configuredRpcUrls(destinationChainId);
      const receiptReadAt = Date.now();
      const quoteUnavailable = () => {
        throw new Error(advanced
          ? 'Quote unavailable for this custom route. Check both OFT addresses in Move settings.'
          : 'Quote unavailable for this bridge. Check the amount and recipient.');
      };
      const [destinationBaselineBlock, quote] = await Promise.all([
        getPublicClient(destinationChainId).getBlockNumber(),
        sdk.getBridgeQuote({ sourceChainId, destChainId: destinationChainId, token: sourceToken, amount: amountWei, recipient, sourceRpcUrl: sourceRpcUrls[0], sourceRpcTransport: asFxSdkRpcTransport(getRpcTransport(sourceRpcUrls, sourceChainId)) }).catch(quoteUnavailable),
        advanced
          ? sdk.getBridgeQuote({ sourceChainId: destinationChainId, destChainId: sourceChainId, token: destinationOftAddress, amount: amountWei, recipient, sourceRpcUrl: destinationRpcUrls[0], sourceRpcTransport: asFxSdkRpcTransport(getRpcTransport(destinationRpcUrls, destinationChainId)) }).catch(quoteUnavailable)
          : Promise.resolve(undefined),
      ]);
      // Build once without an approval so the exact SDK bridge destination is
      // known, then read the allowance for that exact spender. The final route
      // adds one exact approval only when it is still needed.
      const unapproved = await planBridgeRoute({ sourceChainId, destChainId: destinationChainId, token: sourceToken, amount: amountWei, recipient, refundAddress: signer, walletAddress: signer, sourceRpcUrl: requireRpcUrl(sourceChainId), includeApproval: false, destinationOftAddress, destinationBaselineBlock });
      const reviewedSourceOft = assertBridgeActionTarget(unapproved, sourceOftAddress);
      const approvalAllowance = sourceChainId === 1 && sourceApprovalRequired
        ? await getBridgeApprovalAllowance({ client: getPublicClient(sourceChainId), tokenAddress: approvalTokenAddress!, owner: signer, spender: reviewedSourceOft.to })
        : undefined;
      const route = await planBridgeRoute({ sourceChainId, destChainId: destinationChainId, token: sourceToken, amount: amountWei, recipient, refundAddress: signer, walletAddress: signer, sourceRpcUrl: requireRpcUrl(sourceChainId), includeApproval: advanced ? sourceApprovalRequired : true, approvalAllowance, approvalTokenAddress, destinationOftAddress, destinationBaselineBlock });
      assertBridgeActionTarget(route, reviewedSourceOft.to);
      const estimatedReceived = advanced ? undefined : await readBridgeReceiptEstimate(route);
      return {
        ...route,
        policy: customPolicy ? { ...customPolicy, maxValueWei: (route.quote as { nativeFee: bigint }).nativeFee } : route.policy,
        quote: {
          ...(route.quote as { nativeFee: bigint; lzTokenFee: bigint }),
          requestedQuote: quote,
          bridgeToken: advanced ? 'Advanced OFT' : token,
          bridgeAmount: amountWei,
          deliveryLowerBound: lowerBound,
          sourceOftAddress: reviewedSourceOft.to,
          destinationOftAddress,
          sourceTokenAddress,
          sourceApprovalRequired,
          destinationApprovalRequired,
          approvalTokenAddress,
          destinationTokenAddress,
          destinationBaselineBlock,
          recipient,
          estimatedReceived,
          receiptReadAt,
        },
      };
    };
  }, [advanced, amountWei, approvalToken, destinationChainId, destinationOft, recipientDraft, recipientValue, sourceChainId, sourceOft, token, wallet.address]);

  return (
    <AppShell>
      <Suspense fallback={null}><MoveLinkContext apply={applyMoveLink} /></Suspense>
      <ActionWorkspace density="compact" data-review={!isReviewInputStage(reviewStage)} className={`${styles.workspace} ${styles.moveWorkspace} ${moveStyles.moveWorkspace}`}>
        <PageHeading title="Move" />
        <div className={moveStyles.centerStage}>
        <Card
          data-result-container
          data-flow-stage={reviewStage}
          className={`${styles.focusCard} ${styles.moveCard} ${moveStyles.moveCard} p-5`}
        >
          {isReviewInputStage(reviewStage) && (
          <div className={moveStyles.cardHead}><h2>Bridge{advanced && <small className={moveStyles.modeBadge}>Custom route</small>}</h2>
            <TransactionSettings scope="Move" chainId={sourceChainId}>
              <section className={moveStyles.expertSettings} aria-label="Custom bridge contracts">
                <label className={moveStyles.expertToggle}><Code2 size={16} aria-hidden="true" /><span>Expert mode · custom contracts</span>
                  <input type="checkbox" checked={advanced} onChange={event => changeMode(event.target.checked ? 'advanced' : 'canonical')} />
                </label>
                {advanced && <>
                  <AdvancedAddressFields sourceName={sourceName} destinationName={destinationName} sourceChainId={sourceChainId}
                    sourceOft={sourceOft} destinationOft={destinationOft} approvalToken={approvalToken}
                    onSourceOftChange={setSourceOft} onDestinationOftChange={setDestinationOft} onApprovalTokenChange={setApprovalToken} />
                  <AdvancedRiskSummary />
                </>}
              </section>
            </TransactionSettings>
          </div>
          )}
          <ActionReview
            key={reviewRevision}
            surface="content"
            editor={
          <div className={`${styles.moveFormFields} ${moveStyles.moveFormFields}`}>
            <div className={moveStyles.routePair} ref={attachRoutePair}>
              <section className={moveStyles.sourcePanel} data-focus-field aria-label="Send assets">
                <MoveAmountField amount={amount} onChange={setAmount} symbol={advanced ? 'OFT' : token} balance={moveBalanceState}
                  network={<NetworkField label="Send" name={sourceName} chainId={sourceChainId} />}
                  asset={advanced ? <span className={moveStyles.receiveAsset}>OFT</span> : (
                    <span className={moveStyles.assetPicker}>
                      <TokenIcon symbol={token} size={20} /><ChevronDown size={12} aria-hidden="true" />
                      <select aria-label="Bridge asset" value={token} onChange={event => changeToken(event.target.value as BridgeAsset)}>
                        {CANONICAL_MOVE_ASSETS.map(asset => <option key={asset} value={asset}>{asset}</option>)}
                      </select>
                    </span>
                  )} />
              </section>
              <div className={moveStyles.routeSeam}>
                <button
                  type="button"
                  aria-label={`Reverse route to ${sourceName}`}
                  title={`Reverse route to ${sourceName}`}
                  onClick={changeDirection}
                  data-direction={sourceChainId === 1 ? 'forward' : 'reverse'}
                  className={moveStyles.routeSwap}
                >
                  <span className={moveStyles.routeSwapFace}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
                      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M8 4v15m-4-4 4 4 4-4" />
                      <path className={moveStyles.returnArrow} d="M16 20V5m-4 4 4-4 4 4" />
                    </svg>
                  </span>
                </button>
              </div>
              <section className={moveStyles.destinationPanel} aria-label="Receive assets">
                <NetworkField label="Receive" name={destinationName} chainId={destinationChainId} />
                <div className={moveStyles.receiveLine}>
                  <div className={moveStyles.receiveValue}>
                    {received !== undefined && !advanced ? <button type="button" className={moveStyles.receiveAmount}
                      data-receive-amount
                      title={`${receiveLabel}: ${received} ${token}`}
                      aria-label={`${receiveLabel}: ${received} ${token}.${receiveUsd ? ` Estimated value ${receiveUsd}.` : ''}${receiveUsd ? ` Show ${receiveUnit.showUsd ? 'token amount' : 'US dollar value'}.` : ''}`}
                      aria-pressed={receiveUnit.showUsd} disabled={receiveUnit.usd === null} onClick={receiveUnit.toggle}
                      style={{ '--receive-length': receiveNumber.length } as CSSProperties}><span>{receiveNumber}</span></button>
                      : <ReceiveAmountPlaceholder amount={amount} loading={quotePending} />}
                  </div>
                  <span className={moveStyles.receiveAsset}>{!advanced && !receiveUnit.showUsd && <TokenIcon symbol={token} size={20} />}
                    <strong>{advanced ? 'Custom token' : receiveUnit.showUsd ? 'USD' : token}</strong></span>
                </div>
                <p className={moveStyles.receiveCaption} role={quotePending && !externalRecipient ? undefined : 'status'}
                  aria-hidden={quotePending && !externalRecipient || undefined}>
                  {externalRecipient && <span>Recipient quote</span>}
                  {quotePending ? <MissingValue width="sm" announce={false} label="Loading receive value" />
                    : received !== undefined && !advanced ? receiveUnit.showUsd ? `${receiveDisplay} ${token}` : receiveUsd
                      ?? <MissingValue width="sm" status="unavailable" label="USD value unavailable" />
                    : advanced ? 'Custom route checked at review'
                    : canEstimate ? <MissingValue width="sm" status="unavailable" announce={false} label="Receive value unavailable" /> : null}
                </p>
              </section>
            </div>
            <MoveRecipient walletAddress={wallet.address} savedAddress={savedRecipient}
              draft={recipientDraft} error={recipientError} destinationChainId={destinationChainId} destinationName={destinationName}
              onEdit={setRecipientDraft} onSelect={selectRecipient} />
            {amountWei !== null && <section className={moveStyles.quoteSummary} aria-label="Bridge quote"
              data-long-amount={formatBalanceDecimal(formatUnits(amountWei, 18)).length > 5 || undefined}>
              {previewStatus === 'expired' && <span className="sr-only" role="status">Bridge quote expired. A fresh quote is required at review.</span>}
              <dl>
                <QuoteRow label="Minimum received" amount={preview?.minimumReceived} symbol={token} pending={quotePending} deferred={advanced} />
                <QuoteRow label="Bridge fee" amount={preview?.nativeFee} symbol="ETH" pending={quotePending} deferred={advanced} />
              </dl>
            </section>}
          </div>
            }
            planBuilder={planBuilder}
            disabled={wallet.authenticated && Boolean(wallet.address) && recipientDraft !== null}
            blocker={reviewBlocker}
            label="Review bridge"
            retryCheckInEditor
            renderEditorFeedback={error => <MoveFeedback key={previewKey} message={(recipientDraft === null && error) || previewNotice} />}
            operationLabel={`Send ${advanced ? 'custom token' : token} to ${destinationName}`}
            draftActionKey={draftActionKey}
            draftState={draftState}
            resumeReview={resumeReview}
            onStageChange={setReviewStage}
            onComplete={async (_, confirmedRoute) => {
              try {
                await rereadBridgeState(confirmedRoute);
              } finally {
                if (!advanced) await Promise.all([ethereumBalances.refresh(), baseBalances.refresh()]);
              }
            }}
          />
        </Card>
        </div>
      </ActionWorkspace>
    </AppShell>
  );
}

// Reconcile the confirmed route, even if a cancelled planner settles later.
async function rereadBridgeState(route: PlannedRoute) {
  const quote = route.quote as BridgeRouteQuote;
  const sourceToken = quote.approvalTokenAddress ?? quote.sourceTokenAddress;
  if (!sourceToken || !quote.destinationTokenAddress) return;
  const source = getPublicClient(route.chainId);
  const destination = getPublicClient(quote.destinationChainId);
  await Promise.all([
    source.readContract({ address: sourceToken, abi: ERC20_BALANCE_ABI, functionName: 'balanceOf', args: [route.walletAddress] }),
    destination.readContract({ address: quote.destinationTokenAddress, abi: ERC20_BALANCE_ABI, functionName: 'balanceOf', args: [quote.recipient] }),
    quote.approvalTokenAddress && getBridgeApprovalAllowance({ client: source, tokenAddress: quote.approvalTokenAddress, owner: route.walletAddress, spender: quote.sourceOftAddress }),
  ]);
}

function MoveRecipient({ walletAddress, savedAddress, draft, error, destinationChainId, destinationName, onEdit, onSelect }: {
  walletAddress?: string; savedAddress: string | null; draft: string | null; error?: string; destinationChainId: FxChainId; destinationName: string;
  onEdit: (value: string | null) => void; onSelect: (address: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const editing = draft !== null;
  const address = draft?.trim() ?? '';
  const canSave = Boolean(address && !error);
  const externalAddress = savedAddress?.toLowerCase() !== walletAddress?.toLowerCase() ? savedAddress : null;
  const selectedAddress = externalAddress ?? walletAddress;
  const walletName = useVerifiedWalletName(externalAddress ? undefined : walletAddress);

  function close(action: () => void) {
    action();
    requestAnimationFrame(() => trigger.current?.focus());
  }

  return <section className={moveStyles.recipientSection} aria-label="Transfer recipient">
    {!editing && !selectedAddress && <button ref={trigger} type="button"
      className={`${moveStyles.recipientHeading} ${moveStyles.emptyRecipient}`}
      aria-expanded={false} aria-controls="move-recipient-address" onClick={() => onEdit('')}>
      <UserRound size={16} aria-hidden="true" />Set recipient<Pencil size={14} aria-hidden="true" />
    </button>}
    {!editing && selectedAddress && <div className={moveStyles.recipientHeading}>
      <span className={moveStyles.recipientMark}><UserRound size={16} aria-hidden="true" /></span>
      <div className={moveStyles.recipientIdentity}>
        <span>Recipient</span><span aria-hidden="true">·</span>
        <strong title={selectedAddress}>
          <bdi aria-hidden="true">{walletName ?? compactAddress(selectedAddress)}</bdi>
          <span id={externalAddress ? 'move-saved-recipient' : undefined} className="sr-only">
            {externalAddress ? selectedAddress : [walletName, 'Your wallet', selectedAddress].filter(Boolean).join(', ')}
          </span>
        </strong>
      </div>
      <button ref={trigger} type="button" className={moveStyles.recipientChange}
        aria-expanded={editing} aria-controls="move-recipient-address"
        aria-describedby={externalAddress ? 'move-saved-recipient' : undefined}
        onClick={() => onEdit(savedAddress ?? '')}>
        <span><Pencil size={13} aria-hidden="true" />Set recipient</span>
      </button>
    </div>}
    <div id="move-recipient-address" hidden={!editing}>
      {editing && <div className={moveStyles.recipientEditor} onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); close(() => onEdit(null)); }
      }}>
        <div className={moveStyles.recipientEditorHead}>
          <label htmlFor="move-destination-wallet"><UserRound size={16} aria-hidden="true" />Destination wallet</label>
          <span id="move-recipient-network" className={moveStyles.routeIdentity}>
            <span aria-hidden="true"><ChainIcon chainId={destinationChainId} size={16} /></span>{destinationName}
          </span>
        </div>
        <textarea className={moveStyles.recipientWell} id="move-destination-wallet" ref={focusRecipientAddress}
          rows={2} dir="ltr" value={draft} onChange={event => onEdit(event.target.value)}
          placeholder="0x…" enterKeyHint="done" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          aria-invalid={Boolean(error)} aria-describedby={error ? 'move-recipient-error move-recipient-network' : 'move-recipient-network'}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (canSave) close(() => onSelect(address));
            }
          }} />
        {error && <p id="move-recipient-error" role="alert" className={moveStyles.fieldError}>{error}</p>}
        <div className={moveStyles.recipientActions}>
          {externalAddress && <button type="button" className={moveStyles.recipientTextAction}
            onClick={() => close(() => onSelect(''))}><span>Use your wallet</span></button>}
          <button type="button" className={moveStyles.cancelRecipient} onClick={() => close(() => onEdit(null))}><span>Cancel</span></button>
          <button type="button" className={moveStyles.saveRecipient} disabled={!canSave}
            onClick={() => close(() => onSelect(address))}><span>Save address</span></button>
        </div>
      </div>}
    </div>
  </section>;
}

function focusRecipientAddress(input: HTMLTextAreaElement | null) {
  if (!input) return;
  input.focus();
  // Keep the address prefix in view when a saved recipient is reopened.
  input.setSelectionRange(0, input.value.length, 'backward');
  input.scrollLeft = 0;
}

function AdvancedAddressFields({
  sourceName,
  destinationName,
  sourceChainId,
  sourceOft,
  destinationOft,
  approvalToken,
  onSourceOftChange,
  onDestinationOftChange,
  onApprovalTokenChange,
}: {
  sourceName: string;
  destinationName: string;
  sourceChainId: FxChainId;
  sourceOft: string;
  destinationOft: string;
  approvalToken: string;
  onSourceOftChange: (value: string) => void;
  onDestinationOftChange: (value: string) => void;
  onApprovalTokenChange: (value: string) => void;
}) {
  return (
    <div className={styles.advancedAddressGrid}>
      <AddressField label={`${sourceName} OFT`} value={sourceOft} onChange={onSourceOftChange} placeholder="0x… contract address" />
      <AddressField label={`${destinationName} OFT`} value={destinationOft} onChange={onDestinationOftChange} placeholder="0x… contract address" />
      {sourceChainId === 1 && (
        <AddressField
          label="Ethereum approval token"
          hint="Only for adapter routes"
          value={approvalToken}
          onChange={onApprovalTokenChange}
          placeholder="0x… token address"
        />
      )}
    </div>
  );
}

function AdvancedRiskSummary() {
  return (
    <div className={`${moveStyles.expertRisk} mt-3 rounded-xl border border-[rgba(255,194,102,.28)] bg-[var(--warn-dim)] p-3 text-[11.5px] leading-relaxed text-warn`}>
      <div className="flex gap-2.5">
        <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <p>Custom contracts can put your funds at risk. Verify both contract addresses before sending. <InfoHelp label="Custom contract checks">Move checks the underlying tokens’ 18 decimals, the OFT peer on each network, quotes in both directions and the source send target. Delivery requires a matching receive event on the destination network.</InfoHelp></p>
      </div>
    </div>
  );
}

function AddressField({ label, hint, value, onChange, placeholder, error }: { label: string; hint?: string; value: string; onChange: (value: string) => void; placeholder: string; error?: string }) {
  const errorId = useId();
  return (
    <label className="block">
      <span className="mb-2 flex items-center justify-between gap-3 text-[12px] font-medium text-mut">
        <span>{label}</span>
        {hint && <span className="text-[11px] text-[var(--mut-2)]">{hint}</span>}
      </span>
      {/* Phones must not capitalise or correct a hex address while it is typed or pasted. */}
      <input aria-label={label} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="text" className="min-h-[56px] w-full rounded-2xl border border-[var(--line)] bg-[var(--input)] px-3 font-mono text-[16px] outline-none focus:border-mint" />
      {error && <span id={errorId} role="alert" className={moveStyles.fieldError}>{error}</span>}
    </label>
  );
}

function NetworkField({ label, name, chainId }: { label: string; name: string; chainId: FxChainId }) {
  return (
    <span className={moveStyles.routeNode}>
      <span>{label}</span>
      <span className={moveStyles.routeIdentity}><ChainIcon chainId={chainId} size={18} className={moveStyles.chainLogo} /><span>{name}</span></span>
    </span>
  );
}

function MoveFeedback({ message }: { message: string | null }) {
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => setPortal(document.body), []);
  useEffect(() => {
    if (!message) setDismissed(null);
  }, [message]);
  if (!portal) return null;
  const visible = Boolean(message && message !== dismissed);
  return createPortal(<div data-move-feedback={visible || undefined}
    className={visible ? `wallet-connect-toast ${moveStyles.feedback}` : 'sr-only'}>
    <span role="status" aria-live="polite" aria-atomic="true">{visible ? message : ''}</span>
    {visible && <button type="button" aria-label="Dismiss bridge notice"
      onFocus={event => { previousFocus.current = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null; }}
      onClick={() => {
        setDismissed(message);
        previousFocus.current?.focus({ preventScroll: true });
      }}>
      <X size={16} aria-hidden="true" />
    </button>}
  </div>, portal);
}

function QuoteRow({ label, amount, symbol, pending, deferred }: {
  label: 'Minimum received' | 'Bridge fee'; amount?: bigint; symbol: string; pending: boolean; deferred: boolean;
}) {
  const exact = amount === undefined ? undefined : formatUnits(amount, 18);
  const unit = useAmountInUnit(exact, symbol);
  const fee = label === 'Bridge fee';
  const help = fee
    ? 'The LayerZero messaging fee, quoted in ETH on the sending network. Source transaction gas is charged separately.'
    : 'The minimum set in the bridge request. The bridge rounds the send amount down to four decimal places.';
  let value;
  if (pending) {
    value = <MissingValue width="md" announce={false} label={`Loading ${label.toLowerCase()}`} />;
  } else if (exact === undefined) {
    value = deferred ? <span className={moveStyles.quoteStatus}>At review</span>
      : <MissingValue width="md" status="unavailable" announce={false} label={`${label} unavailable`} />;
  } else {
    const tokenValue = <span title={`${exact} ${symbol}`}>{formatBalanceDecimal(exact)} {symbol}</span>;
    const usd = unit.usd === null ? null : <span><span className="sr-only">Estimated US dollar value </span>{formatUsd(unit.usd)}</span>;
    const usdLeads = !fee && unit.showUsd;
    value = <>{usdLeads ? usd : tokenValue}
      {usd && <small data-usd-state="estimate">{fee ? usd :
        <UnitSwap toUsd={!usdLeads} onToggle={unit.toggle} className={presentationStyles.unitSwapInline}>
          {usdLeads ? tokenValue : usd}
        </UnitSwap>}
      </small>}
      {!usd && <MissingValue width="sm" loading={unit.usdLoading} announce={false} label={unit.usdLoading ? 'Loading USD value' : 'USD value unavailable'} />}
    </>;
  }
  return <div>
    <dt><MetricLabel minimalHelp label={label} help={<>{help}{exact !== undefined && <> Exact quote: {exact} {symbol}.</>}</>} /></dt>
    <dd>{value}</dd>
  </div>;
}
