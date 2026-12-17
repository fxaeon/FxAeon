'use client';

import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ExternalLink, LoaderCircle, RotateCw } from 'lucide-react';
import { formatUnits, type PublicClient } from 'viem';
import { getEthereumClient } from '@/lib/fx/clients';
import { activityRangeStart, readShareRange, takeActivityStartup } from '@/lib/fxSaveActivityQuery';
import { readFxSaveFinalizedHead } from '@/lib/fxSaveFinalizedHead';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import {
  ACTIVITY_DEPLOYMENT_BLOCK as deploymentBlock, ACTIVITY_PAGE_SIZE as pageSize,
  firstPageWithOlder, netOutcome, readActivitySnapshot, saveActivitySnapshot,
  type TransactionOutcome, type VaultTransaction,
} from '@/lib/fxSaveActivityCache';
import { formatSignificantDecimal } from '@/lib/amount';
import { VaultSheet } from '@/app/earn/VaultControls';
import { MissingValue } from './MissingValue';
import TokenIcon from './TokenIcon';
import styles from './SavingsWorkspace.module.css';

const filters = ['All', 'Mint', 'Burn', 'Transfer'] as const;
const maxRangesPerBatch = 4;
const scanContext = 'Finalized Ethereum transactions involving fxSAVE shares, newest first. Mint and Burn show the net change in supply. For transfers, each recipient’s net gain counts once.';

type ScanCursor = { end: bigint; ranges: number; target: number };

async function recentShareTransfers(cursor: ScanCursor | null, signal: AbortSignal, cache: QueryClient) {
  const startup = cursor === null ? takeActivityStartup() : undefined;
  const readAt = startup?.readAt ?? Date.now();
  const warmedHead = await startup?.head.catch(() => undefined);
  signal.throwIfAborted();
  const head = cursor?.end ?? warmedHead ?? await readFxSaveFinalizedHead();
  let end = head;
  const budget = cursor?.ranges ?? maxRangesPerBatch;
  const target = cursor?.target ?? pageSize;
  const transactions: VaultTransaction[] = [];
  let ranges = 0;
  while (ranges < budget && end >= deploymentBlock && transactions.length < target) {
    signal.throwIfAborted();
    const start = activityRangeStart(end);
    // Exact finalized intervals can be reused across retries and head refreshes.
    const toBlock = end;
    const confirmed = await cache.fetchQuery({
      queryKey: ['fxsave-finalized-share-range', FX_SAVE_TOKEN_ADDRESS, start.toString(), toBlock.toString()],
      queryFn: async () => {
        const warmed = toBlock === warmedHead ? await startup?.firstRange.catch(() => undefined) : undefined;
        return warmed ?? readShareRange(start, toBlock);
      },
      staleTime: Infinity, retry: false,
    });
    // A remounted observer can still use the shared range after this scan stops.
    signal.throwIfAborted();
    transactions.push(...confirmed);
    end = start - 1n;
    ranges++;
    // Commit the first populated interval immediately so its rows and dates can render.
    if (cursor === null && transactions.length) break;
  }
  signal.throwIfAborted();
  const fillFirstPage = cursor === null && end >= deploymentBlock && ranges < budget
    && transactions.length > 0 && transactions.length < target;
  const next = end < deploymentBlock ? undefined : {
    end, ranges: fillFirstPage ? budget - ranges : maxRangesPerBatch,
    target: fillFirstPage ? target - transactions.length : pageSize,
  };
  return { transactions, next, fillFirstPage, head, readAt };
}

const blockDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function BlockTime({ event }: { event: VaultTransaction }) {
  const stamp = useQuery({
    queryKey: ['fxsave-block-date', event.blockHash],
    queryFn: async () => {
      const client = getEthereumClient() as unknown as Pick<PublicClient, 'getBlock'>;
      const block = await client.getBlock({ blockHash: event.blockHash });
      return Number(block.timestamp) * 1000;
    }, staleTime: Infinity, retry: false,
  });
  if (stamp.data === undefined) {
    return stamp.isError ? <span>Block {event.block.toString()}</span>
      : <MissingValue width="lg" label="Loading transaction date" announce={false} />;
  }
  const time = new Date(stamp.data);
  const iso = time.toISOString();
  const label = time.toUTCString();
  return <time dateTime={iso} title={label} aria-label={label}>
    <span>{blockDate.format(time)}</span>{' '}
    <span>{iso.slice(11, 16)} <span className={styles.timezone}>UTC</span></span>
  </time>;
}

