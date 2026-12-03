import { useQuery } from '@tanstack/react-query';
import { formatUnits } from 'viem';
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
  return loading ? <MissingValue status="loading" label={days + '-day mean funding cost'} /> : <>Unavailable</>;
}

const feeLifetime = 60_000;

export function BorrowMarketCosts({ market, data, loading, funding }: HistoryProps & { market: FxSdkMarket; funding: BorrowFundingRate | null }) {
  const query = useQuery({
    queryKey: ['borrow-market-fees', market],
    queryFn: () => readBorrowMarketFees(market),
    staleTime: q => Math.max(0, (q.state.data?.readAt ?? 0) + feeLifetime - q.state.dataUpdatedAt),
    refetchInterval: feeLifetime, retry: false,
  });
  const fees = query.data?.market === market && !query.isError && !query.isStale ? query.data : null;
  return <section className={styles.termsCard} aria-label="Borrowing cost breakdown">
    <header className={styles.detailHeading}><h3>Rate Breakdown</h3>
      {funding?.netRatio != null && <small className={funding.netRatio === 0n ? styles.normalRate : undefined}>{funding.netRatio === 0n ? '0% normal state' : 'Funding ON'}</small>}
    </header>
    <dl className={styles.factRows}>
      <div><dt>Native Funding Rate (8h)</dt><dd title="Gross collateral charge per eight hours">{funding ? formatBorrowFundingEightHour(funding.ratio) : 'Unavailable'}</dd></div>
      <div><dt>Instantaneous Rate</dt><dd title="Current net collateral charge per eight hours">{funding?.netRatio != null ? formatBorrowFundingEightHour(funding.netRatio) : 'Unavailable'}</dd></div>
    </dl>
    <dl className={styles.factRows} aria-label="Average costs">
      <div><dt>30D Average Cost APR</dt><dd><BorrowMean days={30} data={data} loading={loading} /></dd></div>
      <div><dt>1Y Average Cost APR</dt><dd><BorrowMean days={365} data={data} loading={loading} /></dd></div>
    </dl>
    <dl className={styles.factRows} aria-label="Fees">
      <div><dt>Opening / Repayment Fee</dt><dd title="Opening fee on minted debt / repayment fee on repaid debt">{fees
        ? `${formatUnits(fees.borrow, 7)}% / ${formatUnits(fees.repay, 7)}%`
        : query.isFetching ? <MissingValue width="sm" status="loading" label={`Loading ${market} borrowing fees`} />
        : <><span role="status">Unavailable</span><button type="button" aria-label="Retry borrowing fees" onClick={() => void query.refetch()}>Retry</button></>}</dd></div>
      {fees && fees.supply > 0n && <div><dt>Supply fee</dt><dd>{formatUnits(fees.supply, 7)}% of supplied collateral</dd></div>}
      {fees && fees.withdraw > 0n && <div><dt>Withdrawal fee</dt><dd>{formatUnits(fees.withdraw, 7)}% of withdrawn collateral</dd></div>}
    </dl>
  </section>;
}
