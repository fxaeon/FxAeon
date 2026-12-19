'use client';

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Check, ChevronDown, ChevronRight, Code, Copy, ExternalLink,
  History, Landmark, PiggyBank, RefreshCw, Search, ShieldCheck, TrendingDown, TrendingUp, X, type LucideIcon,
} from 'lucide-react';
import { formatUnits, type Address, type Hex } from 'viem';
import { useQuery } from '@tanstack/react-query';
import TokenIcon, { ChainIcon } from './TokenIcon';
import { SectionTitle } from './SectionTitle';
import { FilterSelect } from './FilterSelect';
import { BridgeTracker } from './BridgeTracker';
import { AmountUsd } from '@/components/review/AmountUsd';
import { useUsdPrices } from '@/components/PriceProvider';
import { priceDemandRegistry } from '@/lib/priceDemand';
import { freshDisplayPrice } from '@/lib/displayPrices';
import { useWalletActivity } from '@/lib/useWalletActivity';
import { mergeWalletActivity, operationTitle, type WalletActivity as Activity } from '@/lib/walletActivity';
import {
  activityLegs, flowSymbolText, formatActivityAmount, networkName, UNVERIFIED_TOKEN_ICON,
  type ActivityClassification, type ActivityFlow, type ActivityGlyph, type ActivityLeg,
} from '@/lib/activityClassification';
import { activityDayKey, activityDayLabel, activityRelativeTime } from '@/lib/activityTime';
import { cancelSignatureRequiredDraft, signatureDraftResumePath } from '@/lib/fx/drafts';
import { useOverlayDialog } from '@/lib/useOverlayDialog';
import { useExitPresence } from '@/lib/useExitPresence';
import { compactAddress } from '@/lib/addressPresentation';
import { openExternalLink } from '@/lib/telegram';
import { copyText } from '@/lib/clipboard';
import { formatUsd, usdValueForUnits, type UsdPriceSnapshot } from '@/lib/prices';
import type { FxTokenKey } from '@/lib/fx/tokens';
import { loadActivityReceipt } from '@/lib/activityReceipt';
import { readableReviewAmount } from './review/reviewHierarchy';
import { useTransactionEvidence } from './review/TransactionEvidenceContext';
import { ActivityRowsSkeleton } from './WalletActivitySkeleton';
import { AccountReadFailure } from './AccountReadFailure';
import { MissingValue } from './MissingValue';
import styles from './WalletActivity.module.css';
import filterStyles from './FilterSelect.module.css';

const GLYPHS: Record<ActivityGlyph, LucideIcon> = {
  send: ArrowUpRight, receive: ArrowDownLeft, swap: ArrowLeftRight, move: ArrowLeftRight, long: TrendingUp,
  short: TrendingDown, earn: PiggyBank, borrow: Landmark, approve: ShieldCheck, contract: Code,
};

export default function WalletActivity({ walletAddress, compact = false, inDialog = false }: { walletAddress: Address; compact?: boolean; inDialog?: boolean }) {
  // Keep query subscriptions and draft storage reads outside the search input's render cycle.
  const activity = useWalletActivity(walletAddress);
  return <ActivityFeed key={walletAddress.toLowerCase()} walletAddress={walletAddress} activity={activity}
    compact={compact || inDialog} inDialog={inDialog} />;
}

/**
 * The History page before the wallet is known: the feed's filters and search
 * in place (inactive), a day and five waiting rows, exactly as the live feed
 * draws its first read, so the page does not change shape when it arrives.
 */
