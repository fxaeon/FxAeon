'use client';

import { useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import { erc20Abi, formatUnits, zeroAddress, type PublicClient } from 'viem';
import { getEthereumClient } from '@/lib/fx/clients';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import { formatSignificantDecimal } from '@/lib/amount';
import { VaultSheet } from '@/app/earn/VaultControls';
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
  batches: { transactions: VaultTransaction[] }[]; hasOlder: boolean; loadingOlder: boolean; olderFailed: boolean; loadOlder: () => void;
}) {
  const [filter, setFilter] = useState<typeof filters[number]>('All');
  const [starts, setStarts] = useState([0]);
  const matches = useMemo(() => batches.flatMap(batch => batch.transactions.filter(tx =>
    filter === 'All' || tx.events.some(event => event.kind === filter)
  )), [batches, filter]);
  // A new offset only becomes active once matching rows arrive. An empty or
  // failed scan keeps the current rows visible; Back returns to their exact offset.
  const availableStarts = starts.filter(start => start < matches.length);
  const start = availableStarts.at(-1) ?? 0;
  const visible = matches.slice(start, start + pageSize);
  const next = start + visible.length;
  const cachedNext = next < matches.length;
  const canAdvance = cachedNext || (hasOlder && !loadingOlder);
  const advance = () => {
    if (!canAdvance) return;
    if (next > start) setStarts([...availableStarts, next]);
    if (!cachedNext) loadOlder();
  };
  return <div className={styles.eventList}>
    <div role="group" aria-label="Transactions containing event type" className={styles.eventFilters}>{filters.map(kind =>
      <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => { setFilter(kind); setStarts([0]); }}>{kind}</button>)}</div>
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
    {!cachedNext && olderFailed && <span role="status">Older transactions unavailable.</span>}
    <div className={styles.pager}>
      <button type="button" aria-disabled={availableStarts.length <= 1} aria-label="Previous page" onClick={() => {
        if (availableStarts.length > 1) setStarts(availableStarts.slice(0, -1));
      }}><ArrowLeft size={15} /></button>
      <span aria-live="polite">{visible.length ? `Transactions ${start + 1}–${next} of ${matches.length} loaded` : ''}</span>
      <button type="button" className={styles.olderButton} aria-disabled={!canAdvance} onClick={advance}>
        {cachedNext ? <>Next page <ArrowRight size={15} /></> : loadingOlder ? 'Reading older transactions…' : olderFailed ? 'Retry older transactions' : hasOlder ? 'Load older transactions' : 'End of history'}
      </button>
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
    loadOlder={() => void query.fetchNextPage({ cancelRefetch: false })} />
    : query.isError ? <div className={styles.eventStatus} role="status">Activity unavailable <button type="button" aria-label="Retry vault activity" onClick={() => void query.refetch()} disabled={query.isFetching}>{query.isFetching ? 'Retrying…' : 'Retry'}</button></div>
    : <p className={styles.eventStatus} role="status">Reading share events…</p>;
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
