'use client';

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { fetchFxSaveShareHistory, FX_SAVE_SHARE_HISTORY_SOURCE, HISTORY_DAY_MS } from '@/lib/fxSaveShareHistory';
import { navHistoryRange, navPeriodReturn, trailingNavReturns } from '@/lib/fxSavePerformance';
import { readHistorySnapshot, saveHistorySnapshot } from '@/lib/fxSaveHistoryCache';

import { InfoHelp, MetricLabel } from './InfoHelp';
import { MissingValue } from './MissingValue';
import { useChartWidth } from './useChartWidth';
import { useChartInspection } from './useChartInspection';
import { ChartIndicator } from './ChartIndicator';
import { chartObservationSegment } from '@/lib/chartObservation';
import { HistoryAverage, HistoryPlot } from './HistoryPlot';
import { ChartExport } from './ChartExport';
import plot from './HistoryPlot.module.css';
import controls from './HistoryControls.module.css';
import earn from './FxSaveHistory.module.css';

const chartDate = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const sampleDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const date = (timestamp: number) => chartDate.format(timestamp);
const percent = (value: number) => `${value.toFixed(2)}%`;

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const gapLimit = 1.5 * HISTORY_DAY_MS;

function historyQuery(days: 30 | 90, enabled: boolean) {
  return {
    queryKey: ['fxsave-nav-performance-v2', days],
    initialData: () => readHistorySnapshot(days)?.points,
    initialDataUpdatedAt: () => readHistorySnapshot(days)?.readAt,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const points = await fetchFxSaveShareHistory(signal, days);
      if (!signal.aborted) saveHistorySnapshot(days, points);
      return points;
    },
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
  const { ref, width } = useChartWidth();
  const [metric, setMetric] = useState<'yield' | 'share'>('yield');
  const [range, setRange] = useState<30 | 90>(30);
  const id = useId();
  const recent = useQuery(historyQuery(30, true));
  // Warm the default range first so the longer scan can reuse its finalized blocks.
  const extended = useQuery(historyQuery(90, range === 90 || recent.isSuccess || recent.isError));
  const history = range === 30 ? recent : extended;
  const historyPending = history.isPending || history.isFetching;
  const metricName = metric === 'yield' ? 'APY' : 'share value';
  const historyStatus = historyPending ? `Loading ${range}-day ${metricName} history` : `${metric === 'yield' ? 'APY' : 'Share value'} history unavailable`;
  const observations = history.data ?? [];
  const latest = observations.at(-1)?.timestamp ?? 0;
  const shares = navHistoryRange(observations, range, latest);
  const shortReturns = useMemo(() => trailingNavReturns(recent.data ?? []), [recent.data]);
  const longReturns = useMemo(() => trailingNavReturns(extended.data ?? []), [extended.data]);
  const points = metric === 'yield'
    ? navHistoryRange(range === 30 ? shortReturns : longReturns, range, latest)
    : shares.map(point => ({ timestamp: point.timestamp, value: point.price }));
  const isApy = metric === 'yield';
  const label = isApy ? 'Historical APY' : 'Share value';
  const format = (value: number) => metric === 'yield' ? percent(value) : usd.format(value);
  const first = points[0];
  const last = points.at(-1);
  const period = isApy ? null : navPeriodReturn(shares);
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
  const periodMean = isApy ? meanReturn(points, range, latest) : null;
  const average = periodMean ?? (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  // Both reads must cover the same end date to contribute a breakdown value.
  const latestDay = Math.max(recent.data?.at(-1)?.timestamp ?? 0, extended.data?.at(-1)?.timestamp ?? 0);
  const breakdownFresh = useFreshObservation(latestDay);
  const breakdownPending = recent.isPending || recent.isFetching || extended.isPending || extended.isFetching;
  const means = [7, 30, 90].map(days => ({
    days, value: breakdownFresh ? meanReturn(longReturns, days, latestDay) ?? meanReturn(shortReturns, days, latestDay) : null,
  }));
  const observation = active ?? last;
  return <>
    <section className={`${plot.card} ${controls.card}`} aria-label="fxSAVE performance">
      <header className={controls.header}>
        <div className={controls.summary}>
          <div className={earn.readout}>
            <h3 aria-labelledby={id + '-label ' + id + '-value'}>
              <span className={earn.figureLabel} id={id + '-label'}>{isApy && <span className="sr-only">Historical </span>}{isApy ? 'APY' : 'Share value'}</span>
              <strong id={id + '-value'}>{ready && observation ? format(observation.value) :
                <MissingValue width="sm" status={historyPending ? 'loading' : 'unavailable'} label={`${label} ${historyPending ? 'loading' : 'unavailable'}`} announce={false} />}</strong>
              <InfoHelp minimal label={label}>
                <span>{isApy
                  ? 'Historical APY compounds the change in USD value per fxSAVE over the preceding 30 days to an annual rate, using a 365-day year. Current APY is a separate quote from f(x) Protocol.'
                  : 'USD value of one fxSAVE share at the sampled Ethereum block.'}</span>
                {ready && !isApy && period && period.days >= range && <span> The share value changed by {percent(period.percent)} over this range.</span>}
                {ready && observation && <span> Sampled <time dateTime={new Date(observation.timestamp).toISOString()}>{new Date(observation.timestamp).toUTCString()}</time>.</span>}
              </InfoHelp>
              {ready && active && <time className={earn.sampleDate} dateTime={new Date(active.timestamp).toISOString()}>{sampleDate.format(active.timestamp)}</time>}
            </h3>
          </div>
        </div>
        <div className={controls.toolbar} role="group" aria-label="Performance chart controls">
          <div className={controls.choices} role="group" aria-label="Performance metric">
            {(['yield', 'share'] as const).map(value => <button key={value} type="button" aria-pressed={metric === value} onClick={() => setMetric(value)}>{value === 'yield' ? 'APY' : 'Share value'}</button>)}
          </div>
          <div className={controls.choices} role="group" aria-label="Performance range">
            {([30, 90] as const).map(days => <button key={days} type="button" aria-pressed={range === days} onClick={() => setRange(days)}>{days}D</button>)}
          </div>
        </div>
      </header>
      <div className={controls.well}>
        {ready && observation && average !== null ? <>
          <HistoryPlot plotRef={ref} width={width} ticks={[format(maximum), format((minimum + maximum) / 2), format(minimum)]}
            dates={[0, .25, .5, .75, 1].map(fraction => date(start + (latest - start) * fraction))}
            slider={{ 'aria-label': `Explore fxSAVE ${isApy ? 'historical APY' : 'share value'}`, 'aria-valuemin': 0,
              'aria-valuemax': points.length - 1, 'aria-valuenow': inspection.index ?? points.length - 1, 'aria-describedby': id + '-hint',
              'aria-valuetext': `${date(observation.timestamp)}: ${format(observation.value)} ${isApy ? 'historical APY' : 'per fxSAVE'}`, ...inspection.handlers }}>
            <defs><linearGradient id={id + '-fill'} x1="0" y1="14" x2="0" y2="126" gradientUnits="userSpaceOnUse">
              <stop stopColor="currentColor" stopOpacity=".16" /><stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient></defs>
            {segments.map(segment => {
              const from = segment[0];
              const to = segment[segment.length - 1];
              return segment.length === 1
                ? <circle key={from.timestamp} cx={x(from.timestamp)} cy={y(from.value)} r="2" fill="currentColor" />
                : <polygon key={from.timestamp} fill={`url(#${id}-fill)`} points={`${x(from.timestamp)},126 ${segment.map(coords).join(' ')} ${x(to.timestamp)},126`} />;
            })}
            <line x1={8} x2={width - 8} y1={y(average)} y2={y(average)} className={plot.averageGuide} />
            <path d={line} className={plot.trace} vectorEffect="non-scaling-stroke" />
            <ChartIndicator key={`${metric}:${range}:${chartObservationSegment(points, inspection.index ?? points.length - 1, gapLimit)}`}
              x={x(observation.timestamp)} y={y(observation.value)} active={Boolean(active)} immediate={inspection.dragging} />
          </HistoryPlot>
          {!active && <HistoryAverage y={y(average)}>Avg {format(average)}</HistoryAverage>}
          <span id={id + '-hint'} className="sr-only">Drag horizontally to inspect observations. Swipe vertically to scroll. Arrow keys move between observations. Home and End select the first and last sample. Escape clears inspection.</span>
        </> : <div className={plot.axes}>
          <div ref={ref} className={earn.chartPlaceholder}>
            <MissingValue className={earn.loading} status={historyPending ? 'loading' : 'unavailable'} label={historyStatus} />
            {!historyPending && <button type="button" aria-label={`Retry ${range}-day ${metricName} history`} onClick={() => void history.refetch()}>Retry</button>}
          </div>
          <div className={plot.scale} aria-hidden="true">{[0, 1, 2].map(tick =>
            <MissingValue key={tick} width="sm" loading={historyPending} announce={false} />)}</div>
          <div className={plot.dates} aria-hidden="true">&nbsp;</div>
        </div>}
      </div>
      <div className={controls.footer}>
        <div className={earn.observation}>
          <a className={earn.source} aria-label="Performance source: fxSAVE contract (opens in a new tab)" href={FX_SAVE_SHARE_HISTORY_SOURCE} target="_blank" rel="noopener noreferrer">fxSAVE contract<ExternalLink size={12} aria-hidden="true" /></a>
          {ready && points.length < range + 1 && <small>{points.length} of {range + 1} daily observations</small>}
        </div>
        <ChartExport above getData={ready ? () => ({
          title: isApy ? 'fxSAVE historical APY (trailing 30 days)' : 'fxSAVE share value',
          slug: `earn-fxsave-${isApy ? 'historical-apy' : 'share-value'}`, range: range + 'D',
          unit: isApy ? '% APY' : 'USD / fxSAVE',
          source: 'Ethereum · fxSAVE NAV', start, end: latest, series: { kind: 'line', points, maxGapMs: gapLimit },
        }) : null} />
      </div>
    </section>
    <section className={earn.breakdown} aria-label="APY Breakdown">
      <h3>APY Breakdown</h3>
      {currentApy}
      <div className={earn.averages}>
        <MetricLabel minimalHelp label="Average historical APY" help="Each row is the arithmetic mean of the daily historical APYs over that period. Each daily APY compounds the previous 30 days of USD share-value growth to a 365-day rate. A row requires an observation for every day in its period." />
        <dl aria-label="Average historical APY">{means.map(({ days, value }) => <div key={days}>
          <dt>{days} days</dt>
          <dd data-state={value !== null ? 'ready' : breakdownPending ? 'loading' : 'unavailable'}>
            {value !== null ? percent(value) : <MissingValue width="sm" status={breakdownPending ? 'loading' : 'unavailable'} announce={false} label={breakdownPending ? `Loading ${days}-day mean` : `${days}-day mean unavailable`} />}
          </dd>
        </div>)}</dl>
      </div>
      {range === 30 && extended.isError && means[2].value === null && <button type="button" disabled={extended.isFetching} onClick={() => void extended.refetch()}>Retry 90D history</button>}
    </section>
  </>;
}