export function HistoryFeedSkeleton() {
  return <section className={styles.section} data-full-history aria-label="Transaction history" aria-busy="true">
    <h2 className="sr-only">History</h2>
    <div className={styles.filters} aria-hidden="true" inert>
      {['All activity', 'All networks'].map(label => <div key={label} className={filterStyles.root}><button type="button" role="combobox" aria-expanded="false" tabIndex={-1} className={filterStyles.trigger}><span>{label}</span><ChevronDown size={16} aria-hidden="true" /></button></div>)}
      <label data-focus-field className={styles.search}><Search size={16} aria-hidden="true" /><input tabIndex={-1} placeholder="Search activity" readOnly /></label>
      <button type="button" tabIndex={-1} className={styles.refresh}><RefreshCw size={16} aria-hidden="true" /></button>
    </div>
    <span className={`skeleton ${styles.skeletonDay}`} aria-hidden="true" />
    <ActivityRowsSkeleton count={5} label="Loading history" />
  </section>;
}


function searchText(item: Activity): string {
  const { classification } = item;
  return [item.title, classification.summary, item.hash, classification.counterparty?.label, classification.counterparty?.address,
    ...[...classification.flowsIn, ...classification.flowsOut].flatMap((flow) => [flow.symbol, flowSymbolText(flow)])].join(' ').toLowerCase();
}

/** Rows grouped under local day headers, newest first. */
function byDay(rows: readonly Activity[]): { key: string; label: string; rows: Activity[] }[] {
  const groups: { key: string; label: string; rows: Activity[] }[] = [];
  for (const row of rows) {
    const key = activityDayKey(row.timestamp);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.rows.push(row);
    else groups.push({ key, label: activityDayLabel(row.timestamp), rows: [row] });
  }
  return groups;
}

