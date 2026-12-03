'use client';

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { fetchFxSaveShareHistory, FX_SAVE_SHARE_HISTORY_SOURCE, HISTORY_DAY_MS } from '@/lib/fxSaveShareHistory';
import { navHistoryRange, navPeriodReturn, trailingNavReturns } from '@/lib/fxSavePerformance';

import { MetricLabel } from './InfoHelp';
import { MissingValue } from './MissingValue';
import { useChartWidth } from './useChartWidth';
import { useChartInspection } from './useChartInspection';
import { ChartIndicator } from './ChartIndicator';
import { chartObservationSegment } from '@/lib/chartObservation';
import { HistoryPlot } from './HistoryPlot';
import { ChartExport } from './ChartExport';
import plot from './HistoryPlot.module.css';
import styles from './ProductAnalytics.module.css';
import vault from './SavingsWorkspace.module.css';
import earn from './FxSaveHistory.module.css';

const chartDate = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const date = (timestamp: number) => chartDate.format(timestamp);
const percent = (value: number) => `${value.toFixed(2)}%`;

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const gapLimit = 1.5 * HISTORY_DAY_MS;

function useVisible(element: HTMLElement | null) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: '100px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return visible;
}

function historyQuery(days: 30 | 90, enabled: boolean) {
  return {
    queryKey: ['fxsave-nav-performance-v2', days], queryFn: ({ signal }: { signal: AbortSignal }) => fetchFxSaveShareHistory(signal, days),
    enabled, staleTime: 60 * 60_000, gcTime: 2 * 60 * 60_000, retry: false, refetchOnWindowFocus: false,
  };
}

function useFreshObservation(timestamp: number | undefined) {
  const [expiredAt, setExpiredAt] = useState<number>();
  useEffect(() => {
    if (timestamp === undefined) return;
    const remaining = timestamp + 3 * HISTORY_DAY_MS - Date.now();
    if (remaining < 0) return;
    const timer = setTimeout(() => setExpiredAt(timestamp), remaining + 1);
    return () => clearTimeout(timer);
  }, [timestamp]);
  return timestamp !== undefined && timestamp !== expiredAt && Date.now() - timestamp <= 3 * HISTORY_DAY_MS;
}

// A missing UTC daily observation invalidates its window. The first endpoint
// is the baseline and is excluded from the arithmetic mean.
function meanReturn(points: ReturnType<typeof trailingNavReturns>, days: number, latest: number) {
  const dayOf = (timestamp: number) => Math.floor((timestamp + 60_000) / HISTORY_DAY_MS);
  const lastDay = dayOf(latest);
  const window = points.filter(point => dayOf(point.timestamp) > lastDay - days);
  return window.length === days && window.every((point, index) => dayOf(point.timestamp) === lastDay - days + 1 + index)
    ? window.reduce((sum, point) => sum + point.value, 0) / days : null;
}

