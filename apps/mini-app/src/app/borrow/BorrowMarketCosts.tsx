import { averageBorrowFundingRatio, type BorrowFundingHistory } from '@/lib/fx/borrowFundingHistory';
import { formatBorrowFundingApr, formatBorrowFundingEightHour, type BorrowFundingRate } from '@/lib/fx/borrowFunding';
import { MissingValue } from '@/components/MissingValue';
import styles from '@/components/BorrowWorkspace.module.css';

type HistoryProps = { data: BorrowFundingHistory | null; loading: boolean };

export function BorrowMean({ days, data, loading }: HistoryProps & { days: number }) {
  // An indexed interval needs an effective observation at or before its start.
  const mean = data ? averageBorrowFundingRatio(data.snapshots, data.endAt - days * 86400, data.endAt) : null;
  return mean === null ? <MissingValue status={loading ? 'loading' : 'unavailable'} label={days + '-day mean funding cost'} /> : <>{formatBorrowFundingApr(mean)}</>;
}

export function BorrowMarketCosts({ data, loading, funding }: HistoryProps & { funding: BorrowFundingRate | null }) {
  return <section className={styles.termsCard} aria-label="Borrowing cost breakdown">
    <header className={styles.detailHeading}><h3>Borrowing cost breakdown</h3>{funding && <small>{funding.netRatio === undefined ? 'Gross funding' : 'Funding'} {(funding.netRatio ?? funding.ratio) > 0n ? 'on' : 'off'}</small>}</header>
    <dl className={styles.factRows}>
      <div><dt>30D mean cost APR</dt><dd><BorrowMean days={30} data={data} loading={loading} /></dd></div>
      <div><dt>Opening fee</dt><dd>Quoted in review</dd></div>
    </dl>
    <details className={styles.rateComponents}><summary>Current rate components</summary><dl className={styles.factRows}>
      <div><dt>Gross funding / 8h</dt><dd>{funding ? formatBorrowFundingEightHour(funding.ratio) : 'Unavailable'}</dd></div>
      <div><dt>Net funding / 8h</dt><dd>{funding?.netRatio != null ? formatBorrowFundingEightHour(funding.netRatio) : 'Unavailable'}</dd></div>
      <div><dt>Current gross cost APR</dt><dd>{funding ? formatBorrowFundingApr(funding.ratio) : 'Unavailable'}</dd></div>
    </dl></details>
  </section>;
}
