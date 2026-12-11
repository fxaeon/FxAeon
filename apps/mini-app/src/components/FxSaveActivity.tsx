'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ExternalLink, LoaderCircle, RotateCw } from 'lucide-react';
import { erc20Abi, formatUnits, zeroAddress, type PublicClient } from 'viem';
import { getEthereumClient, getVaultActivityLogClient } from '@/lib/fx/clients';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import { ACTIVITY_DEPLOYMENT_BLOCK as deploymentBlock, ACTIVITY_PAGE_SIZE as pageSize, firstPageWithOlder, readActivitySnapshot, saveActivitySnapshot, type VaultTransaction } from '@/lib/fxSaveActivityCache';
import { groupDigits } from '@/lib/amount';
import { VaultSheet } from '@/app/earn/VaultControls';
import { MissingValue } from './MissingValue';
import TokenIcon from './TokenIcon';
import styles from './SavingsWorkspace.module.css';

const transfer = erc20Abi.find(event => event.type === 'event' && event.name === 'Transfer')!;
const filters = ['All', 'Mint', 'Burn', 'Transfer'] as const;
const scanBlocks = 2_000n;
const maxRangesPerBatch = 4;
const scanContext = 'Finalized Ethereum transactions involving fxSAVE shares, newest first. Each transaction lists its share events in execution order. Mint creates shares, burn destroys shares, and transfer moves existing shares between addresses.';

async function readShareRange(fromBlock: bigint, toBlock: bigint) {
  const logs = await getVaultActivityLogClient(fromBlock, toBlock).getLogs({
    address: FX_SAVE_TOKEN_ADDRESS, event: transfer, strict: true, fromBlock, toBlock,
  });
  const transactions = new Map<string, VaultTransaction>();
  for (const log of logs.filter(log => !log.removed).sort((a, b) =>
    a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1
  )) {
    const hash = log.transactionHash;
    const transaction: VaultTransaction = transactions.get(hash) ?? { hash, block: log.blockNumber, blockHash: log.blockHash, events: [] };
    transaction.events.push({
      index: log.logIndex, from: log.args.from, to: log.args.to,
      kind: log.args.from === zeroAddress ? 'Mint' : log.args.to === zeroAddress ? 'Burn' : 'Transfer',
      amount: formatUnits(log.args.value, 18),
    });
    transactions.set(hash, transaction);
  }
  return Array.from(transactions.values()).reverse();
}

type ScanCursor = { end: bigint; ranges: number; target: number };

