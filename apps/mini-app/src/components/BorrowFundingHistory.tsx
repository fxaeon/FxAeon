'use client';

import { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { readBorrowFundingHistory, type BorrowFundingHistoryRange } from '@/lib/fx/borrowFundingHistory';
import { BORROW_FUNDING_PERIODS_PER_YEAR, formatBorrowFundingApr, formatBorrowFundingEightHour } from '@/lib/fx/borrowFunding';
import type { FxSdkMarket } from '@/lib/fx/tokens';
import { MetricLabel } from './InfoHelp';
import { MissingValue } from './MissingValue';
import { useChartWidth } from './useChartWidth';
import { useChartInspection } from './useChartInspection';
import { ChartIndicator } from './ChartIndicator';
import { chartStepObservations } from '@/lib/chartObservation';
import styles from './ProductAnalytics.module.css';
import { HistoryPlot } from './HistoryPlot';
import plot from './HistoryPlot.module.css';

const date = (timestamp: number, year = false) => new Date(timestamp * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...(year ? { year: 'numeric' as const } : {}) });
const ranges: BorrowFundingHistoryRange[] = ['1M', '3M', '6M', '1Y', 'All'];

/** Round the axis in the selected unit. Observation readouts still use the
 * original bigint ratio and protocol formatter. */
function fundingAxis(peak: bigint, annual: boolean): { ceilingRatio: number; ticks: [string, string, string] } {
  const ratioPerPercent = 1e16 * (annual ? 1 : Number(BORROW_FUNDING_PERIODS_PER_YEAR));
  const peakPercent = Number(peak || 10n ** 16n) / ratioPerPercent;
  const halfRange = peakPercent * 1.1 / 2;
  const magnitude = 10 ** Math.floor(Math.log10(halfRange));
  const multiple = [1, 2, 2.5, 5, 10].find(value => value * magnitude >= halfRange) ?? 10;
  const step = multiple * magnitude;
  const label = (value: number) => {
    const rounded = Number(value.toPrecision(2));
    return `${rounded >= 1e6 || rounded < 1e-5 ? rounded.toExponential().replace('e+', 'e') : rounded}%`;
  };
  return { ceilingRatio: 2 * step * ratioPerPercent, ticks: [label(2 * step), label(step), '0%'] };
}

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
  const axis = fundingAxis(peak, annual);
  const x = (timestamp: number) => 8 + Math.max(0, timestamp - (data?.startAt ?? 0)) / Math.max(1, (data?.endAt ?? 0) - (data?.startAt ?? 0)) * (width - 16);
  const y = (ratio: bigint) => 126 - 112 * Number(ratio) / axis.ceilingRatio;
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'H'}${x(point.timestamp).toFixed(2)}${index === 0 ? ',' : ' V'}${y(point.ratio).toFixed(2)}`).join(' ') + (data && last ? ` H${x(data.endAt).toFixed(2)}` : '');
  const observation = active ?? last;
  const observedAt = observation ? new Date(observation.timestamp * 1000).toISOString() : undefined;
  return <section className={`${plot.card} ${plot.fundingCard}`} aria-label={`${market} borrow funding history`}>
    <header>
      <div className={plot.heading}>
        <h3><MetricLabel minimalHelp label="Funding & costs"
          help="Gross pool funding charged on collateral. APR annualizes the indexed rate. Each step starts at the observed snapshot and ends at the next snapshot or verified index block." /></h3>
        <div className={plot.choices} role="group" aria-label="Funding chart units">
          <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)}>APR</button>
          <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)}>8h</button>
        </div>
      </div>
      {observation && <div className={plot.readout} data-active={Boolean(active)}>
        <strong>{formatRate(observation.ratio)} <small>{annual ? 'APR' : '/ 8h'}</small></strong>
        <time dateTime={observedAt} title={observedAt}>{date(observation.timestamp, true)}</time>
      </div>}
    </header>
    <div className={plot.controls}>
      <div role="group" aria-label="Funding history period">
        {ranges.map(value => <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>{value}</button>)}
      </div>
    </div>
    {data && last && observation ? <>
      <HistoryPlot plotRef={ref} width={width} ticks={axis.ticks}
        dates={[0, .25, .5, .75, 1].map(fraction => date(data.startAt + (data.endAt - data.startAt) * fraction, fraction === 0 || fraction === 1))}
        slider={{ 'aria-label': 'Explore historical funding charge', 'aria-valuemin': 0, 'aria-valuemax': points.length - 1,
          'aria-valuenow': activeIndex ?? points.length - 1, 'aria-describedby': id + '-hint',
          'aria-valuetext': `${date(observation.timestamp, true)}: ${formatRate(observation.ratio)} ${unit}`, ...inspection.handlers }}>
        <path d={line} className={plot.trace} vectorEffect="non-scaling-stroke" />
        <ChartIndicator key={market + range} x={x(active ? active.timestamp : data.endAt)} y={y(observation.ratio)} active={Boolean(active)} immediate={inspection.dragging} step />
      </HistoryPlot>
      <span id={id + '-hint'} className="sr-only">Drag or use arrow keys to inspect snapshots. Home and End select the first and last observation. Escape clears inspection. Dates are UTC.</span>
    </> : online === false || history.isError || history.data ? <div className={styles.empty} role="status"><span>{online === false ? 'Offline · funding history unavailable' : 'Funding history unavailable'}</span><button type="button" disabled={history.isFetching || !foreground} onClick={() => void history.refetch()}>{history.isFetching ? 'Loading…' : 'Retry'}</button></div> : <div className={styles.loading} role="status" aria-label="Loading funding history" />}
    <div className={plot.stat}><MetricLabel minimalHelp label="Average cost APR" help="Time-weighted annualized gross funding charge over the covered dates." />
      <b>{data?.averageRatio != null ? formatBorrowFundingApr(data.averageRatio)
        : <MissingValue status={loading ? 'loading' : 'unavailable'} label="Average funding cost" />}</b></div>
    <div className={plot.meta}><span>{market === 'ETH' ? 'stETH collateral' : 'WBTC collateral'}</span><a href="https://fx.aladdin.club/v2/fxmint" target="_blank" rel="noopener noreferrer">f(x) Advanced<ExternalLink size={11} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a></div>
  </section>;
}
