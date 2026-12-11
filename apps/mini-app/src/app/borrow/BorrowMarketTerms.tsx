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
import styles from './BorrowMarketDetails.module.css';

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
  const ratio = enabled && !result.isStale && result.data?.market === market
    && Date.now() >= result.data.readAt && Date.now() - result.data.readAt < LIQUIDATION_QUOTE_TTL_MS
    ? result.data.ratio : null;
  return { ratio, loading: result.isFetching };
}

export function BorrowMarketTerms({ market, collateral, poolMax, formMax, rebalance, limitPending, rebalancePending }: {
  market: UiMarket; collateral: readonly string[]; poolMax: string | null; formMax: string | null; rebalance: bigint | null;
  limitPending: boolean; rebalancePending: boolean;
}) {
  const oracle = useOracleObservation(market, 'long');
  const capacity = usePoolCapacity(market, 'long');
  const pool = capacity.value;
  const [copyStatus, setCopyStatus] = useState('');
  const loanAddress = tokenAddress('fxUSD');
  const utilization = pool && pool.debtCapacity > 0n
    ? formatBorrowBasisPoints((pool.debtBalance * 10000n + pool.debtCapacity - 1n) / pool.debtCapacity) : null;

  return <section className={styles.card} aria-label="Borrowing details">
    <header className={styles.heading}>
      <h3>Market &amp; Risk</h3>
      <a href="https://fx.aladdin.club/v2/fxmint" target="_blank" rel="noopener noreferrer">f(x) Advanced <ExternalLink size={14} aria-hidden="true" /></a>
    </header>
    <dl className={styles.rows}>
      <div><dt>Loan Asset</dt>
        <dd className={styles.asset}>
          <TokenIcon symbol="fxUSD" size={15} />fxUSD
          <button type="button" className={styles.iconAction} aria-label="Copy fxUSD address" title={loanAddress}
            onClick={async () => setCopyStatus(await copyText(loanAddress) ? 'Copied' : loanAddress)}>
            <Copy size={15} aria-hidden="true" />
          </button>
          <span className={styles.copyStatus} role="status">{copyStatus}</span>
        </dd>
      </div>
      <div><dt>Collateral</dt>
        <dd className={styles.asset}>
          <span className={styles.marks} aria-hidden="true">{collateral.map(symbol => <TokenIcon key={symbol} symbol={symbol} size={15} />)}</span>
          <span>{collateral.join(' · ')}</span>
        </dd>
      </div>
    </dl>
    <dl className={styles.thresholds} aria-label="Borrowing limits">
      <div><dt>Form borrowing limit</dt><dd>{formMax ?? <MissingValue width="sm" loading={limitPending} label={limitPending ? 'Loading form borrowing limit' : 'Form borrowing limit unavailable'} announce={false} />}</dd></div>
      <div><dt>Max Origination LTV</dt><dd>{poolMax ?? <MissingValue width="sm" loading={limitPending} label={limitPending ? 'Loading max origination LTV' : 'Max origination LTV unavailable'} announce={false} />}</dd></div>
      <div><dt>Rebalance LTV</dt><dd>{rebalance !== null ? formatUnits(rebalance, 16) + '%' : <MissingValue width="sm" loading={rebalancePending} label={rebalancePending ? 'Loading rebalance LTV' : 'Rebalance LTV unavailable'} announce={false} />}</dd></div>
    </dl>
    <dl className={styles.rows} aria-label="Pool observations">
      <div><dt>Oracle Price</dt><dd>{oracle.value
        ? `1 ${oracle.value.token} = ${formatUsdPrice(oracle.value.usd)}`
        : <MissingValue announce={false} width="xl" loading={oracle.status === 'loading'} label={oracle.status === 'loading' ? 'Loading pool oracle price' : 'Pool oracle price unavailable'} />}</dd></div>
      <div><dt>Pool Utilization</dt>
        <dd title={pool ? formatUnits(pool.debtBalance, 18) + ' of ' + formatUnits(pool.debtCapacity, 18) + ' fxUSD' : undefined}>
          {utilization ?? <MissingValue announce={false} width="sm" loading={capacity.status === 'loading'} label={capacity.status === 'loading' ? 'Loading pool debt utilization' : 'Pool debt utilization unavailable'} />}
        </dd>
      </div>
    </dl>
    <nav className={styles.guides} aria-label="Borrowing guides">
      <a href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/rebalancing-the-position-liquidation-brake" target="_blank" rel="noopener noreferrer">Rebalancing guide <ExternalLink size={12} aria-hidden="true" /></a>
      <a href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/fees" target="_blank" rel="noopener noreferrer">Borrowing fees <ExternalLink size={12} aria-hidden="true" /></a>
    </nav>
  </section>;
}