function ActivityFeed({ walletAddress, activity, compact, inDialog }: {
  walletAddress: Address;
  activity: ReturnType<typeof useWalletActivity>;
  compact: boolean;
  inDialog: boolean;
}) {
  // Direct History visits need display prices independently of the wallet balance queries.
  useEffect(() => priceDemandRegistry.acquire(), []);
  const priceSnapshot = useUsdPrices();
  const [search, setSearch] = useState('');
  const [chain, setChain] = useState('all');
  const [filter, setFilter] = useState('all');
  const [showUnverified, setShowUnverified] = useState(false);
  const [selected, setSelected] = useState<Activity | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { data } = activity;
  // Each source keeps its identity between renders, so typing in search never re-explains the feed.
  const rows = useMemo(() => mergeWalletActivity(data.views, data.protocol?.items ?? [], data.transfers, walletAddress, {
    positionTransfers: data.positionTransfers ?? [], calls: data.calls ?? {},
  }), [data.views, data.protocol, data.transfers, data.positionTransfers, data.calls, walletAddress]);
  const query = search.trim().toLowerCase();
  const searching = query.length > 0;
  const searchIndex = useMemo(() => searching ? rows.map(searchText) : null, [rows, searching]);
  const { verified, unverified } = useMemo(() => {
    const verified: Activity[] = [];
    const unverified: Activity[] = [];
    for (const [index, item] of rows.entries()) {
      if (chain !== 'all' && String(item.chainId) !== chain) continue;
      // Indexed rows are mined transfers and belong with confirmed activity.
      if (filter !== 'all' && item.status !== filter && !(filter === 'confirmed' && item.status === 'indexed')) continue;
      if (searchIndex && !searchIndex[index].includes(query)) continue;
      if (item.spamSuspect) unverified.push(item);
      else verified.push(item);
      if (compact && verified.length === 3) break;
    }
    return { verified, unverified };
  }, [rows, chain, filter, searchIndex, query, compact]);
  const open = useCallback((item: Activity, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    setSelected(item);
    setDetailOpen(true);
  }, []);
  const drafts = data.drafts ?? [];
  const settledWithoutRows = !activity.isPending && rows.length === 0;
  const unavailable = settledWithoutRows && data.partial;
  const empty = settledWithoutRows && !data.partial;
  const narrowed = Boolean(query) || filter !== 'all' || chain !== 'all';
  // The wallet dialog keeps its own History row, so it only previews rows that exist.
  if (inDialog && !activity.isPending && !data.partial && verified.length === 0) return null;
  const retry = () => void Promise.allSettled([activity.refetch(), priceSnapshot.refresh()]);
  const waitingRows = <>{!compact && <span className={`skeleton ${styles.skeletonDay}`} aria-hidden="true" />}<ActivityRowsSkeleton count={compact ? 3 : 5} label="Loading history" /></>;
  const refresh = <button type="button" className={styles.refresh} aria-label="Refresh history" title="Refresh history" disabled={activity.isFetching} onClick={retry}>
    <RefreshCw size={16} className={activity.isFetching ? 'animate-spin' : ''} aria-hidden="true" />
  </button>;
  const list = (items: readonly Activity[]) => compact
    ? <ul className={styles.list}>{items.map((item) => <li key={item.id}><ActivityRow item={item} grouped={false} onOpen={open} /></li>)}</ul>
    : byDay(items).map((day) => <Fragment key={day.key}>
      <h3 className={styles.day}>{day.label}</h3>
      <ul className={styles.list}>{day.rows.map((item) => <li key={item.id}><ActivityRow item={item} grouped onOpen={open} /></li>)}</ul>
    </Fragment>);
  return <section className={styles.section} data-full-history={!compact || undefined} aria-label={compact ? 'Recent history' : 'Transaction history'}>
    {!compact ? <h2 className="sr-only">History</h2>
      : inDialog ? <SectionTitle level={3} right={<div className={styles.toolbar}>{refresh}</div>}>History</SectionTitle>
      : <div className={styles.previewHeader}>
        {empty && <History size={20} aria-hidden="true" />}
        <div>
          <h2>History</h2>
          {empty && <p>No activity yet</p>}
        </div>
        <div className={styles.toolbar}>
          <Link href="/history" aria-label="View all history">View all<ChevronRight size={14} aria-hidden="true" /></Link>
          {refresh}
        </div>
      </div>}
    {!compact && <div className={styles.filters}>
      <FilterSelect label="Activity status" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All activity' }, { value: 'confirmed', label: 'Confirmed' }, { value: 'pending', label: 'Pending' }, { value: 'failed', label: 'Failed' }]} />
      <FilterSelect label="Activity network" value={chain} onChange={setChain} options={[{ value: 'all', label: 'All networks' }, { value: '1', label: 'Ethereum' }, { value: '8453', label: 'Base' }]} />
      <label data-focus-field className={styles.search}><Search size={16} aria-hidden="true" /><input aria-label="Search activity" placeholder="Search activity" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      {refresh}
    </div>}
    {!compact && drafts.length > 0 && <details className={styles.drafts}><summary>Drafts <span>({drafts.length})</span></summary>
      {drafts.map((draft) => <div key={draft.id}><span>{operationTitle(draft.operation)}</span><small>Unsubmitted</small>
        <Link href={signatureDraftResumePath(draft)}>Continue</Link><button type="button" aria-label="Dismiss" title="Dismiss draft" onClick={() => { cancelSignatureRequiredDraft(draft.id); void activity.refetch(); }}><X size={16} aria-hidden="true" /></button></div>)}
    </details>}
    {activity.isPending && rows.length === 0 ? waitingRows
      : unavailable ? <AccountReadFailure label="History unavailable" onRetry={retry} retrying={activity.isFetching}>{waitingRows}</AccountReadFailure>
      : verified.length > 0 ? list(verified)
      : empty ? !compact && <div className={styles.empty}>
        <History size={24} aria-hidden="true" />
        <strong>No activity yet</strong>
        <Link href="/qr">Receive assets</Link>
      </div>
      : narrowed && !unverified.length ? <div className={styles.empty}>
        <strong>No matching activity</strong>
        <button type="button" onClick={() => { setSearch(''); setFilter('all'); setChain('all'); }}>Clear filters</button>
      </div>
      : <div className={styles.empty} data-compact={compact || undefined}>
        <strong>{narrowed ? 'Only unverified matches' : 'Only unverified tokens'}</strong>
        {!showUnverified && <span>These tokens may be spam.</span>}
      </div>}
    {rows.length > 0 && data.partial && <AccountReadFailure label="Some history unavailable" onRetry={retry} retrying={activity.isFetching}><ActivityRowsSkeleton count={1} label="History" /></AccountReadFailure>}
    {!compact && (loadingMore ? <ActivityRowsSkeleton count={1} label="Loading older history" />
      : loadMoreFailed && <AccountReadFailure label="Older history unavailable"><ActivityRowsSkeleton count={1} label="Older history" /></AccountReadFailure>)}
    {!compact && activity.hasMore && <button type="button" className={styles.more} disabled={loadingMore} onClick={() => {
      setLoadingMore(true); setLoadMoreFailed(false);
      void activity.loadMore().catch(() => setLoadMoreFailed(true)).finally(() => setLoadingMore(false));
    }} aria-busy={loadingMore}>{loadingMore ? <><RefreshCw size={16} className="animate-spin" aria-hidden="true" />Loading more…</> : loadMoreFailed ? 'Try again' : 'Load more'}</button>}
    {!compact && unverified.length > 0 && <>
      <button type="button" className={styles.unverifiedToggle} aria-expanded={showUnverified} onClick={() => setShowUnverified((value) => !value)}>
        {showUnverified ? 'Hide' : 'Show'} unverified ({unverified.length})<ChevronDown size={16} aria-hidden="true" data-open={showUnverified || undefined} />
      </button>
      {showUnverified && <div className={styles.unverifiedList}>
        <p>These tokens may be spam. Avoid links in token names.</p>
        {list(unverified)}
      </div>}
    </>}
    {selected && <ActivityDetail key={selected.id} item={rows.find((item) => item.id === selected.id) ?? selected} open={detailOpen}
      onClose={() => setDetailOpen(false)} triggerRef={triggerRef} prices={priceSnapshot} />}
  </section>;
}