function TransactionRow({ outcome, tableId }: { outcome: TransactionOutcome; tableId: string }) {
  const { tx, kind, amount } = outcome;
  const groupId = `${tableId}-${tx.hash}`;
  const dateId = `${groupId}-date`;
  const eventId = `${groupId}-event`;
  const amountId = `${groupId}-amount`;
  const sign = kind === 'Mint' ? '+' : kind === 'Burn' ? '−' : '';
  const exact = amount === null ? null : formatUnits(amount, 18);
  const label = exact === null ? 'Net transfer amount unavailable' : `${sign}${exact} fxSAVE`;
  const [whole, fraction] = exact === null ? [] : formatSignificantDecimal(exact).split('.');
  return <tbody>
    <tr>
      <th id={dateId} scope="rowgroup" headers={`${tableId}-date`} className={styles.txDate}>
        <BlockTime event={tx} />
      </th>
      <th id={eventId} scope="row" headers={`${dateId} ${groupId} ${tableId}-event`}>{kind}</th>
      <td id={amountId} headers={`${dateId} ${groupId} ${eventId} ${tableId}-amount`} data-kind={kind}
        title={label} aria-label={label}>
        {exact === null ? <MissingValue width="sm" status="unavailable" label={label} announce={false} /> :
          <span className={styles.eventAmount}>
            <strong>{sign}{whole}{fraction && <span className={styles.eventFraction}>.{fraction}</span>}</strong>{' '}
            <span className={styles.eventUnit}><span aria-hidden="true"><TokenIcon symbol="fxSAVE" size={13} /></span>fxSAVE</span>
          </span>}
      </td>
      <th id={groupId} scope="rowgroup" headers={`${tableId}-tx`} className={styles.txLink}>
        <a href={`https://etherscan.io/tx/${tx.hash}`} title={tx.hash} target="_blank" rel="noopener noreferrer"
          aria-describedby={amountId}
          aria-label={`View transaction ${tx.hash} on Etherscan (opens in a new tab)`}>
          <span>0x{tx.hash.slice(2, 6)}…{tx.hash.slice(-4)}</span>
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      </th>
    </tr>
  </tbody>;
}

function ActivitySkeleton({ loading }: { loading: boolean }) {
  return <tbody aria-hidden="true">
    {[0, 1, 2, 3].map(row => <tr key={row}>
      <th className={styles.txDate}><MissingValue width="lg" loading={loading} announce={false} /></th>
      <th><MissingValue width="sm" loading={loading} announce={false} /></th>
      <td><MissingValue width="md" loading={loading} announce={false} /></td>
      <td className={styles.txLink}><MissingValue width="xs" loading={loading} announce={false} /></td>
    </tr>)}
  </tbody>;
}