export function FxSaveHistory({ currentApy }: { currentApy?: ReactNode }) {
  const { ref, element, width } = useChartWidth();
  const visible = useVisible(element);
  const [breakdown, setBreakdown] = useState<HTMLElement | null>(null);
  const breakdownVisible = useVisible(breakdown);
  const [metric, setMetric] = useState<'yield' | 'share'>('yield');
  const [range, setRange] = useState<30 | 90>(30);
  const id = useId();
  const recent = useQuery(historyQuery(30, (visible && range === 30) || breakdownVisible));
  const extended = useQuery(historyQuery(90, (visible && range === 90) || (breakdownVisible && (recent.isSuccess || recent.isError))));
  const history = range === 30 ? recent : extended;
  const observations = history.data ?? [];
  const latest = observations.at(-1)?.timestamp ?? 0;
  const shares = navHistoryRange(observations, range, latest);
  const shortReturns = useMemo(() => trailingNavReturns(recent.data ?? []), [recent.data]);
  const longReturns = useMemo(() => trailingNavReturns(extended.data ?? []), [extended.data]);
  const points = metric === 'yield'
    ? navHistoryRange(range === 30 ? shortReturns : longReturns, range, latest)
    : shares.map(point => ({ timestamp: point.timestamp, value: point.price }));
  const label = metric === 'yield' ? '30-day NAV return' : 'Unit price';
  const format = (value: number) => metric === 'yield' ? percent(value) : usd.format(value);
  const first = points[0];
  const last = points.at(-1);
  const period = navPeriodReturn(shares.filter(point => point.timestamp >= (first?.timestamp ?? Infinity) && point.timestamp <= (last?.timestamp ?? 0)));
  const chartFresh = useFreshObservation(last?.timestamp);
  const ready = points.length >= 6 && last && chartFresh;
  // Keep uncovered days on the time axis when a metric lacks its first or last sample.
  const start = Math.min(first?.timestamp ?? latest, latest - range * HISTORY_DAY_MS);
  const inspection = useChartInspection({ points, start, end: latest, width, scope: `${metric}:${range}`, mode: 'nearest' });
  const active = inspection.index === null ? undefined : points[inspection.index];
  const values = points.map(point => point.value);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 1;
  const padding = Math.max(metric === 'yield' ? .1 : .0001, (high - low) * .15);
  const minimum = metric === 'yield' ? low - padding : Math.max(0, low - padding);
  const maximum = Math.max(high + padding, minimum + padding * 2);
  const x = (timestamp: number) => 8 + (timestamp - start) / Math.max(1, latest - start) * (width - 16);
  const y = (price: number) => 126 - (price - minimum) / (maximum - minimum) * 112;
  const segments: (typeof points)[] = [];
  for (const point of points) {
    const segment = segments.at(-1);
    if (!segment || point.timestamp - segment[segment.length - 1].timestamp > gapLimit) segments.push([point]);
    else segment.push(point);
  }
  const coords = (point: typeof points[number]) => `${x(point.timestamp).toFixed(2)},${y(point.value).toFixed(2)}`;
  const line = segments.map(segment => 'M' + segment.map(coords).join(' L')).join(' ');
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const change = first && last && period && period.days >= range
    ? metric === 'yield' ? last.value - first.value : period.percent : null;
  // Both reads must cover the same end date to contribute a breakdown value.
  const latestDay = Math.max(recent.data?.at(-1)?.timestamp ?? 0, extended.data?.at(-1)?.timestamp ?? 0);
  const breakdownFresh = useFreshObservation(latestDay);
  const breakdownPending = recent.isPending || recent.isFetching || extended.isPending || extended.isFetching;
  const means = [7, 30, 90].map(days => ({
    days, value: breakdownFresh ? meanReturn(longReturns, days, latestDay) ?? meanReturn(shortReturns, days, latestDay) : null,
  }));
  const observation = active ?? last;
  return <>
    <section className={`${plot.card} ${earn.performanceCard}`} aria-label="fxSAVE performance">
      <header className={earn.header}>
        <div className={earn.observation} aria-live="off">
          <h3><MetricLabel minimalHelp label={label} visualLabel={<>
            {label}
            {ready && observation && <> · <time dateTime={new Date(observation.timestamp).toISOString()} title={new Date(observation.timestamp).toISOString()}>{date(observation.timestamp)}</time></>}
          </>} help={<><span>{metric === 'yield'
            ? 'Annualized change in USD NAV per fxSAVE over the preceding 30 days. The quoted vault APY is a separate rate.'
            : 'USD net asset value per fxSAVE, read at the observed Ethereum block time.'}</span>
            <a className={earn.source} aria-label="Performance source: fxSAVE contract (opens in a new tab)" href={FX_SAVE_SHARE_HISTORY_SOURCE} target="_blank" rel="noopener noreferrer">fxSAVE contract<ExternalLink size={12} aria-hidden="true" /></a>
          </>} /></h3>
          {metric === 'yield' && <small>Annualized USD return per share</small>}
          <div className={earn.readout}>
            <strong>{ready && observation ? format(observation.value) : <span className={vault.pendingReading} aria-hidden="true"><MissingValue width="md" status={history.isPending ? 'loading' : 'unavailable'} announce={false} /></span>}</strong>
            {ready && change !== null && Math.abs(change) >= .005 && !active && <small data-direction={Math.sign(change)}
              title={`${range}D ${metric === 'yield' ? 'change in annualized NAV return' : 'NAV change'}`}>
              <span className="sr-only">{range}D {metric === 'yield' ? 'return change' : 'NAV change'} </span>
              {change > 0 ? '+' : ''}{change.toFixed(2)}{metric === 'yield' ? ' pp' : '%'}
            </small>}
          </div>
        </div>
        <div className={plot.exportAction}><ChartExport getData={ready ? () => ({
          title: metric === 'yield' ? 'fxSAVE 30-day NAV return (annualized)' : 'fxSAVE unit price',
          slug: `earn-fxsave-${metric === 'yield' ? 'realized-apy' : 'unit-price'}`, range: range + 'D',
          unit: metric === 'yield' ? '% annualized' : 'USD / fxSAVE',
          source: 'Ethereum · fxSAVE NAV', start, end: latest, series: { kind: 'line', points, maxGapMs: gapLimit },
        }) : null} /></div>
        <div className={earn.actions}>
          <div className={plot.choices} role="group" aria-label="Performance metric">
            {(['yield', 'share'] as const).map(value => <button key={value} type="button" aria-pressed={metric === value} onClick={() => setMetric(value)}>{value === 'yield' ? 'Return' : 'Unit price'}</button>)}
          </div>
          <div className={plot.choices} role="group" aria-label="Performance range">
            {([30, 90] as const).map(days => <button key={days} type="button" aria-pressed={range === days} onClick={() => setRange(days)}>{days}D</button>)}
          </div>
        </div>
      </header>
      <div className={earn.chart}>
      {ready && observation && average !== null ? <>
        <HistoryPlot plotRef={ref} width={width} ticks={[format(maximum), format((minimum + maximum) / 2), format(minimum)]}
          dates={[0, .25, .5, .75, 1].map(fraction => date(start + (latest - start) * fraction))}
          slider={{ viewBox: `0 0 ${width} 152`, 'aria-label': `Explore fxSAVE ${metric === 'yield' ? 'annualized return' : 'share value'}`, 'aria-valuemin': 0,
            'aria-valuemax': points.length - 1, 'aria-valuenow': inspection.index ?? points.length - 1, 'aria-describedby': id + '-hint',
            'aria-valuetext': `${date(observation.timestamp)}: ${format(observation.value)} ${metric === 'yield' ? 'annualized return' : 'per fxSAVE'}`, ...inspection.handlers }}>
          <defs><linearGradient id={id + '-fill'} x1="0" y1="0" x2="0" y2="152" gradientUnits="userSpaceOnUse">
            <stop stopColor="currentColor" stopOpacity=".32" /><stop offset="1" stopColor="currentColor" stopOpacity=".02" />
          </linearGradient></defs>
          {segments.map(segment => {
            const from = segment[0];
            const to = segment[segment.length - 1];
            return segment.length === 1
              ? <circle key={from.timestamp} cx={x(from.timestamp)} cy={y(from.value)} r="2" fill="currentColor" />
              : <polygon key={from.timestamp} fill={`url(#${id}-fill)`} points={`${x(from.timestamp)},152 ${segment.map(coords).join(' ')} ${x(to.timestamp)},152`} />;
          })}
          <line x1={0} x2={width} y1={y(average)} y2={y(average)} className={earn.meanLine} />
          <path d={line} className={plot.trace} vectorEffect="non-scaling-stroke" />
          <g visibility={active ? 'visible' : 'hidden'}><ChartIndicator key={`${metric}:${range}:${chartObservationSegment(points, inspection.index ?? points.length - 1, gapLimit)}`}
            x={x(observation.timestamp)} y={y(observation.value)} active={Boolean(active)} immediate={inspection.dragging} /></g>
        </HistoryPlot>
        <span className={earn.mean} style={{ top: y(average) }} title={`Mean of ${points.length} displayed observations`}>Avg {format(average)}</span>
        <span id={id + '-hint'} className="sr-only">Drag horizontally to inspect observations. Swipe vertically to scroll. Arrow keys move between observations. Home and End select the first and last sample. Escape clears inspection.</span>
      </> : <div ref={ref}>{history.isError || history.data ? <div className={styles.empty} role="status"><span>{metric === 'yield' ? 'Yield history unavailable' : 'Share value history unavailable'}</span><button type="button" disabled={history.isFetching} onClick={() => void history.refetch()}>{history.isFetching ? 'Loading…' : 'Retry'}</button></div>
        : <div className={earn.loading} role="status">Loading {range}-day {metric === 'yield' ? 'yield' : 'share value'} history…</div>}</div>}
      </div>
      {ready && points.length < range + 1 && <small className={earn.coverage}>{points.length} of {range + 1} daily observations</small>}
    </section>
    <section ref={setBreakdown} className={vault.breakdown} aria-label="APY Breakdown">
      <header className={earn.breakdownHeader}><h3>APY Breakdown</h3><span>Auto-compounding</span></header>
      {currentApy}
      <div className={earn.averages}>
        <MetricLabel minimalHelp label="Average annualized NAV return" help="Each daily observation measures the annualized change in vault NAV per share over the preceding 30 days. Each average uses a complete window of daily observations." />
        <p className={earn.method}>Average of daily returns, each calculated from 30 days of USD NAV per share and annualized.</p>
        <dl aria-label="Average annualized NAV return">{means.map(({ days, value }) => <div key={days}>
          <dt>{days} days</dt>
          <dd data-state={value !== null ? 'ready' : breakdownPending ? 'loading' : 'unavailable'}>
            {value !== null ? percent(value) : breakdownPending
              ? <MissingValue width="xs" announce={false} label={`Loading ${days}-day mean`} />
              : 'Unavailable'}
          </dd>
        </div>)}</dl>
      </div>
      {range === 30 && extended.isError && <button type="button" disabled={extended.isFetching} onClick={() => void extended.refetch()}>Retry 90D history</button>}
    </section>
  </>;
}