function priceFor(flow: ActivityFlow, prices: UsdPriceSnapshot): number | null {
  if (!flow.verified || flow.decimals === null) return null;
  return usdValueForUnits(flow.amountRaw, flow.decimals, freshDisplayPrice(prices, flow.symbol as FxTokenKey));
}

/** Display-only rounding matches review/receipts; original exact values stay available. */
function displayLegAmount(leg: ActivityLeg) {
  if (leg.flow.amount === null) return <MissingValue width="sm" status="unavailable" label="Token amount unavailable" />;
  const display = readableReviewAmount(leg.flow.exact ?? leg.flow.amount);
  return `${display.shortened ? '≈ ' : ''}${leg.direction === 'in' ? '+' : '−'}${display.value}`;
}

function displayLegText(leg: ActivityLeg) {
  return <>{displayLegAmount(leg)} {flowSymbolText(leg.flow)}</>;
}

function MissingActivityUsd({ loading }: { loading: boolean }) {
  return <MissingValue width="sm" loading={loading} label={loading ? 'Loading current USD value' : 'Current USD value unavailable'} />;
}

type Secondary = { text: React.ReactNode; tone?: 'warn' | 'danger'; title?: string };

/** Exact signed amount for a title tooltip. */
const exactLegText = (leg: ActivityLeg) => `${leg.direction === 'in' ? '+' : '−'}${leg.flow.exact ?? leg.flow.amount ?? '?'} ${flowSymbolText(leg.flow)}${leg.flow.verified ? '' : ' (unverified)'}`;

