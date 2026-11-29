'use client';

import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { erc20Abi, formatUnits, zeroAddress, type PublicClient } from 'viem';
import { getEthereumClient } from '@/lib/fx/clients';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import { formatSignificantDecimal } from '@/lib/amount';
import styles from './SavingsWorkspace.module.css';

const transfer = erc20Abi.find(event => event.type === 'event' && event.name === 'Transfer')!;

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
  ).slice(0, 8);
}

/** Vault-wide share events, independent of the connected wallet's activity journal. */
export function FxSaveActivity() {
  const query = useQuery({ queryKey: ['fxsave-finalized-transfers', FX_SAVE_TOKEN_ADDRESS],
    queryFn: ({ signal }) => recentShareTransfers(signal), staleTime: 60_000, retry: false });
  return <section className={styles.activityCard} aria-label="Vault share activity">
    <header><h3>Recent share transfers</h3>
      <a href={`https://etherscan.io/token/${FX_SAVE_TOKEN_ADDRESS}`} target="_blank" rel="noopener noreferrer">All transfers <ExternalLink size={12} aria-hidden="true" /></a>
    </header>
    <p>Latest 512 finalized Ethereum blocks</p>
    {query.isError ? <div role="status">Share activity unavailable <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching}>Retry</button></div>
      : !query.data ? <p role="status">Reading share transfers…</p>
      : query.data.length === 0 ? <p>No share transfers in this block range.</p>
      : <ul>{query.data.map(log => {
        const amount = formatUnits(log.args.value, 18);
        const kind = log.args.from === zeroAddress ? 'Mint' : log.args.to === zeroAddress ? 'Burn' : 'Transfer';
        return <li key={`${log.transactionHash}:${log.logIndex}`}>
          <span>{kind}<small>Block {log.blockNumber.toLocaleString('en-US')}</small></span>
          <strong title={`${amount} fxSAVE`}>{formatSignificantDecimal(amount, 6)} fxSAVE</strong>
          <a href={`https://etherscan.io/tx/${log.transactionHash}`} target="_blank" rel="noopener noreferrer" aria-label={`View transaction ${log.transactionHash} on Etherscan`}><ExternalLink size={14} aria-hidden="true" /></a>
        </li>;
      })}</ul>}
  </section>;
}
