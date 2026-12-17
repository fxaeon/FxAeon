import { useMemo } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { formatUnits } from 'viem';
import { RefreshCw } from 'lucide-react';
import type { FxSdkMarket } from '@/lib/fx/tokens';
import { readBorrowMarketFees } from './borrowMarketFees';
import { averageBorrowFundingRatio, type BorrowFundingHistory } from '@/lib/fx/borrowFundingHistory';
import { formatBorrowOverviewApr, formatBorrowFundingApr, formatBorrowFundingEightHour, type BorrowFundingRate } from '@/lib/fx/borrowFunding';
import { MissingValue } from '@/components/MissingValue';
import styles from './BorrowMarketDetails.module.css';

type HistoryProps = { data: BorrowFundingHistory | null; loading: boolean };

export function BorrowMean({ days, data, loading, overview }: HistoryProps & { days: number; overview?: boolean }) {
  const mean = useMemo(() => {
    if (!data) return null;
    const startAt = data.endAt - days * 86_400;
    if (data.averageRatio !== null && data.startAt === startAt) return data.averageRatio;
    return averageBorrowFundingRatio(data.snapshots, startAt, data.endAt);
  }, [data, days]);
  if (mean !== null) return <span title={formatUnits(mean, 16) + '% gross APR'}>{overview ? formatBorrowOverviewApr(mean) : formatBorrowFundingApr(mean)}</span>;
  return <MissingValue width="sm" loading={loading} label={`${days}-day mean funding cost ${loading ? 'loading' : 'unavailable'}`} announce={false} />;
}

const feeLifetime = 60_000;

export function borrowFeesQuery(market: FxSdkMarket) {
  return queryOptions({
    queryKey: ['borrow-market-fees', market],
    queryFn: () => readBorrowMarketFees(market),
    staleTime: q => Math.max(0, (q.state.data?.readAt ?? 0) + feeLifetime - q.state.dataUpdatedAt),
    refetchInterval: feeLifetime, retry: false,
  });
}

export function BorrowMarketCosts({ market, data, loading, funding, fundingLoading = false }: HistoryProps & { market: FxSdkMarket; funding: BorrowFundingRate | null; fundingLoading?: boolean }) {
  const query = useQuery(borrowFeesQuery(market));
  const fees = query.data?.market === market && !query.isStale && query.data.readAt <= Date.now() ? query.data : null;
  return <section className={styles.card} aria-label="Borrowing cost breakdown">
    <header className={styles.heading}>
      <h3>Rate Breakdown</h3>
      {!fees && !query.isFetching && <button type="button" className={styles.iconAction} aria-label="Retry borrowing fees" title="Retry borrowing fees" onClick={() => void query.refetch()}>
        <RefreshCw size={15} aria-hidden="true" />
      </button>}
    </header>
    <dl className={styles.rateComparison} aria-label="Average costs">
      <div><dt>30D average gross APR</dt><dd><BorrowMean days={30} data={data} loading={loading} /></dd></div>
      <div><dt>1Y average gross APR</dt><dd><BorrowMean days={365} data={data} loading={loading} /></dd></div>
    </dl>
    <dl className={`${styles.rows} ${styles.fees}`} aria-label="Fees">
      <div><dt>Opening / Repayment Fee</dt>
        <dd title="Opening fee on minted debt / repayment fee on repaid debt">{fees
          ? `${formatUnits(fees.borrow, 7)}% / ${formatUnits(fees.repay, 7)}%`
          : <MissingValue width="lg" loading={query.isFetching} label={query.isFetching ? `Loading ${market} borrowing fees` : `${market} borrowing fees unavailable`} announce={false} />}</dd>
      </div>
      {fees && fees.supply > 0n && <div><dt>Supply fee</dt><dd>{formatUnits(fees.supply, 7)}% of supplied collateral</dd></div>}
      {fees && fees.withdraw > 0n && <div><dt>Withdrawal fee</dt><dd>{formatUnits(fees.withdraw, 7)}% of withdrawn collateral</dd></div>}
    </dl>
    <details className={styles.components}>
      <summary>Funding Rate</summary>
      <dl className={styles.rows} aria-label="Current funding costs per eight hours">
        <div><dt>Gross funding (8h)</dt>
          <dd title={funding ? `Gross collateral charge per eight hours · ${formatUnits(funding.ratio, 16)}% annualized` : 'Gross collateral charge per eight hours'}>
            {funding ? formatBorrowFundingEightHour(funding.ratio) : <MissingValue loading={fundingLoading} label={fundingLoading ? 'Loading gross funding per 8 hours' : 'Gross funding per 8 hours unavailable'} announce={false} />}
          </dd>
        </div>
        <div><dt>Net funding (8h)</dt>
          <dd title={funding?.netRatio != null ? `Current net collateral charge per eight hours · ${formatUnits(funding.netRatio, 16)}% annualized` : 'Current net collateral charge per eight hours'}>
            {funding?.netRatio != null ? formatBorrowFundingEightHour(funding.netRatio) : <MissingValue loading={fundingLoading && !funding} label={fundingLoading && !funding ? 'Loading net funding per 8 hours' : 'Net funding per 8 hours unavailable'} announce={false} />}
          </dd>
        </div>
      </dl>
    </details>
  </section>;
}