/** The right side of a row: a signed headline amount and one quiet line beneath it. Never blank. */
function rowOutcome(item: Activity): { primary?: ActivityLeg; secondary?: Secondary } {
  const { classification } = item;
  const { primary, others } = activityLegs(classification);
  if (item.status === 'pending') return { primary, secondary: { text: item.statusLabel || 'Pending', tone: 'warn' } };
  if (item.status === 'failed') return { primary, secondary: { text: 'Failed', tone: 'danger' } };
  if (primary && !primary.flow.verified) return { primary, secondary: { text: 'Unverified token', tone: 'warn' } };
  if (item.statusLabel === 'Source confirmed') return { primary, secondary: { text: 'Source confirmed' } };
  if (others.length) {
    return { primary, secondary: {
      text: <>{others.slice(0, 2).map((leg, index) => <Fragment key={`${leg.direction}:${leg.flow.token ?? 'native'}`}>
        {index > 0 && ' · '}{displayLegText(leg)}{!leg.flow.verified && ' (unverified)'}</Fragment>)}{others.length > 2 && ` · +${others.length - 2} more`}</>,
      title: others.map(exactLegText).join(' · '),
    } };
  }
  if (primary) return { primary, secondary: { text: <ActivityUsd flow={primary.flow} unlimited={classification.approval?.unlimited} /> } };
  if (classification.approval?.unlimited) return { primary, secondary: { text: 'Unlimited' } };
  return { secondary: { text: item.statusLabel || (item.status === 'indexed' ? 'No tokens moved' : 'Confirmed') } };
}

// Price updates only need to repaint the estimate, not the token marks or activity details.
function ActivityUsd({ flow, unlimited }: { flow: ActivityFlow; unlimited?: boolean }) {
  const prices = useUsdPrices();
  const usd = priceFor(flow, prices);
  if (usd === null) return unlimited ? 'Unlimited' : <MissingActivityUsd loading={prices.status === 'loading'} />;
  const value = formatUsd(usd);
  return <><span title={`${value} at current prices`}>{value}</span><span className="sr-only"> at current prices</span></>;
}

function TokenMark({ symbol, size }: { symbol: string; size: number }) {
  if (symbol === UNVERIFIED_TOKEN_ICON) return <span className={styles.unverifiedMark} style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }}>?</span>;
  return <TokenIcon symbol={symbol} size={size} />;
}

/** One or two token marks with a small badge naming the action. Decorative: the row text says it all. */
function ActivityIcon({ classification, size = 40 }: { classification: ActivityClassification; size?: number }) {
  const Glyph = GLYPHS[classification.glyph];
  const [first, second] = classification.icons;
  const pair = Math.round(size * 0.72);
  return <span className={styles.icon} style={{ width: size, height: size }} aria-hidden="true">
    {!first ? <span className={styles.glyphOnly} data-tone={classification.kind === 'failed' ? 'danger' : undefined}><Glyph size={Math.round(size * 0.45)} strokeWidth={2} /></span>
      : !second ? <TokenMark symbol={first} size={size} />
      : <><span className={styles.pairBack}><TokenMark symbol={first} size={pair} /></span><span className={styles.pairFront}><TokenMark symbol={second} size={pair} /></span></>}
    {first && <span className={styles.badge} data-tone={classification.kind === 'failed' ? 'danger' : undefined}><Glyph size={11} strokeWidth={2.6} /></span>}
  </span>;
}

const ActivityRow = memo(function ActivityRow({ item, grouped, onOpen }: {
  item: Activity;
  grouped: boolean;
  onOpen: (item: Activity, trigger: HTMLButtonElement) => void;
}) {
  const { classification } = item;
  const { primary, secondary } = rowOutcome(item);
  const network = networkName(item.chainId);
  const party = classification.counterparty?.label;
  const time = activityRelativeTime(item.timestamp, Date.now(), grouped);
  return <button type="button" className={styles.row} onClick={event => onOpen(item, event.currentTarget)}>
    <ActivityIcon classification={classification} />
    <span className={styles.label}>
      <strong>{item.title}</strong>
      <span className={styles.meta} title={[party, network, time].filter(Boolean).join(' · ')}>
        {party && <span className={styles.counterparty}>{party} · </span>}
        {(!party || item.chainId === 8453) && <span className={styles.network} data-base={item.chainId === 8453 || undefined}>{network} · </span>}
        <time>{time}</time>
      </span>
    </span>
    <span className={styles.outcome}>
      {primary && <strong className={styles.amount} data-direction={primary.direction} title={exactLegText(primary)}>{displayLegText(primary)}</strong>}
      {secondary && <span className={styles.secondary} data-tone={secondary.tone} title={secondary.title ?? (typeof secondary.text === 'string' ? secondary.text : undefined)}>{secondary.text}</span>}
    </span>
    <ChevronRight size={15} className={styles.chevron} aria-hidden="true" />
  </button>;
});