function TransferList({ batches, hasOlder, loadingOlder, olderFailed, loadOlder, savedOnly, retry, onFilter }: {
  onFilter?: (filtered: boolean) => void;
  retry?: () => void;
  savedOnly?: boolean; batches: { transactions: VaultTransaction[] }[] | undefined; hasOlder: boolean; loadingOlder: boolean; olderFailed: boolean; loadOlder: () => Promise<VaultTransaction[]>;
}) {
  const rangeId = useId();
  const tableId = useId();
  const [filter, setFilter] = useState<typeof filters[number]>('All');
  const [navigation, setNavigation] = useState({ starts: [0], index: 0 });
  const outcomes = useMemo(() => batches?.flatMap(batch => batch.transactions.map(netOutcome)) ?? [], [batches]);
  const matches = filter === 'All' ? outcomes : outcomes.filter(outcome => outcome.kind === filter);
  // Keep both edges of a visited page. A later scan may follow a partial page.
  const starts = navigation.starts.filter(offset => offset < matches.length);
  const index = Math.max(0, Math.min(navigation.index, starts.length - 1));
  const start = starts[index] ?? 0;
  const next = starts[index + 1] ?? Math.min(start + pageSize, matches.length);
  const visible = matches.slice(start, next);
  const cachedNext = next < matches.length;
  const canAdvance = cachedNext || (hasOlder && !loadingOlder);
  const advance = async () => {
    if (!canAdvance) return;
    if (!cachedNext) {
      const older = await loadOlder();
      if (!older.some(tx => filter === 'All' || netOutcome(tx).kind === filter)) return;
    }
    if (next === start) return;
    // A filter change or a Back press during the read owns the new position.
    setNavigation(current => current !== navigation ? current : {
      starts: starts[index + 1] === next ? starts : [...starts, next], index: index + 1,
    });
  };
  const [ForwardIcon, forwardLabel] = cachedNext ? [ChevronRight, 'Next page'] as const
    : savedOnly ? loadingOlder ? [LoaderCircle, 'Reading share events'] as const : [RotateCw, 'Retry vault activity'] as const
    : loadingOlder ? [LoaderCircle, 'Reading older transactions'] as const
    : olderFailed ? [RotateCw, 'Retry older transactions'] as const
    : [ChevronRight, hasOlder ? 'Load older transactions' : 'End of history'] as const;
  return <div className={styles.eventList}>
    <div role="group" aria-label="Filter by net outcome" className={styles.eventFilters}>{filters.map(kind =>
      <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => {
        onFilter?.(kind !== 'All');
        setFilter(kind);
        setNavigation({ starts: [0], index: 0 });
      }}>{kind}</button>)}</div>
    {(!batches || visible.length > 0) && <div className={styles.tableScroll}
      role={batches ? 'region' : 'status'} tabIndex={batches ? 0 : undefined}
      aria-label={batches ? 'Vault activity table' : loadingOlder ? 'Reading share events' : 'Vault activity unavailable'}>
      <table className={styles.events} aria-hidden={!batches} aria-label="Vault share activity">
        <colgroup><col className={styles.dateColumn} /><col className={styles.eventColumn} /><col /><col className={styles.txColumn} /></colgroup>
        <thead><tr>
          <th scope="col" id={`${tableId}-date`}>Date</th>
          <th scope="col" id={`${tableId}-event`}>Outcome</th>
          <th scope="col" id={`${tableId}-amount`}><span className={styles.amountHeading}>Net (fxSAVE)</span></th>
          <th scope="col" id={`${tableId}-tx`} aria-label="Transaction">Tx</th>
        </tr></thead>
        {!batches && <ActivitySkeleton loading={loadingOlder} />}
        {visible.map(outcome => <TransactionRow key={outcome.tx.hash} outcome={outcome} tableId={tableId} />)}
      </table>
    </div>}
    {batches && !visible.length && <p className={styles.eventStatus} role="status">{filter === 'All' ? 'No share events in the scanned blocks.' : `No ${filter.toLowerCase()} transactions in the scanned blocks.`}</p>}
    {!batches ? <div className={styles.pager}>
      {retry && <button type="button" aria-label="Retry vault activity" title="Retry vault activity" onClick={retry}>
        <RotateCw size={16} aria-hidden="true" />
      </button>}
    </div> : <div className={styles.pager} role="group" aria-label="Vault activity pages">
      <button type="button" aria-disabled={index === 0} aria-label="Previous page" title="Previous page" aria-describedby={rangeId}
        onClick={() => { if (index > 0) setNavigation({ starts, index: index - 1 }); }}>
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      {visible.length > 0 && <span className={styles.pageNumber} aria-current="page"><span className="sr-only">Page </span>{index + 1}</span>}
      <button type="button" aria-disabled={!canAdvance} aria-label={forwardLabel} title={forwardLabel} aria-describedby={rangeId} onClick={advance}>
        <ForwardIcon size={16} aria-hidden="true" />
      </button>
      <div id={rangeId} className="sr-only" aria-live="polite" aria-atomic="true">
        Transactions{' '}
        {visible.length > 0 && <>{start + 1}–{next} of </>}
        {matches.length} loaded
        {!cachedNext && olderFailed && <span role="status"> Older transactions unavailable.</span>}
        {!cachedNext && !hasOlder && <span> End of history</span>}
      </div>
    </div>}
  </div>;
}

