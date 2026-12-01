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
import { HistoryPlot } from './HistoryPlot';
import plot from './HistoryPlot.module.css';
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

export function FxSaveHistory() {
  const { ref, element, width } = useChartWidth();
  const visible = useVisible(element);
  const [breakdown, setBreakdown] = useState<HTMLElement | null>(null);
  const breakdownVisible = useVisible(breakdown);
  const [metric, setMetric] = useState<'yield' | 'share'>('yield');
  const [range, setRange] = useState<30 | 90>(30);
  const id = useId();
  const recent = useQuery(historyQuery(30, visible && range === 30));
  const extended = useQuery(historyQuery(90, (visible && range === 90) || (breakdownVisible && recent.isSuccess)));
  const history = range === 30 ? recent : extended;
  const observations = history.data ?? [];
  const latest = observations.at(-1)?.timestamp ?? 0;
  const shares = navHistoryRange(observations, range, latest);
  const shortReturns = trailingNavReturns(recent.data ?? []);
  const longReturns = trailingNavReturns(extended.data ?? []);
  const points = metric === 'yield'
    ? navHistoryRange(range === 30 ? shortReturns : longReturns, range, latest)
    : shares.map(point => ({ timestamp: point.timestamp, value: point.price }));
  const label = metric === 'yield' ? 'Annualized return' : 'Share value';
  const format = (value: number) => metric === 'yield' ? percent(value) : formatUsd(value, 4);
  const first = points[0];
  const last = points.at(-1);
  const period = navPeriodReturn(shares.filter(point => point.timestamp >= (first?.timestamp ?? Infinity) && point.timestamp <= (last?.timestamp ?? 0)));
  const chartFresh = useFreshObservation(last?.timestamp);
  const ready = points.length >= 6 && last && chartFresh;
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
  // Both reads must cover the same end date to contribute a breakdown value.
  const latestDay = Math.max(recent.data?.at(-1)?.timestamp ?? 0, extended.data?.at(-1)?.timestamp ?? 0);
  const breakdownFresh = useFreshObservation(latestDay);
  const breakdownPending = history.isPending || recent.isFetching || extended.isFetching || (recent.isSuccess && extended.isPending);
  const means = [7, 30, 90].map(days => ({
    days, value: breakdownFresh ? meanReturn(longReturns, days, latestDay) ?? meanReturn(shortReturns, days, latestDay) : null,
  }));
  const observation = active ?? last;
  return <>
    <section className={plot.card} aria-label="fxSAVE performance">
      <header>
        <h3><MetricLabel minimalHelp label={label} help={metric === 'yield'
          ? 'Based on 30 days of vault value; includes valuation changes. Not the current quoted APY.'
          : 'USD net asset value per fxSAVE, read at its actual Ethereum block time. Gaps are not interpolated.'} /></h3>
        <div className={plot.readout} aria-live="off">
          <strong>{ready && observation ? format(observation.value) : <span className={vault.pendingReading} aria-hidden="true"><MissingValue width="md" status={history.isPending ? 'loading' : 'unavailable'} announce={false} /></span>}</strong>
          {ready && observation && <time dateTime={new Date(observation.timestamp).toISOString()} title={new Date(observation.timestamp).toISOString()}>{date(observation.timestamp)}{metric === 'share' ? ' · per fxSAVE' : ''}</time>}
        </div>
      </header>
      <div className={plot.controls}>
        <div role="group" aria-label="Performance metric">{(['yield', 'share'] as const).map(value => <button key={value} type="button" aria-pressed={metric === value} onClick={() => setMetric(value)}>{value === 'yield' ? 'Yield' : 'Share value'}</button>)}</div>
        <div role="group" aria-label="Performance range">{([30, 90] as const).map(days => <button key={days} type="button" aria-pressed={range === days} onClick={() => setRange(days)}>{days}D</button>)}</div>
      </div>
      {ready && observation ? <>
        <HistoryPlot plotRef={ref} width={width} ticks={[format(maximum), format((minimum + maximum) / 2), format(minimum)]}
          dates={[0, .25, .5, .75, 1].map(fraction => date(first.timestamp + (last.timestamp - first.timestamp) * fraction))}
          slider={{ 'aria-label': `Explore fxSAVE ${metric === 'yield' ? 'annualized return' : 'share value'}`, 'aria-valuemin': 0,
            'aria-valuemax': points.length - 1, 'aria-valuenow': inspection.index ?? points.length - 1, 'aria-describedby': id + '-hint',
            'aria-valuetext': `${date(observation.timestamp)}: ${format(observation.value)} ${metric === 'yield' ? 'annualized return' : 'per fxSAVE'}`, ...inspection.handlers }}>
          {average !== null && <line x1={8} x2={width - 8} y1={y(average)} y2={y(average)} className={styles.cursor} />}
          <path d={line} className={plot.trace} vectorEffect="non-scaling-stroke" />
          <ChartIndicator key={`${metric}:${range}:${chartObservationSegment(points, inspection.index ?? points.length - 1, 1.5 * HISTORY_DAY_MS)}`}
            x={x(observation.timestamp)} y={y(observation.value)} active={Boolean(active)} immediate={inspection.dragging} />
        </HistoryPlot>
        <span id={id + '-hint'} className="sr-only">Drag horizontally to inspect observations; swipe vertically to scroll. Arrow keys move between observations. Home and End select the first and last sample. Escape clears inspection.</span>
        <div className={plot.stat}>
          {average !== null && <span className={plot.mean}>Observed mean {format(average)}</span>}
          {change !== null && <span>{metric === 'share' ? 'NAV change ' : ''}{change > 0 ? '+' : ''}{change.toFixed(2)}{metric === 'yield' ? ' pp' : '%'} over {range}D</span>}
        </div>
      </> : <div ref={ref}>{history.isError || history.data ? <div className={styles.empty} role="status"><span>{metric === 'yield' ? 'Yield history unavailable' : 'Share value history unavailable'}</span><button type="button" disabled={history.isFetching} onClick={() => void history.refetch()}>{history.isFetching ? 'Loading…' : 'Retry'}</button></div>
        : <div className={vault.historyLoading} role="status">Loading {range}-day {metric === 'yield' ? 'yield' : 'share value'} history…</div>}</div>}
      <div className={plot.meta}>
        {metric === 'yield' && ready && period && period.days >= range && <span title={`Change between the first and last displayed NAV observations (${period.days.toFixed(2)} days).`}>NAV change {period.percent > 0 ? '+' : ''}{percent(period.percent)}</span>}
        <a aria-label="Performance source: fxSAVE contract (opens in a new tab)" href={FX_SAVE_SHARE_HISTORY_SOURCE} target="_blank" rel="noopener noreferrer">fxSAVE contract<ExternalLink size={11} aria-hidden="true" /></a>
      </div>
    </section>
  <section ref={setBreakdown} className={vault.breakdown} aria-label="Yield breakdown">
    <h3>Yield breakdown</h3>
    <p>Mean annualized return from daily observations of the 30-day change in USD share value.</p>
    {breakdownPending || means.some(row => row.value !== null)
      ? <dl>{means.map(({ days, value }) => <div key={days}><dt>{days} days</dt>
        <dd>{value !== null ? percent(value) : breakdownPending
          ? <MissingValue width="xs" announce={false} label={`Loading ${days}-day mean`} />
          : 'Unavailable'}</dd></div>)}</dl>
      : <p>Daily returns unavailable</p>}
    {range === 30 && extended.isError && history.isSuccess && <button type="button" onClick={() => void extended.refetch()}>Retry 90D history</button>}
  </section></>;
}