const explorerHost = (chainId: 1 | 8453) => chainId === 1 ? 'https://etherscan.io' : 'https://basescan.org';

function ExplorerLink({ href, children, label }: { href: string; children: React.ReactNode; label?: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label}
    onClick={(event) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && openExternalLink(href)) event.preventDefault(); }}>
    {children}<ExternalLink size={14} aria-hidden="true" />
  </a>;
}

function FlowList({ label, legs, prices }: { label: string; legs: ActivityLeg[]; prices: UsdPriceSnapshot }) {
  return <section className={styles.flows} aria-label={label}>
    <h3>{label}</h3>
    <ul>{legs.map((leg) => {
      const usd = priceFor(leg.flow, prices);
      return <li key={`${leg.direction}:${leg.flow.token ?? 'native'}`} className={styles.flow}>
        <span className={styles.flowMark} aria-hidden="true"><TokenMark symbol={leg.flow.verified ? leg.flow.symbol : UNVERIFIED_TOKEN_ICON} size={40} /></span>
        <span className={styles.flowAmount}>
          <strong data-direction={leg.direction} title={leg.flow.exact ?? undefined}>{displayLegAmount(leg)} <span className={styles.flowUnit} title={leg.flow.token ?? undefined}>{flowSymbolText(leg.flow)}</span></strong>
          <span className={styles.flowMeta}>
            {leg.flow.verified && <small>{usd !== null ? `${formatUsd(usd)} at current prices` : <MissingActivityUsd loading={prices.status === 'loading'} />}</small>}
            {!leg.flow.verified && <span className={styles.unverified}>Unverified</span>}
          </span>
        </span>
      </li>;
    })}</ul>
  </section>;
}

function counterpartyTerm(classification: ActivityClassification): string {
  const kind = classification.kind === 'failed' ? classification.attempted : classification.kind;
  if (kind === 'send') return 'To';
  if (kind === 'receive' || kind === 'bridgeIn') return 'From';
  if (kind === 'approve') return 'Spender';
  return 'With';
}

