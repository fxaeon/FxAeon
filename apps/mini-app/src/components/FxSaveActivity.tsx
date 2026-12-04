'use client';

import { useId, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import { erc20Abi, formatUnits, zeroAddress, type PublicClient } from 'viem';
import { getEthereumClient } from '@/lib/fx/clients';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import { formatSignificantDecimal } from '@/lib/amount';
import { VaultSheet } from '@/app/earn/VaultControls';
import { MissingValue } from './MissingValue';
import styles from './SavingsWorkspace.module.css';

const transfer = erc20Abi.find(event => event.type === 'event' && event.name === 'Transfer')!;
const filters = ['All', 'Mint', 'Burn', 'Transfer'] as const;
const pageSize = 10;
const scanBlocks = 2_000n;
const maxRangesPerBatch = 4;
// Ethereum deployment of the fxSAVE proxy. Never search before its creation.
const deploymentBlock = 22_067_293n;
const scanContext = 'Finalized Ethereum transactions involving fxSAVE shares, newest first. Each transaction lists its share events in execution order. Mint creates shares, burn destroys shares, and transfer moves existing shares between addresses.';

async function readShareRange(client: Pick<PublicClient, 'getLogs'>, fromBlock: bigint, toBlock: bigint) {
  const logs = await client.getLogs({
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

type VaultTransaction = {
  hash: `0x${string}`; block: bigint; blockHash: `0x${string}`;
  events: { index: number; kind: Exclude<typeof filters[number], 'All'>; amount: string; from: string; to: string }[];
};

async function recentShareTransfers(cursor: bigint | null, signal: AbortSignal) {
  const client = getEthereumClient() as unknown as Pick<PublicClient, 'getBlock' | 'getLogs'>;
  let end = cursor ?? (await client.getBlock({ blockTag: 'finalized' })).number;
  const transactions: VaultTransaction[] = [];
  for (let range = 0; range < maxRangesPerBatch && end >= deploymentBlock && transactions.length < pageSize; range++) {
    signal.throwIfAborted();
    const start = end - scanBlocks + 1n > deploymentBlock ? end - scanBlocks + 1n : deploymentBlock;
    transactions.push(...await readShareRange(client, start, end));
    end = start - 1n;
  }
  signal.throwIfAborted();
  return { transactions, next: end >= deploymentBlock ? end : undefined };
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
  return <time dateTime={time.toISOString()} title={time.toUTCString()}>{time.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hour12: false })} UTC</time>;
}

function TransferList({ batches, hasOlder, loadingOlder, olderFailed, loadOlder }: {
  batches: { transactions: VaultTransaction[] }[]; hasOlder: boolean; loadingOlder: boolean; olderFailed: boolean; loadOlder: () => Promise<VaultTransaction[]>;
}) {
  const rangeId = useId();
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
  const [forwardText, forwardLabel] = cachedNext ? ['Next', 'Next page']
    : loadingOlder ? ['Older', 'Reading older transactions']
    : olderFailed ? ['Retry', 'Retry older transactions']
    : hasOlder ? ['Older', 'Load older transactions'] : ['End', 'End of history'];
  return <div className={styles.eventList}>
    <div role="group" aria-label="Transactions containing event type" className={styles.eventFilters}>{filters.map(kind =>
      <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => { setFilter(kind); setNavigation({ starts: [0], index: 0 }); }}>{kind}</button>)}</div>
    {visible.length > 0 && <table className={styles.events}>
      <thead><tr><th scope="col">Event</th><th scope="col">Amount <span>(fxSAVE)</span></th>
        <th scope="col"><span className="sr-only">Transaction</span><span aria-hidden="true">Tx</span></th></tr></thead>
      {visible.map(tx => <tbody key={tx.hash}>{tx.events.map((event, index) => <tr key={event.index}>
        <td><strong title={`From ${event.from} to ${event.to}`}>{event.kind}</strong>{index === 0 && <small><BlockTime event={tx} /></small>}</td>
        <td title={`${event.amount} fxSAVE`} data-kind={event.kind}>{event.kind === 'Mint' ? '+' : event.kind === 'Burn' ? '−' : ''}{formatSignificantDecimal(event.amount, 6)}</td>
        {index === 0 && <td rowSpan={tx.events.length}><a href={`https://etherscan.io/tx/${tx.hash}`} target="_blank" rel="noopener noreferrer" aria-label={`View transaction ${tx.hash} on Etherscan (opens in a new tab)`}><span>{tx.hash.slice(0, 6)}…{tx.hash.slice(-4)}</span><ExternalLink size={14} aria-hidden="true" /></a></td>}
      </tr>)}</tbody>)}
    </table>}
    {!visible.length && <p className={styles.eventStatus} role="status">{filter === 'All' ? 'No share events in the scanned blocks.' : `No ${filter.toLowerCase()} transactions in the scanned blocks.`}</p>}
    <div className={styles.pager} role="group" aria-label="Vault activity pages">
      <div id={rangeId} className={styles.pageRange} aria-live="polite" aria-atomic="true">
        <span className="sr-only">Transactions </span>
        {visible.length > 0 && <>{start + 1}–{next} of </>}
        {matches.length} loaded
        {!cachedNext && olderFailed && <span className="sr-only" role="status">Older transactions unavailable.</span>}
        {!cachedNext && !hasOlder && <small>End of history</small>}
      </div>
      <div className={styles.pageControls}>
        <button type="button" aria-disabled={index === 0} aria-label="Previous page" aria-describedby={rangeId}
          onClick={() => { if (index > 0) setNavigation({ starts, index: index - 1 }); }}>
          <ArrowLeft size={15} aria-hidden="true" /> Prev
        </button>
        <button type="button" aria-disabled={!canAdvance} aria-label={forwardLabel} aria-describedby={rangeId} onClick={advance}>
          {forwardText} <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>;
}

/** Finalized public vault events. No access to the personal wallet journal. */
export function FxSaveActivity() {
  const query = useInfiniteQuery({
    queryKey: ['fxsave-finalized-share-events', FX_SAVE_TOKEN_ADDRESS],
    initialPageParam: null as bigint | null,
    queryFn: ({ pageParam, signal }) => recentShareTransfers(pageParam, signal),
    getNextPageParam: last => last.next, staleTime: 60_000, retry: false,
    refetchOnWindowFocus: false,
  });
  const list = query.data ? <TransferList batches={query.data.pages}
    hasOlder={query.hasNextPage} loadingOlder={query.isFetchingNextPage} olderFailed={query.isFetchNextPageError}
    loadOlder={async () => {
      const result = await query.fetchNextPage({ cancelRefetch: false });
      return result.isSuccess ? result.data.pages.at(-1)?.transactions ?? [] : [];
    }} />
    : <div className={styles.activityPlaceholder}>
      <div role="status" aria-label={query.isFetching ? 'Reading share events' : 'Vault activity unavailable'}>
        {[0, 1, 2].map(row => <div key={row} aria-hidden="true">
          {(['md', 'lg', 'sm'] as const).map(width => <MissingValue key={width} width={width} announce={false} status={query.isFetching ? 'loading' : 'unavailable'} />)}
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
  </section>;
}