async function recentShareTransfers(cursor: ScanCursor | null, signal: AbortSignal, cache: QueryClient) {
  const client = getEthereumClient() as unknown as Pick<PublicClient, 'getBlock'>;
  let end = cursor?.end ?? (await client.getBlock({ blockTag: 'finalized' })).number;
  const head = end;
  const readAt = Date.now();
  const budget = cursor?.ranges ?? maxRangesPerBatch;
  const target = cursor?.target ?? pageSize;
  const transactions: VaultTransaction[] = [];
  let ranges = 0;
  while (ranges < budget && end >= deploymentBlock && transactions.length < target) {
    signal.throwIfAborted();
    const start = end - scanBlocks + 1n > deploymentBlock ? end - scanBlocks + 1n : deploymentBlock;
    // Exact finalized intervals can be reused across retries and head refreshes.
    const toBlock = end;
    const confirmed = await cache.fetchQuery({
      queryKey: ['fxsave-finalized-share-range', FX_SAVE_TOKEN_ADDRESS, start.toString(), toBlock.toString()],
      queryFn: () => readShareRange(start, toBlock),
      staleTime: Infinity, retry: false,
    });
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

function BlockTime({ event }: { event: VaultTransaction }) {
  const stamp = useQuery({
    queryKey: ['fxsave-block-date', event.blockHash],
    queryFn: async () => {
      const client = getEthereumClient() as unknown as Pick<PublicClient, 'getBlock'>;
      const block = await client.getBlock({ blockHash: event.blockHash });
      return Number(block.timestamp) * 1000;
    }, staleTime: Infinity, retry: false,
  });
  if (stamp.data === undefined) return <span>Block {event.block.toString()}</span>;
  const time = new Date(stamp.data);
  return <time dateTime={time.toISOString()} title={time.toUTCString()} aria-label={time.toUTCString()}>
    <span>{time.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span>{' '}
    <span>{time.toISOString().slice(11, 16)} UTC</span>
  </time>;
}

function TransactionGroup({ tx, tableId }: { tx: VaultTransaction; tableId: string }) {
  const groupId = `${tableId}-${tx.hash}`;
  const dateId = `${groupId}-date`;
  return <tbody>
    {tx.events.map((event, index) => {
      const sign = event.kind === 'Mint' ? '+' : event.kind === 'Burn' ? '−' : '';
      const [whole, fraction] = groupDigits(event.amount).split('.');
      const eventId = `${groupId}-${event.index}`;
      return <tr key={event.index}>
        {index === 0 && <th id={dateId} scope="rowgroup" rowSpan={tx.events.length} headers={`${tableId}-date`} className={styles.txDate}>
          <BlockTime event={tx} />
        </th>}
        <th id={eventId} scope="row" headers={`${dateId} ${groupId} ${tableId}-event`} title={event.from && event.to ? `From ${event.from} to ${event.to}` : undefined}>
          {event.kind}
        </th>
        <td headers={`${dateId} ${groupId} ${eventId} ${tableId}-amount`} title={`${event.amount} fxSAVE`} data-kind={event.kind}>
          <span className={styles.eventAmount}>
            <strong>
              {sign}{whole}{fraction && <span className={styles.eventFraction}>.{fraction}</span>}
            </strong>{' '}<span className={styles.eventUnit}><span aria-hidden="true"><TokenIcon symbol="fxSAVE" size={13} /></span>fxSAVE</span>
          </span>
        </td>
        {index === 0 && <th id={groupId} scope="rowgroup" rowSpan={tx.events.length} headers={`${tableId}-tx`} className={styles.txLink}>
          <a href={`https://etherscan.io/tx/${tx.hash}`} target="_blank" rel="noopener noreferrer"
            aria-label={`View transaction ${tx.hash} on Etherscan (opens in a new tab)`}>
            <span>0x{tx.hash.slice(2, 6)}…{tx.hash.slice(-4)}</span>
          </a>
        </th>}
      </tr>;
    })}
  </tbody>;
}

function TransferList({ batches, hasOlder, loadingOlder, olderFailed, loadOlder, savedOnly }: {
  savedOnly?: boolean; batches: { transactions: VaultTransaction[] }[]; hasOlder: boolean; loadingOlder: boolean; olderFailed: boolean; loadOlder: () => Promise<VaultTransaction[]>;
}) {
  const rangeId = useId();
  const tableId = useId();
  const [filter, setFilter] = useState<typeof filters[number]>('All');
  const [navigation, setNavigation] = useState({ starts: [0], index: 0 });
  const matches = useMemo(() => batches.flatMap(batch => batch.transactions.filter(tx =>
    filter === 'All' || tx.events.some(event => event.kind === filter)
  )), [batches, filter]);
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
      if (!older.some(tx => filter === 'All' || tx.events.some(event => event.kind === filter))) return;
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
    <div role="group" aria-label="Transactions containing event type" className={styles.eventFilters}>{filters.map(kind =>
      <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => { setFilter(kind); setNavigation({ starts: [0], index: 0 }); }}>{kind}</button>)}</div>
    {visible.length > 0 && <div className={styles.tableScroll} role="region" aria-label="Vault activity table" tabIndex={0}>
      <table className={styles.events} aria-label="Vault share activity">
        <colgroup><col className={styles.dateColumn} /><col className={styles.eventColumn} /><col /><col className={styles.txColumn} /></colgroup>
        <thead><tr>
          <th scope="col" id={`${tableId}-date`}>Date</th>
          <th scope="col" id={`${tableId}-event`}>Event</th>
          <th scope="col" id={`${tableId}-amount`}>Amount <span>(fxSAVE)</span></th>
          <th scope="col" id={`${tableId}-tx`} aria-label="Transaction">Tx</th>
        </tr></thead>
        {visible.map(tx => <TransactionGroup key={tx.hash} tx={tx} tableId={tableId} />)}
      </table>
    </div>}
    {!visible.length && <p className={styles.eventStatus} role="status">{filter === 'All' ? 'No share events in the scanned blocks.' : `No ${filter.toLowerCase()} transactions in the scanned blocks.`}</p>}
    <div className={styles.pager} role="group" aria-label="Vault activity pages">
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
    </div>
  </div>;
}

/** Finalized public vault events. No access to the personal wallet journal. */
export function FxSaveActivity() {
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

  const [saved, setSaved] = useState<ReturnType<typeof readActivitySnapshot>>();
  useEffect(() => { setSaved(readActivitySnapshot()); }, []);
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

  const list = batches ? <TransferList batches={batches} savedOnly={savedOnly}
    hasOlder={savedOnly || query.hasNextPage} loadingOlder={query.isFetching || Boolean((savedOnly || fillingFirstPage) && !query.isError)} olderFailed={query.isFetchNextPageError}
    loadOlder={async () => {
      if (savedOnly) {
        await query.refetch();
        return [];
      }
      const result = await query.fetchNextPage({ cancelRefetch: false });
      // Retrying the automatic fill completes the current page in place.
      return result.isSuccess && !fillingFirstPage ? result.data.pages.at(-1)?.transactions ?? [] : [];
    }} />
    : <div className={styles.activityPlaceholder}>
      <div role="status" aria-label={query.isFetching ? 'Reading share events' : 'Vault activity unavailable'}>
        {[0, 1, 2].map(row => <div className={styles.placeholderGroup} key={row} aria-hidden="true">
          {(['md', 'sm', 'lg'] as const).map(width => <MissingValue key={width} width={width} announce={false} status={query.isFetching ? 'loading' : 'unavailable'} />)}
        </div>)}
      </div>
      {query.isError && !query.isFetching && <button type="button" aria-label="Retry vault activity" onClick={() => void query.refetch()}>Retry</button>}
    </div>;
  return <section className={styles.activityCard} aria-label="Vault share activity" aria-description={scanContext}>
    <header><h3>Recent Vault Activity</h3>
      <VaultSheet label="Transaction history" title="Transaction history">
        <p>{scanContext}</p>
        {list}
        <a href={`https://etherscan.io/token/${FX_SAVE_TOKEN_ADDRESS}`} target="_blank" rel="noopener noreferrer">Full transfer history on Etherscan <ExternalLink size={13} /></a>
      </VaultSheet>
    </header>
    {list}
    {query.isRefetchError && <div className={styles.eventStatus}>
      <button type="button" aria-label="Retry vault activity" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</button>
    </div>}
  </section>;
}