function ActivityDetail({ item, open, onClose, triggerRef, prices }: { item: Activity; open: boolean; onClose: () => void; triggerRef: React.RefObject<HTMLButtonElement | null>; prices: UsdPriceSnapshot }) {
  const simulation = useTransactionEvidence() === 'simulation';
  const closeRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  const ref = useOverlayDialog<HTMLDivElement>({ open, onClose, triggerRef, initialFocusRef: closeRef });
  const present = useExitPresence(open, item.id);
  const view = item.recovery;
  const { classification } = item;
  const receipt = useQuery({ queryKey: ['activity-receipt', item.chainId, item.hash],
    enabled: open && !view, staleTime: 300_000, gcTime: 600_000, retry: false, refetchOnWindowFocus: false,
    queryFn: () => loadActivityReceipt(item.chainId, item.hash as Hex),
  });
  const indexedReceipt = !view ? receipt.data : undefined;
  const failed = indexedReceipt?.status === 'failed' || item.status === 'failed';
  const legs = activityLegs(classification);
  const all = [...(legs.primary ? [legs.primary] : []), ...legs.others];
  const sent = failed ? [] : all.filter((leg) => leg.direction === 'out');
  const received = failed ? [] : all.filter((leg) => leg.direction === 'in');
  const costWei = view?.receiptExecutionCostWei ?? indexedReceipt?.executionCost;
  const cost = costWei !== undefined ? formatActivityAmount(costWei, 18) : null;
  const status = indexedReceipt ? indexedReceipt.status === 'confirmed' ? 'Confirmed' : 'Failed' : item.statusLabel;
  const receiptState = receipt.isFetching && !view ? 'loading' : 'unavailable';
  const statusTone = indexedReceipt?.status ?? item.status;
  // Only amounts that rounding changed need their exact value spelled out.
  const rounded = [...sent, ...received].filter((leg) => leg.flow.exact !== null && (leg.flow.exact !== leg.flow.amount?.replace(/,/g, '') || readableReviewAmount(leg.flow.exact).shortened));
  const exactLine = rounded.map((leg) => `${leg.direction === 'in' ? '+' : '−'}${leg.flow.exact} ${flowSymbolText(leg.flow)}${leg.flow.verified ? '' : ' (unverified)'}`).join(', ');
  const counterparty = classification.counterparty;
  const bridge = view?.record.bridge;
  const explorer = `${explorerHost(item.chainId)}/tx/${item.hash}`;
  const simpleTransfer = (classification.kind === 'send' || classification.kind === 'receive')
    && counterparty && all.length === 1 && all[0].flow.verified;
  const showSummary = failed || (!simpleTransfer && item.status === 'indexed' && indexedReceipt?.status !== 'confirmed') || item.status === 'pending' || item.statusLabel === 'Source confirmed'
    || (sent.length === 0 && received.length === 0)
    || (view !== undefined && view.verification !== 'receipt');
  if (!present || typeof document === 'undefined') return null;
  return createPortal(<div className={styles.backdrop} data-state={open ? 'open' : 'closed'} inert={!open} aria-hidden={!open || undefined} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={ref} role="dialog" aria-modal="true" aria-label="Transaction details" className={styles.sheet}>
      <span className={styles.handle} aria-hidden="true" />
      <header>
        <ActivityIcon classification={classification} size={44} />
        <div><h2>{classification.title}</h2>{showSummary && <p>{failed && !view ? `This transaction failed on ${networkName(item.chainId)}. Nothing moved except the network fee.` : classification.summary}</p>}</div>
        <button ref={closeRef} type="button" aria-label="Close transaction details" onClick={onClose}><X size={20} aria-hidden="true" /></button>
      </header>
      <div className={styles.detailBody}>
        {sent.length > 0 && <FlowList label={item.status === 'pending' ? 'Sending' : 'You sent'} legs={sent} prices={prices} />}
        {received.length > 0 && <FlowList label={item.status === 'pending' ? 'Receiving' : 'You received'} legs={received} prices={prices} />}
        <dl className={styles.facts}>
          {classification.approval && <div><dt>Allowance</dt><dd>{classification.approval.unlimited ? 'Unlimited'
          : classification.approval.amount !== null ? `${classification.approval.amount} ${classification.approval.verified ? classification.approval.token : 'tokens'}` : <MissingValue status="unavailable" label="Allowance amount unavailable" />}</dd></div>}
          {counterparty && <div><dt>{counterpartyTerm(classification)}</dt><dd className={styles.party}>
            {counterparty.known && <span>{counterparty.label}</span>}
            <ExplorerLink href={`${explorerHost(item.chainId)}/address/${counterparty.address}`} label={`View ${counterparty.known ? counterparty.label : compactAddress(counterparty.address)} on ${item.chainId === 1 ? 'Etherscan' : 'Basescan'}`}>
              <span title={counterparty.address}>{compactAddress(counterparty.address)}</span>
            </ExplorerLink>
          </dd></div>}
          <div><dt>Network</dt><dd><span className={styles.factIcon} aria-hidden="true"><ChainIcon chainId={item.chainId} size={18} /></span>{networkName(item.chainId)}</dd></div>
          {(!view || costWei !== undefined || item.status !== 'pending') && <div className={styles.cost}><dt>{item.chainId === 8453 ? 'Execution cost' : 'Network cost'}</dt><dd>
            {cost && costWei !== undefined ? <span title={`${formatUnits(costWei, 18)} ETH`}>{cost} ETH<AmountUsd amount={formatUnits(costWei, 18)} symbol="ETH" receipt /></span>
              : <MissingValue width="md" status={receiptState} label={`Transaction cost ${receiptState}`} />}
          </dd></div>}
          <div><dt>Status</dt><dd data-status={statusTone}>{status || <MissingValue width="md" status={receiptState} label={`Receipt status ${receiptState}`} />}</dd></div>
          <div><dt>Date</dt><dd>{new Date(item.timestamp).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>
          <div><dt>Transaction</dt><dd>{simulation ? <span>Simulated receipt</span> : <ExplorerLink href={explorer} label={`View transaction ${compactAddress(item.hash)} on ${item.chainId === 1 ? 'Etherscan' : 'Basescan'}`}>{compactAddress(item.hash)}</ExplorerLink>}</dd></div>
        </dl>
        {exactLine && <div className={styles.exact}>
          <div><small>Exact amounts</small><code>{exactLine}</code></div>
          <button type="button" aria-label={copied ? 'Exact amounts copied' : 'Copy exact amounts'} title="Copy exact amounts" onClick={async () => {
            if (await copyText(exactLine)) { setCopied(true); setTimeout(() => setCopied(false), 1_800); }
          }}>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}</button>
        </div>}
        {item.positions.length > 0 && <div className={styles.positionLinks}>{item.positions.map((position) => <Link key={`${position.poolAddress}:${position.positionId}`} href={`/positions?position=${encodeURIComponent(`${position.market}:${position.side}:${position.positionId}`)}`}>{position.market} {position.side} #{position.positionId}<ChevronRight size={16} aria-hidden="true" /></Link>)}</div>}
        {view && <details className={styles.technical}><summary>Show more</summary>
          <dl className={styles.facts}><div><dt>To</dt><dd title={view.record.to}>{compactAddress(view.record.to)}</dd></div>
            {view.receiptBlockNumber !== undefined && <div><dt>Block</dt><dd>{view.receiptBlockNumber.toString()}</dd></div>}</dl>
          {view.verification !== 'receipt' && <p>{view.message}</p>}
          {item.chainId === 8453 && cost && <p>The execution cost covers Base gas only; the L1 data and operator fees are not included.</p>}
        </details>}
        {open && bridge && view?.status === 'confirmed' && <BridgeTracker sourceChain={item.chainId === 1 ? 'Ethereum' : 'Base'} destinationChain={bridge.destinationChainId === 1 ? 'Ethereum' : 'Base'}
          token={bridge.bridgeToken ?? 'Bridge asset'} amount={formatActivityAmount(BigInt(bridge.amountLD), 18) ?? ''} sourceTxHash={view.record.hash} status="source_confirmed" sourceOftAddress={bridge.sourceOftAddress} destinationOftAddress={bridge.destinationOftAddress}
          recipient={bridge.recipient} sourceSender={view.record.walletAddress} amountLD={BigInt(bridge.amountLD)} minAmountLD={BigInt(bridge.minAmountLD)} destinationBaselineBlock={BigInt(bridge.destinationBaselineBlock)} autoStart />}
      </div>
      <footer>{!view && receipt.isError && <button type="button" disabled={receipt.isFetching} onClick={() => void receipt.refetch()}>Retry receipt</button>}
        <button type="button" onClick={onClose}>Close</button></footer>
    </div>
  </div>, document.body);
}
