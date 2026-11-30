'use client';

import { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { readBorrowFundingHistory, type BorrowFundingHistoryRange } from '@/lib/fx/borrowFundingHistory';
import { formatBorrowFundingApr, formatBorrowFundingEightHour } from '@/lib/fx/borrowFunding';
import type { FxSdkMarket } from '@/lib/fx/tokens';
import { MetricLabel } from './InfoHelp';
import { MissingValue } from './MissingValue';
import { useChartWidth } from './useChartWidth';
import { useChartInspection } from './useChartInspection';
import { ChartIndicator } from './ChartIndicator';
import { chartStepObservations } from '@/lib/chartObservation';
import styles from './ProductAnalytics.module.css';
import borrow from './BorrowWorkspace.module.css';

const date = (timestamp: number, year = false) => new Date(timestamp * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...(year ? { year: 'numeric' as const } : {}) });
const ranges: BorrowFundingHistoryRange[] = ['1M', '3M', '6M', '1Y', 'All'];

export function useBorrowHistoryWindow(market: FxSdkMarket, range: BorrowFundingHistoryRange, enabled = true) {
  const queryClient = useQueryClient();
  const [foreground, setForeground] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const update = () => {
      const visible = document.visibilityState === 'visible' && navigator.onLine;
      setOnline(navigator.onLine);
      setForeground(visible);
      if (!visible) void queryClient.cancelQueries({ queryKey: ['borrow-funding-history', market] });
    };
    update();
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, [enabled, market, queryClient]);
  const history = useQuery({ queryKey: ['borrow-funding-history', market, range], queryFn: ({ signal }) => readBorrowFundingHistory(market, { signal, range }),
    enabled: enabled && foreground, staleTime: 5 * 60_000, gcTime: 10 * 60_000, retry: false, refetchOnWindowFocus: true,
    refetchInterval: enabled && foreground ? 5 * 60_000 : false, refetchIntervalInBackground: false });
  const data = !history.isError && history.data?.market === market && Date.now() / 1000 - history.data.indexedAt <= 86_400 ? history.data : null;
  return { data, history, online, foreground, loading: history.isPending && online !== false };
}

