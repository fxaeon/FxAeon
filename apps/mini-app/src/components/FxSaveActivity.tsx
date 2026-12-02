'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import { erc20Abi, formatUnits, zeroAddress, type PublicClient } from 'viem';
import { getEthereumClient } from '@/lib/fx/clients';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import { formatSignificantDecimal } from '@/lib/amount';
import { VaultSheet } from '@/app/earn/VaultControls';
import TokenIcon from './TokenIcon';
import styles from './SavingsWorkspace.module.css';

const transfer = erc20Abi.find(event => event.type === 'event' && event.name === 'Transfer')!;
const filters = ['All', 'Mint', 'Burn', 'Transfer'] as const;
const pageSize = 4;

async function recentShareTransfers(signal: AbortSignal) {
  const client = getEthereumClient() as unknown as Pick<PublicClient, 'getBlock' | 'getLogs'>;
  const head = await client.getBlock({ blockTag: 'finalized' });
  signal.throwIfAborted();
  const logs = await client.getLogs({
    address: FX_SAVE_TOKEN_ADDRESS, event: transfer, strict: true,
    fromBlock: head.number > 511n ? head.number - 511n : 0n, toBlock: head.number,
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
  if (!stamp.data) return <span>Block {event.block.toString()}</span>;
  const time = new Date(stamp.data);
  return <time dateTime={time.toISOString()} title={time.toUTCString()}>{time.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hour12: false })}</time>;
}

function TransferList({ events }: { events: VaultEvent[] }) {
  const [filter, setFilter] = useState<typeof filters[number]>('All');
  const [page, setPage] = useState(1);
  const matches = filter === 'All' ? events : events.filter(event => event.kind === filter);
  const pages = Math.ceil(matches.length / pageSize);
  const current = Math.max(1, Math.min(page, pages));
  return <>
    <div role="group" aria-label="Event type" className={styles.eventFilters}>{filters.map(kind =>
      <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => { setFilter(kind); setPage(1); }}>{kind}</button>)}</div>
    <table className={styles.events}>
      <thead><tr><th scope="col" title="UTC">Date</th><th scope="col">Type</th><th scope="col">Amount</th><th scope="col">Transaction</th></tr></thead>
      <tbody>{matches.slice((current - 1) * pageSize, current * pageSize).map(event => <tr key={`${event.hash}:${event.index}`}>
        <td><BlockTime event={event} /></td><td>{event.kind}</td>
        <td title={`${event.amount} fxSAVE`}><TokenIcon symbol="fxSAVE" size={14} /> <b data-kind={event.kind}>{event.kind === 'Mint' ? '+' : event.kind === 'Burn' ? '−' : ''}{formatSignificantDecimal(event.amount, 6)}</b> fxSAVE</td>
        <td><a href={`https://etherscan.io/tx/${event.hash}`} target="_blank" rel="noopener noreferrer" aria-label={`View transaction ${event.hash} on Etherscan`}><span>{event.hash.slice(0, 6)}…{event.hash.slice(-4)}</span><ExternalLink size={11} /></a></td>
      </tr>)}</tbody>
    </table>
    {!matches.length && <p role="status">{events.length ? 'No matching share events.' : 'No share transfers in this block range.'}</p>}
    {pages > 1 && <div className={styles.pager}>
      <button type="button" disabled={current <= 1} aria-label="Previous page" onClick={() => setPage(current - 1)}><ArrowLeft size={15} /></button>
      <span aria-live="polite">{pages ? `${current} of ${pages}` : '0 pages'}</span>
      <button type="button" disabled={current >= pages} aria-label="Next page" onClick={() => setPage(current + 1)}><ArrowRight size={15} /></button>
    </div>}
  </>;
}

/** Finalized public vault events. No access to the personal wallet journal. */
export function FxSaveActivity() {
  const query = useQuery({ queryKey: ['fxsave-finalized-share-events', FX_SAVE_TOKEN_ADDRESS],
    queryFn: ({ signal }) => recentShareTransfers(signal), staleTime: 60_000, retry: false });
  const list = query.isError ? <div role="status">Share activity unavailable <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching}>Retry</button></div>
    : !query.data ? <p role="status">Reading share transfers…</p> : <TransferList events={query.data} />;
  return <section className={styles.activityCard} aria-label="Vault share activity">
    <header><h3>Recent Vault Activity</h3>
      <VaultSheet label="All transactions" title="All transactions">
        <p>Vault share events in the latest 512 finalized Ethereum blocks.</p>
        {list}
        <a href={`https://etherscan.io/token/${FX_SAVE_TOKEN_ADDRESS}`} target="_blank" rel="noopener noreferrer">Full transfer history on Etherscan <ExternalLink size={13} /></a>
      </VaultSheet>
    </header>
    <p>Share transfers across the vault · Latest 512 finalized blocks</p>
    {list}
  </section>;
}
