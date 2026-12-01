import { useQuery } from '@tanstack/react-query';
import { formatUnits } from 'viem';
import type { FxSdkMarket } from '@/lib/fx/tokens';
import { readBorrowMarketFees } from './borrowMarketFees';
import { averageBorrowFundingRatio, type BorrowFundingHistory } from '@/lib/fx/borrowFundingHistory';
import { formatBorrowFundingApr, formatBorrowFundingEightHour, type BorrowFundingRate } from '@/lib/fx/borrowFunding';
import { MissingValue } from '@/components/MissingValue';
import styles from '@/components/BorrowWorkspace.module.css';

type HistoryProps = { data: BorrowFundingHistory | null; loading: boolean };

function BorrowMean({ days, data, loading }: HistoryProps & { days: number }) {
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
    <header className={styles.detailHeading}><h3>Borrowing cost breakdown</h3>
      <a href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/fees" target="_blank" rel="noopener noreferrer">f(x) fee schedule ↗</a>
    </header>
    <dl className={styles.factRows}>
      {fees ? <>
        <div><dt>Opening fee</dt><dd>{formatUnits(fees.borrow, 7)}% of minted debt</dd></div>
        <div><dt>Repayment fee</dt><dd>{formatUnits(fees.repay, 7)}% of repaid debt</dd></div>
        {fees.supply > 0n && <div><dt>Supply fee</dt><dd>{formatUnits(fees.supply, 7)}% of supplied collateral</dd></div>}
        {fees.withdraw > 0n && <div><dt>Withdrawal fee</dt><dd>{formatUnits(fees.withdraw, 7)}% of withdrawn collateral</dd></div>}
      </> : <div><dt>Protocol fees</dt><dd>{query.isFetching
        ? <MissingValue width="sm" status="loading" label={`Loading ${market} borrowing fees`} />
        : <><span role="status">Unavailable</span><button type="button" aria-label="Retry borrowing fees" onClick={() => void query.refetch()}>Retry</button></>}</dd></div>}
      <div><dt>30D mean cost APR</dt><dd><BorrowMean days={30} data={data} loading={loading} /></dd></div>
      <div><dt>1Y mean cost APR</dt><dd><BorrowMean days={365} data={data} loading={loading} /></dd></div>
    </dl>
    <details className={styles.rateComponents}><summary>Current rate components</summary><dl className={styles.factRows}>
      <div><dt>Gross funding / 8h</dt><dd>{funding ? formatBorrowFundingEightHour(funding.ratio) : 'Unavailable'}</dd></div>
      <div><dt>Net funding / 8h</dt><dd>{funding?.netRatio != null ? formatBorrowFundingEightHour(funding.netRatio) : 'Unavailable'}</dd></div>
      <div><dt>Current gross cost APR</dt><dd>{funding ? formatBorrowFundingApr(funding.ratio) : 'Unavailable'}</dd></div>
    </dl></details>
  </section>;
}
