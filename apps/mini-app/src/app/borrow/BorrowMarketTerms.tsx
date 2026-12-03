'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatUnits } from 'viem';
import { Copy, ExternalLink } from 'lucide-react';
import { useOracleObservation } from '@/lib/fx/useOracleObservation';
import { usePoolCapacity } from '@/lib/fx/usePoolCapacity';
import { getEthereumClient, assertPublicClientChain } from '@/lib/fx/clients';
import { LIQUIDATION_QUOTE_TTL_MS, readLiquidationQuote } from '@/lib/fx/liquidationQuote';
import { withReadDeadline } from '@/lib/fx/readFacade';
import { copyText } from '@/lib/clipboard';
import { tokenAddress, type UiMarket } from '@/app/trade/fxUi';
import { formatUsdPrice } from '@/lib/prices';
import { formatBorrowBasisPoints } from '@/components/review/borrowLimitPresentation';
import TokenIcon from '@/components/TokenIcon';
import { MissingValue } from '@/components/MissingValue';
import product from '@/components/ProductUI.module.css';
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
    ? result.data.ratio : null;
}

export function BorrowMarketTerms({ market, collateral, poolMax, formMax, rebalance }: {
  market: UiMarket; collateral: readonly string[]; poolMax: string | null; formMax: string | null; rebalance: bigint | null;
}) {
  const oracle = useOracleObservation(market, 'long');
  const capacity = usePoolCapacity(market, 'long');
  const pool = capacity.value;
  const [copyStatus, setCopyStatus] = useState('');
  const loanAddress = tokenAddress('fxUSD');
  return <section className={styles.termsCard} aria-label="Borrowing details">
    <header className={styles.detailHeading}><h3>Market &amp; Risk</h3>
      <a href="https://fx.aladdin.club/v2/fxmint" target="_blank" rel="noopener noreferrer">f(x) Advanced <ExternalLink size={13} /></a>
    </header>
    <dl className={styles.factRows}>
      <div><dt>Loan Asset</dt><dd><TokenIcon symbol="fxUSD" size={16} />fxUSD
        <button type="button" aria-label="Copy fxUSD address" title={loanAddress} onClick={async () => setCopyStatus(await copyText(loanAddress) ? 'Copied' : loanAddress)}><Copy size={14} /></button><span role="status">{copyStatus}</span></dd></div>
      <div><dt>Collateral Assets</dt><dd>{collateral.join(' · ')}</dd></div>
    </dl>
    <dl className={styles.factRows} aria-label="Borrowing limits">
      <div><dt>Max Origination LTV</dt><dd title={formMax ? `Guarded form borrowing limit: ${formMax}` : undefined}>{poolMax ?? 'Unavailable'}</dd></div>
      <div><dt>Rebalance Brake Threshold (LLTV)</dt><dd>{rebalance !== null ? formatUnits(rebalance, 16) + '%' : 'Unavailable'}</dd></div>
    </dl>
    <dl className={styles.factRows} aria-label="Pool observations">
      <div><dt>Oracle Price</dt><dd>{oracle.value ? `1 ${oracle.value.token} = ${formatUsdPrice(oracle.value.usd)}` : <MissingValue status={oracle.status === 'loading' ? 'loading' : 'unavailable'} label="Pool oracle price" />}</dd></div>
      <div><dt>Pool Utilization</dt><dd title={pool ? formatUnits(pool.debtBalance, 18) + ' of ' + formatUnits(pool.debtCapacity, 18) + ' fxUSD' : undefined}>{pool && pool.debtCapacity > 0n ? formatBorrowBasisPoints((pool.debtBalance * 10000n + pool.debtCapacity - 1n) / pool.debtCapacity) : <MissingValue status={capacity.status === 'loading' ? 'loading' : 'unavailable'} label="Pool debt utilization" />}</dd></div>
    </dl>
    <nav className={product.resourceActions} aria-label="Borrowing guides">
      <a href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/rebalancing-the-position-liquidation-brake" target="_blank" rel="noopener noreferrer">Rebalancing guide <ExternalLink size={14} aria-hidden="true" /></a>
      <a href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/fees" target="_blank" rel="noopener noreferrer">Borrowing fees <ExternalLink size={14} aria-hidden="true" /></a>
    </nav>
  </section>;
}