/** Official pool snapshots: eight-hour collateral charges, separate from yield. */
export function BorrowFundingHistory({ market }: { market: FxSdkMarket }) {
  const { ref, width } = useChartWidth();
  const id = useId();
  const [range, setRange] = useState<BorrowFundingHistoryRange>('1Y');
  const [annual, setAnnual] = useState(true);
  const { data, history, online, foreground, loading } = useBorrowHistoryWindow(market, range);
  // Preserve the effective baseline's real date; the last equal-time row wins.
  const points = data ? chartStepObservations(data.snapshots, data.startAt) : [];
  const last = points.at(-1);
  const inspection = useChartInspection({ points, start: data?.startAt ?? 0, end: data?.endAt ?? 0, width, scope: `${market}:${range}`, mode: 'step' });
  const activeIndex = inspection.index;
  const active = activeIndex === null ? undefined : points[activeIndex];
  const formatRate = annual ? formatBorrowFundingApr : formatBorrowFundingEightHour;
  const unit = annual ? 'APR' : 'per eight hours';
  const peak = points.reduce((max, point) => point.ratio > max ? point.ratio : max, 0n);
  const ceiling = peak ? (peak * 11n + 9n) / 10n : 10n ** 16n;
  const x = (timestamp: number) => 8 + Math.max(0, timestamp - (data?.startAt ?? 0)) / Math.max(1, (data?.endAt ?? 0) - (data?.startAt ?? 0)) * (width - 16);
  const y = (ratio: bigint) => 126 - Number(ratio * 11200n / ceiling) / 100;
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'H'}${x(point.timestamp).toFixed(2)}${index === 0 ? ',' : ' V'}${y(point.ratio).toFixed(2)}`).join(' ') + (data && last ? ` H${x(data.endAt).toFixed(2)}` : '');
  return <section className={borrow.chartCard} aria-label={`${market} borrow funding history`}>
    <header className={borrow.chartHeading}>
      <h3><span className="sr-only">Funding &amp; costs · </span><MetricLabel minimalHelp label="Funding & costs" visualLabel={(annual ? 'Cost APR history' : 'Funding rate / 8h') + ' · ' + range}
        help="Gross pool funding charged on collateral. APR annualizes the indexed rate. Each step starts at the observed snapshot and ends at the next snapshot or verified index block." /></h3>
      <div className={borrow.periods} role="group" aria-label="Funding history period">
        {ranges.map(value => <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>{value}</button>)}
      </div>
    </header>
    <div className={borrow.chartTools}>
      <span><MetricLabel minimalHelp label="Average cost APR" help="Time-weighted annualized gross funding charge over the covered dates." /> <strong>{data?.averageRatio != null ? formatBorrowFundingApr(data.averageRatio)
        : <MissingValue status={loading ? 'loading' : 'unavailable'} label="Average funding cost" />}</strong></span>
      <div className={borrow.units} role="group" aria-label="Funding chart units">
        <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)}>APR</button>
        <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)}>8h</button>
      </div>
    </div>
    {data && last ? <>
      <div ref={ref} className={borrow.plotWell}>
        <div className={styles.fundingInspection} data-active={Boolean(active)} aria-hidden={!active}><span>{date((active ?? last).timestamp, true)}</span><strong>{formatRate((active ?? last).ratio)} {unit}</strong></div>
        <svg className={styles.plot} viewBox={`0 0 ${width} 148`} role="slider" tabIndex={0} aria-label="Explore historical funding charge"
          aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={activeIndex ?? points.length - 1}
          aria-valuetext={`${date((active ?? last).timestamp, true)}: ${formatRate((active ?? last).ratio)} ${unit}`} aria-describedby={id + '-hint'} {...inspection.handlers}>
          <defs><linearGradient id={id + '-fill'} x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".22" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
          {[ceiling, ceiling / 2n, 0n].map((ratio, i) => <g key={i}>
            <line x1="8" x2={width - 8} y1={y(ratio)} y2={y(ratio)} className={styles.guide} />
            <text x={width - 8} y={y(ratio) + (i === 2 ? 16 : -3)} textAnchor="end" className={styles.axis}>{formatRate(ratio)}</text>
          </g>)}
          <path d={line + ' V126 H8 Z'} fill={`url(#${id}-fill)`} />
          <path d={line} className={styles.trace} vectorEffect="non-scaling-stroke" />
          <ChartIndicator key={market + range} x={x(active ? active.timestamp : data.endAt)} y={y((active ?? last).ratio)} active={Boolean(active)} immediate={inspection.dragging} step />
        </svg>
      </div>
      <span id={id + '-hint'} className="sr-only">Drag or use arrow keys to inspect snapshots. Home and End select the first and last observation. Escape clears inspection. Dates are UTC.</span>
      <div className={borrow.dateAxis} aria-label="Chart dates">{[0, .25, .5, .75, 1].map(fraction =>
        <span key={fraction}>{date(data.startAt + (data.endAt - data.startAt) * fraction, fraction === 0 || fraction === 1)}</span>)}</div>
    </> : online === false || history.isError || history.data ? <div className={styles.empty} role="status"><span>{online === false ? 'Offline · funding history unavailable' : 'Funding history unavailable'}</span><button type="button" disabled={history.isFetching || !foreground} onClick={() => void history.refetch()}>{history.isFetching ? 'Loading…' : 'Retry'}</button></div> : <div className={styles.loading} role="status" aria-label="Loading funding history" />}
    <div className={styles.source}><span>{market === 'ETH' ? 'stETH collateral' : 'WBTC collateral'}</span><a href="https://fx.aladdin.club/v2/fxmint" target="_blank" rel="noopener noreferrer">f(x) Advanced<ExternalLink size={11} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a></div>
  </section>;
}