/** Finalized public vault events. No access to the personal wallet journal. */
export const FxSaveActivity = memo(function FxSaveActivity() {
  const query = useInfiniteQuery({
    queryKey: ['fxsave-finalized-share-events', FX_SAVE_TOKEN_ADDRESS],
    initialPageParam: null as ScanCursor | null,
    queryFn: ({ pageParam, signal, client }) => recentShareTransfers(pageParam, signal, client),
    getNextPageParam: last => last.next, staleTime: 60_000, retry: false,
    refetchOnWindowFocus: false,
  });
  const fillingFirstPage = query.data?.pages.length === 1 && query.data.pages[0].fillFirstPage;
  const { fetchNextPage, isFetching, isError } = query;
  useEffect(() => {
    if (fillingFirstPage && !isFetching && !isError) void fetchNextPage({ cancelRefetch: false });
  }, [fillingFirstPage, isFetching, isError, fetchNextPage]);

  const [saved] = useState(() => readActivitySnapshot());
  const first = query.data?.pages[0];
  const continuation = first?.fillFirstPage ? query.data?.pages[1] : undefined;
  useEffect(() => {
    if (!first) return;
    saveActivitySnapshot({ head: first.head, readAt: first.readAt,
      transactions: first.transactions.concat(continuation?.transactions ?? []) },
    first.fillFirstPage && !continuation ? first.next?.end : undefined);
  }, [first, continuation]);

  // A saved page is only a display fallback. Never seed the query's freshness or its RPC cursor.
  const savedOnly = !first && Boolean(saved);
  const batches = useMemo(() => {
    if (!query.data) return saved ? [{ transactions: saved.transactions }] : undefined;
    if (!saved || !fillingFirstPage || !first?.next) return query.data.pages;
    // Keep the older confirmed rows visible until the continuation covers those blocks.
    return [{ transactions: firstPageWithOlder(first.transactions, first.next.end, saved) }];
  }, [query.data, saved, fillingFirstPage, first]);

  const activity = useRef<HTMLElement>(null);
  const [reservedHeight, setReservedHeight] = useState(0);
  // A shorter result at the end of the page would clamp scrollTop and move the
  // filters under the pointer. Reserve only the visible space outside the card.
  function keepFiltersInPlace(filtered: boolean) {
    const bounds = activity.current?.getBoundingClientRect();
    setReservedHeight(filtered && bounds ? Math.min(bounds.height, window.innerHeight - bounds.top) : 0);
  }

  const list = (onFilter?: (filtered: boolean) => void) => <TransferList onFilter={onFilter} batches={batches} savedOnly={savedOnly}
    retry={query.isError && !query.isFetching ? () => void query.refetch() : undefined}
    hasOlder={savedOnly || query.hasNextPage} loadingOlder={query.isFetching || Boolean((savedOnly || fillingFirstPage) && !query.isError)} olderFailed={query.isFetchNextPageError}
    loadOlder={async () => {
      if (savedOnly) {
        await query.refetch();
        return [];
      }
      const result = await query.fetchNextPage({ cancelRefetch: false });
      // Retrying the automatic fill completes the current page in place.
      return result.isSuccess && !fillingFirstPage ? result.data.pages.at(-1)?.transactions ?? [] : [];
    }} />;
  return <section ref={activity} aria-label="Vault share activity" aria-description={scanContext}
    style={{ minHeight: reservedHeight ? `min(${reservedHeight}px, 100svh)` : undefined }}>
    <div className={styles.activityCard}>
      <header><h3>Recent Vault Activity</h3>
        <VaultSheet label={<span><span className={styles.historyPrefix}>Transaction </span>history</span>} title="Transaction history">
          <p>{scanContext}</p>
          {list()}
          <a href={`https://etherscan.io/token/${FX_SAVE_TOKEN_ADDRESS}`} target="_blank" rel="noopener noreferrer">Full transfer history on Etherscan <ExternalLink size={13} /></a>
        </VaultSheet>
      </header>
      {list(keepFiltersInPlace)}
      {query.isRefetchError && <div className={styles.eventStatus}>
        <button type="button" aria-label="Retry vault activity" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</button>
      </div>}
    </div>
  </section>;
});
