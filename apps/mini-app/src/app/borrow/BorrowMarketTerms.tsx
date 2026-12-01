'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatUnits } from 'viem';
import { Copy, ExternalLink } from 'lucide-react';
import { useOracleObservation } from '@/lib/fx/useOracleObservation';
import { usePoolCapacity } from '@/lib/fx/usePoolCapacity';
import { FX_ORACLES } from '@/lib/fx/oracleComparison';
import { getEthereumClient, assertPublicClientChain } from '@/lib/fx/clients';
import { LIQUIDATION_QUOTE_TTL_MS, readLiquidationQuote } from '@/lib/fx/liquidationQuote';
import { withReadDeadline } from '@/lib/fx/readFacade';
import { copyText } from '@/lib/clipboard';
import { tokenAddress, type UiMarket } from '@/app/trade/fxUi';
import { formatUsdPrice } from '@/lib/prices';
import { formatBorrowBasisPoints } from '@/components/review/borrowLimitPresentation';
import TokenIcon from '@/components/TokenIcon';
import { MissingValue } from '@/components/MissingValue';
import styles from '@/components/BorrowWorkspace.module.css';

export function useBorrowRebalance(market: UiMarket, enabled: boolean) {
  const result = useQuery({
    queryKey: ['borrow-rebalance', market], enabled,
    queryFn: () => withReadDeadline((async () => {
      const client = getEthereumClient();
      await assertPublicClientChain(client, 1);
      const quote = await readLiquidationQuote({ market, side: 'long', client });
      if (!quote?.rebalanceRatio) throw new Error('Rebalance threshold unavailable');
      return { market, ratio: BigInt(quote.rebalanceRatio), readAt: quote.readAt };
    })()),
    // Expire from read start. A delayed response never renews an old threshold.
    staleTime: query => Math.max(0, (query.state.data?.readAt ?? 0) + LIQUIDATION_QUOTE_TTL_MS - query.state.dataUpdatedAt),
    refetchInterval: LIQUIDATION_QUOTE_TTL_MS, retry: false,
  });
  return enabled && !result.isError && !result.isStale && result.data?.market === market
    && Date.now() >= result.data.readAt && Date.now() - result.data.readAt < LIQUIDATION_QUOTE_TTL_MS
    ? formatUnits(result.data.ratio, 16) + '%' : null;
}

export function BorrowMarketTerms({ market, collateral, poolMax, formMax, rebalance }: {
  market: UiMarket; collateral: readonly string[]; poolMax: string | null; formMax: string | null; rebalance: string | null;
}) {
  const oracle = useOracleObservation(market, 'long');
  const capacity = usePoolCapacity(market, 'long');
  const pool = capacity.value;
  const [copyStatus, setCopyStatus] = useState('');
  const loanAddress = tokenAddress('fxUSD');
  return <section className={styles.termsCard} aria-label="Borrowing details">
    <header className={styles.detailHeading}><h3>Borrowing terms &amp; risk</h3>
      <a href="https://fx.aladdin.club/v2/fxmint" target="_blank" rel="noopener noreferrer">f(x) Advanced <ExternalLink size={13} /></a>
    </header>
    <dl className={styles.factRows}>
      <div><dt>Form borrowing limit</dt><dd>{formMax ?? 'Unavailable'}</dd></div>
      <div><dt>Pool maximum LTV</dt><dd>{poolMax ?? 'Unavailable'}</dd></div>
      <div><dt>Rebalance threshold</dt><dd>{rebalance ?? 'Unavailable'}</dd></div>
    </dl>
    <p className={styles.riskNote}>At the rebalance threshold, f(x) can use collateral to repay part of your debt. A further price drop can still trigger liquidation.{' '}
      <a href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/rebalancing-the-position-liquidation-brake" target="_blank" rel="noopener noreferrer">Borrowing details <ExternalLink size={12} /></a>
    </p>
    <details className={styles.rateComponents}><summary>Pool details</summary><dl className={styles.factRows}>
      <div><dt>Loan asset</dt><dd><TokenIcon symbol="fxUSD" size={18} />fxUSD
        <button type="button" aria-label="Copy fxUSD address" title={loanAddress} onClick={async () => setCopyStatus(await copyText(loanAddress) ? 'Copied' : loanAddress)}><Copy size={15} /></button><span role="status">{copyStatus}</span></dd></div>
      <div><dt>Collateral assets</dt><dd>{collateral.join(' · ')}</dd></div>
      <div><dt>Oracle price</dt><dd>{oracle.value ? <a href={'https://etherscan.io/address/' + FX_ORACLES[market].long} target="_blank" rel="noopener noreferrer">{formatUsdPrice(oracle.value.usd)} per {oracle.value.token} <ExternalLink size={12} /></a> : <MissingValue status={oracle.status === 'loading' ? 'loading' : 'unavailable'} label="Pool oracle price" />}</dd></div>
      <div><dt>Realized bad debt</dt><dd>Not reported</dd></div>
      <div><dt>Debt capacity used</dt><dd title={pool ? formatUnits(pool.debtBalance, 18) + ' of ' + formatUnits(pool.debtCapacity, 18) + ' fxUSD' : undefined}>{pool && pool.debtCapacity > 0n ? formatBorrowBasisPoints((pool.debtBalance * 10000n + pool.debtCapacity - 1n) / pool.debtCapacity) : <MissingValue status={capacity.status === 'loading' ? 'loading' : 'unavailable'} label="Pool debt utilization" />}</dd></div>
    </dl></details>
  </section>;
}
