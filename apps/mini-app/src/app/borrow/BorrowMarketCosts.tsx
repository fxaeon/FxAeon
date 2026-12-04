import { useQuery } from '@tanstack/react-query';
import { formatUnits } from 'viem';
import { RefreshCw } from 'lucide-react';
import type { FxSdkMarket } from '@/lib/fx/tokens';
import { readBorrowMarketFees } from './borrowMarketFees';
import { averageBorrowFundingRatio, type BorrowFundingHistory } from '@/lib/fx/borrowFundingHistory';
import { formatBorrowFundingApr, formatBorrowFundingEightHour, type BorrowFundingRate } from '@/lib/fx/borrowFunding';
import { MissingValue } from '@/components/MissingValue';
import styles from '@/components/BorrowWorkspace.module.css';

type HistoryProps = { data: BorrowFundingHistory | null; loading: boolean };

export function BorrowMean({ days, data, loading }: HistoryProps & { days: number }) {
  // An indexed interval needs an effective observation at or before its start.
  const mean = data ? averageBorrowFundingRatio(data.snapshots, data.endAt - days * 86400, data.endAt) : null;
  if (mean !== null) return <>{formatBorrowFundingApr(mean)}</>;
  return <MissingValue width="sm" status={loading ? 'loading' : 'unavailable'} label={days + '-day mean funding cost'} announce={false} />;
}

const feeLifetime = 60_000;

export function BorrowMarketCosts({ market, data, loading, funding, fundingLoading = false }: HistoryProps & { market: FxSdkMarket; funding: BorrowFundingRate | null; fundingLoading?: boolean }) {
  const query = useQuery({
    queryKey: ['borrow-market-fees', market],
    queryFn: () => readBorrowMarketFees(market),
    staleTime: q => Math.max(0, (q.state.data?.readAt ?? 0) + feeLifetime - q.state.dataUpdatedAt),
    refetchInterval: feeLifetime, retry: false,
  });
  const fees = query.data?.market === market && !query.isError && !query.isStale ? query.data : null;
  return <section className={styles.termsCard} aria-label="Borrowing cost breakdown">
    <header className={`${styles.detailHeading} ${styles.feeHeading}`}><h3>Rate Breakdown</h3>
      {!fees && !query.isFetching && <button type="button" className={styles.retryLimit} aria-label="Retry borrowing fees" title="Retry borrowing fees" onClick={() => void query.refetch()}><RefreshCw size={16} aria-hidden="true" /></button>}
    </header>
    <dl className={styles.factRows}>
      <div><dt>Gross funding (8h)</dt><dd title="Gross collateral charge per eight hours">{funding ? formatBorrowFundingEightHour(funding.ratio) : <MissingValue width="md" loading={fundingLoading} label="Gross funding per 8 hours" announce={false} />}</dd></div>
      <div><dt>Net funding (8h)</dt><dd title="Current net collateral charge per eight hours">{funding?.netRatio != null ? formatBorrowFundingEightHour(funding.netRatio) : <MissingValue width="md" loading={fundingLoading && !funding} label="Net funding per 8 hours" announce={false} />}</dd></div>
    </dl>
    <dl className={styles.factRows} aria-label="Average costs">
      <div><dt>30D average gross APR</dt><dd><BorrowMean days={30} data={data} loading={loading} /></dd></div>
      <div><dt>1Y average gross APR</dt><dd><BorrowMean days={365} data={data} loading={loading} /></dd></div>
    </dl>
    <dl className={styles.factRows} aria-label="Fees">
      <div><dt>Opening / Repayment Fee</dt><dd title="Opening fee on minted debt / repayment fee on repaid debt">{fees
        ? `${formatUnits(fees.borrow, 7)}% / ${formatUnits(fees.repay, 7)}%`
        : <MissingValue width="lg" loading={query.isFetching} label={query.isFetching ? `Loading ${market} borrowing fees` : `${market} borrowing fees unavailable`} announce={false} />}</dd></div>
      {fees && fees.supply > 0n && <div><dt>Supply fee</dt><dd>{formatUnits(fees.supply, 7)}% of supplied collateral</dd></div>}
      {fees && fees.withdraw > 0n && <div><dt>Withdrawal fee</dt><dd>{formatUnits(fees.withdraw, 7)}% of withdrawn collateral</dd></div>}
    </dl>
  </section>;
}
