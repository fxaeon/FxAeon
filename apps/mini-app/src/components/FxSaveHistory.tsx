'use client';

import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { fetchFxSaveShareHistory, FX_SAVE_SHARE_HISTORY_SOURCE, HISTORY_DAY_MS } from '@/lib/fxSaveShareHistory';
import { navHistoryRange, navPeriodReturn, trailingNavReturns } from '@/lib/fxSavePerformance';
import { formatUsd } from '@/lib/prices';
import { MetricLabel } from './InfoHelp';
import { MissingValue } from './MissingValue';
import { useChartWidth } from './useChartWidth';
import { useChartInspection } from './useChartInspection';
import { ChartIndicator } from './ChartIndicator';
import { chartObservationSegment } from '@/lib/chartObservation';
import styles from './ProductAnalytics.module.css';
import vault from './SavingsWorkspace.module.css';

const date = (timestamp: number) => new Date(timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const percent = (value: number) => `${value.toFixed(2)}%`;

function useVisible(element: HTMLElement | null) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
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

// A missing UTC daily observation invalidates its window. The first endpoint
// is the baseline and is excluded from the arithmetic mean.
function meanReturn(points: ReturnType<typeof trailingNavReturns>, days: number, latest: number) {
  const dayOf = (timestamp: number) => Math.floor((timestamp + 60_000) / HISTORY_DAY_MS);
  const lastDay = dayOf(latest);
  const window = points.filter(point => dayOf(point.timestamp) > lastDay - days);
  return window.length === days && window.every((point, index) => dayOf(point.timestamp) === lastDay - days + 1 + index)
    ? window.reduce((sum, point) => sum + point.value, 0) / days : null;
}

export function FxSaveHistory() {
  const { ref, element, width } = useChartWidth();
  const visible = useVisible(element);
  const [breakdown, setBreakdown] = useState<HTMLElement | null>(null);
  const breakdownVisible = useVisible(breakdown);
  const [metric, setMetric] = useState<'yield' | 'share'>('yield');
  const [range, setRange] = useState<30 | 90>(30);
  const [expired, setExpired] = useState(false);
  const id = useId();
  const history = useQuery(historyQuery(range, visible));
  const extended = useQuery(historyQuery(90, breakdownVisible && range === 30 && history.isSuccess));
  const observations = history.data ?? [];
  const latest = observations.at(-1)?.timestamp ?? 0;
  const shares = navHistoryRange(observations, range, latest);
  const points = metric === 'yield'
    ? navHistoryRange(trailingNavReturns(observations), range, latest)
    : shares.map(point => ({ timestamp: point.timestamp, value: point.price }));
  const label = metric === 'yield' ? 'Annualized return' : 'Share value';
  const format = (value: number) => metric === 'yield' ? percent(value) : formatUsd(value, 4);
  const first = points[0];
  const last = points.at(-1);
  const period = navPeriodReturn(shares.filter(point => point.timestamp >= (first?.timestamp ?? Infinity) && point.timestamp <= (last?.timestamp ?? 0)));
  const displayedAt = last?.timestamp;
  useEffect(() => {
    const remaining = displayedAt === undefined ? null : displayedAt + 3 * HISTORY_DAY_MS - Date.now();
    setExpired(remaining !== null && remaining <= 0);
    if (remaining === null || remaining <= 0) return;
    const timer = setTimeout(() => setExpired(true), remaining + 1);
    return () => clearTimeout(timer);
  }, [displayedAt]);
  const ready = points.length >= 6 && last && Date.now() - last.timestamp <= 3 * HISTORY_DAY_MS && !expired;
  const inspection = useChartInspection({ points, start: first?.timestamp ?? 0, end: last?.timestamp ?? 0, width, scope: `${metric}:${range}`, mode: 'nearest' });
  const active = inspection.index === null ? undefined : points[inspection.index];
  const values = points.map(point => point.value);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 1;
  const padding = Math.max(metric === 'yield' ? .1 : .0001, (high - low) * .15);
  const minimum = metric === 'yield' ? low - padding : Math.max(0, low - padding);
  const maximum = Math.max(high + padding, minimum + padding * 2);
  const x = (timestamp: number) => 8 + (timestamp - (first?.timestamp ?? 0)) / Math.max(1, (last?.timestamp ?? 0) - (first?.timestamp ?? 0)) * (width - 16);
  const y = (price: number) => 126 - (price - minimum) / (maximum - minimum) * 112;
  const line = points.map((point, index) => `${index === 0 || point.timestamp - points[index - 1].timestamp > 1.5 * HISTORY_DAY_MS ? 'M' : 'L'}${x(point.timestamp).toFixed(2)},${y(point.value).toFixed(2)}`).join(' ');
  const change = first && last && period && period.days >= range
    ? metric === 'yield' ? last.value - first.value : period.percent : null;
  const average = values.length > 1 ? values.slice(1).reduce((sum, value) => sum + value, 0) / (values.length - 1) : null;
  const complete = range === 90 ? observations : extended.data ?? observations;
  const breakdownReturns = trailingNavReturns(complete);
  const latestDay = complete.at(-1)?.timestamp ?? 0;
  const breakdownFresh = Date.now() - latestDay <= 3 * HISTORY_DAY_MS && !expired;
  return <>
    <section className={vault.historyCard} aria-label="fxSAVE performance">
    <header className={vault.chartHeader}>
      <div>
        <h3><MetricLabel minimalHelp label={label} help={metric === 'yield'
          ? 'Based on 30 days of vault value; includes valuation changes. Not the current quoted APY.'
          : 'USD net asset value per fxSAVE, read at its actual Ethereum block time. Gaps are not interpolated.'} /></h3>
        <div className={vault.chartReading} aria-live="off">
          <span>{ready ? `${date((active ?? last).timestamp)}${metric === 'share' ? ' · per fxSAVE' : ''}` : ''}</span>
          <strong>{ready ? format((active ?? last).value) : <MissingValue width="md" status={history.isPending && !history.isError ? 'loading' : 'unavailable'} announce={false} label={`${label} unavailable`} />}</strong>
          {ready && change !== null && <small data-negative={change < 0}>{metric === 'share' ? 'Period return ' : ''}{change > 0 ? '+' : ''}{change.toFixed(2)}{metric === 'yield' ? ' pp' : '%'} over {range}D</small>}
        </div>
      </div>
      <div className={vault.chartControls}>
        <div role="group" aria-label="Performance metric">{(['yield', 'share'] as const).map(value => <button key={value} type="button" aria-pressed={metric === value} onClick={() => setMetric(value)}>{value === 'yield' ? 'Yield' : 'Share value'}</button>)}</div>
        <div role="group" aria-label="Performance range">{([30, 90] as const).map(days => <button key={days} type="button" aria-pressed={range === days} onClick={() => setRange(days)}>{days}D</button>)}</div>
      </div>
    </header>
    <div className={vault.plotWell} ref={ref}>
    {ready ? <>
      <svg className={styles.plot} viewBox={`0 0 ${width} 148`} role="slider" tabIndex={0}
        aria-label={`Explore fxSAVE ${metric === 'yield' ? 'annualized return' : 'share value'}`} aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={inspection.index ?? points.length - 1}
        aria-valuetext={`${date((active ?? last).timestamp)}: ${format((active ?? last).value)} ${metric === 'yield' ? 'annualized return' : 'per fxSAVE'}`} aria-describedby={`${id}-hint`}
        {...inspection.handlers}>
        <defs><linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity=".24" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient></defs>
        {line.split('M').filter(Boolean).map(segment => {
          const coords = segment.split(' L');
          return <polygon key={coords[0]} fill={`url(#${id}-fill)`} points={`${coords.join(' ')} ${coords.at(-1)!.split(',')[0]},148 ${coords[0].split(',')[0]},148`} />;
        })}
        {[maximum, (minimum + maximum) / 2, minimum].map(value => <g key={value}>
          <line x1={0} x2={width} y1={y(value)} y2={y(value)} className={styles.guide} />
          <text x={width - 8} y={y(value) - 3} textAnchor="end" className={styles.axis}>{format(value)}</text>
        </g>)}
        {average !== null && <line x1={0} x2={width} y1={y(average)} y2={y(average)} className={styles.cursor} />}
        <path d={line} className={styles.trace} vectorEffect="non-scaling-stroke" />
        <ChartIndicator key={`${metric}:${range}:${chartObservationSegment(points, inspection.index ?? points.length - 1, 1.5 * HISTORY_DAY_MS)}`}
          x={x((active ?? last).timestamp)} y={y((active ?? last).value)} active={Boolean(active)} immediate={inspection.dragging} />
      </svg>
      <span id={`${id}-hint`} className="sr-only">Drag horizontally to inspect observations; swipe vertically to scroll. Arrow keys move between observations. Home and End move to the first and last sample. Escape clears inspection.</span>
      {average !== null && <span className={vault.meanPill} style={{ top: `${Math.min(76, Math.max(18, y(average) / 148 * 100))}%` }}>Observed mean {format(average)}</span>}
    </> : history.isError || history.data ? <div className={styles.empty} role="status"><span>{metric === 'yield' ? 'Yield history unavailable' : 'Share value history unavailable'}</span><button type="button" disabled={history.isFetching} onClick={() => void history.refetch()}>{history.isFetching ? 'Loading…' : 'Retry'}</button></div>
      : <div className={styles.loading} role="status" aria-label={`Loading ${metric === 'yield' ? 'yield' : 'share value'} history`} />}
    </div>
    {ready && <div className={vault.dates} role="group" aria-label="Chart dates">{[0, 1, 2, 3, 4].map(tick =>
      <span key={tick}>{date(first.timestamp + (last.timestamp - first.timestamp) * tick / 4)}</span>)}</div>}
    <div className={`${styles.source} ${styles.performanceSource}`}>
      {metric === 'yield' && ready && period && period.days >= range && <span title={`Change between the first and last displayed NAV observations (${period.days.toFixed(2)} days).`}>Period return {period.percent > 0 ? '+' : ''}{percent(period.percent)}</span>}
      <a aria-label="Performance source: fxSAVE contract (opens in a new tab)" href={FX_SAVE_SHARE_HISTORY_SOURCE} target="_blank" rel="noopener noreferrer">fxSAVE contract<ExternalLink size={11} aria-hidden="true" /></a></div>
  </section>
  <section ref={setBreakdown} className={vault.breakdown} aria-label="Yield breakdown">
    <h3>Yield breakdown</h3>
    <dl>{[7, 30, 90].map(days => {
      const mean = breakdownFresh ? meanReturn(breakdownReturns, days, latestDay) : null;
      return <div key={days}><dt>{days}D mean annualized return</dt>
        <dd>{mean !== null ? percent(mean) : days === 90 && extended.isFetching ? 'Reading…' : '—'}</dd></div>;
    })}</dl>
    <p>Daily observations of the vault’s annualized 30-day USD return.</p>
    {range === 30 && extended.isError && history.isSuccess && <button type="button" onClick={() => void extended.refetch()}>Retry 90D history</button>}
  </section></>;
}
