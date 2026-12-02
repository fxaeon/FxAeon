'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import { erc20Abi, formatUnits, zeroAddress, type PublicClient } from 'viem';
import { getEthereumClient } from '@/lib/fx/clients';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import { formatSignificantDecimal } from '@/lib/amount';
import { VaultSheet } from '@/app/earn/VaultControls';
import styles from './SavingsWorkspace.module.css';

const transfer = erc20Abi.find(event => event.type === 'event' && event.name === 'Transfer')!;
const filters = ['All', 'Mint', 'Burn', 'Transfer'] as const;
const pageSize = 4;
const scanBlocks = 512n;
const scanContext = `Vault-wide fxSAVE share events from the latest ${scanBlocks} finalized Ethereum blocks, newest first.`;

async function recentShareTransfers(signal: AbortSignal) {
  const client = getEthereumClient() as unknown as Pick<PublicClient, 'getBlock' | 'getLogs'>;
  const head = await client.getBlock({ blockTag: 'finalized' });
  signal.throwIfAborted();
  const logs = await client.getLogs({
    address: FX_SAVE_TOKEN_ADDRESS, event: transfer, strict: true,
    fromBlock: head.number >= scanBlocks ? head.number - scanBlocks + 1n : 0n, toBlock: head.number,
  });
  signal.throwIfAborted();
  return logs.filter(log => !log.removed).sort((a, b) =>
    a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : a.blockNumber < b.blockNumber ? 1 : -1
  ).map(log => ({
    hash: log.transactionHash, index: log.logIndex, block: log.blockNumber, blockHash: log.blockHash,
    kind: log.args.from === zeroAddress ? 'Mint' : log.args.to === zeroAddress ? 'Burn' : 'Transfer',
    amount: formatUnits(log.args.value, 18),
  }));
}

type VaultEvent = Awaited<ReturnType<typeof recentShareTransfers>>[number];

function BlockTime({ event }: { event: VaultEvent }) {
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

function TransferList({ events }: { events: VaultEvent[] }) {
  const [filter, setFilter] = useState<typeof filters[number]>('All');
  const [page, setPage] = useState(1);
  const matches = filter === 'All' ? events : events.filter(event => event.kind === filter);
  const pages = Math.ceil(matches.length / pageSize);
  const current = Math.max(1, Math.min(page, pages));
  return <div className={styles.eventList}>
    <div role="group" aria-label="Event type" className={styles.eventFilters}>{filters.map(kind =>
      <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => { setFilter(kind); setPage(1); }}>{kind}</button>)}</div>
    {matches.length > 0 && <table className={styles.events}>
      <thead><tr><th scope="col">Event</th><th scope="col">Amount <span>(fxSAVE)</span></th>
        <th scope="col"><span className="sr-only">Transaction</span><span aria-hidden="true">Tx</span></th></tr></thead>
      <tbody>{matches.slice((current - 1) * pageSize, current * pageSize).map(event => <tr key={`${event.hash}:${event.index}`}>
        <td><strong>{event.kind}</strong><small><BlockTime event={event} /></small></td>
        <td title={`${event.amount} fxSAVE`} data-kind={event.kind}>{event.kind === 'Mint' ? '+' : event.kind === 'Burn' ? '−' : ''}{formatSignificantDecimal(event.amount, 6)}</td>
        <td><a href={`https://etherscan.io/tx/${event.hash}`} target="_blank" rel="noopener noreferrer" aria-label={`View transaction ${event.hash} on Etherscan (opens in a new tab)`}><span>{event.hash.slice(0, 6)}…{event.hash.slice(-4)}</span><ExternalLink size={14} aria-hidden="true" /></a></td>
      </tr>)}</tbody>
    </table>}
    {!matches.length && <p className={styles.eventStatus} role="status">{events.length ? `No ${filter.toLowerCase()} events in this scan.` : 'No share events in the scanned blocks.'}</p>}
    {pages > 1 && <div className={styles.pager}>
      <button type="button" disabled={current <= 1} aria-label="Previous page" onClick={() => setPage(current - 1)}><ArrowLeft size={15} /></button>
      <span aria-live="polite">{`${current} of ${pages}`}</span>
      <button type="button" disabled={current >= pages} aria-label="Next page" onClick={() => setPage(current + 1)}><ArrowRight size={15} /></button>
    </div>}
  </div>;
}

/** Finalized public vault events. No access to the personal wallet journal. */
export function FxSaveActivity() {
  const query = useQuery({ queryKey: ['fxsave-finalized-share-events', FX_SAVE_TOKEN_ADDRESS],
    queryFn: ({ signal }) => recentShareTransfers(signal), staleTime: 60_000, retry: false });
  const list = query.isError ? <div className={styles.eventStatus} role="status">Share activity unavailable <button type="button" aria-label="Retry vault activity" onClick={() => void query.refetch()} disabled={query.isFetching}>{query.isFetching ? 'Retrying…' : 'Retry'}</button></div>
    : !query.data ? <p className={styles.eventStatus} role="status">Reading share events…</p> : <TransferList events={query.data} />;
  return <section className={styles.activityCard} aria-label="Vault share activity" aria-description={scanContext}>
    <header><h3>Recent Vault Activity</h3>
      <VaultSheet label="All transactions" title="All transactions">
        <p>{scanContext}</p>
        {list}
        <a href={`https://etherscan.io/token/${FX_SAVE_TOKEN_ADDRESS}`} target="_blank" rel="noopener noreferrer">Full transfer history on Etherscan <ExternalLink size={13} /></a>
      </VaultSheet>
    </header>
    {list}
  </section>;
}
