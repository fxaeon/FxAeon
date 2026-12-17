'use client';

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { FX_SAVE_SHARE_HISTORY_SOURCE, HISTORY_DAY_MS } from '@/lib/fxSaveShareHistory';
import { HISTORY_TARGET_TOLERANCE_MS, navHistoryRange, navPeriodReturn, trailingNavReturns, type NavHistoryPoint, type ReturnPoint } from '@/lib/fxSavePerformance';
import { historyQuery } from '@/lib/fxSaveHistoryQuery';

import { InfoHelp, MetricLabel } from './InfoHelp';
import { MissingValue } from './MissingValue';
import { useChartWidth } from './useChartWidth';
import { ChartIndicator } from './ChartIndicator';
import { HistoryInspector, HistoryPlot } from './HistoryPlot';
import { ChartExport } from './ChartExport';
import plot from './HistoryPlot.module.css';
import controls from './HistoryControls.module.css';
import earn from './FxSaveHistory.module.css';

const chartDate = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const sampleDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const percent = (value: number) => `${value.toFixed(2)}%`;

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const gapLimit = 1.5 * HISTORY_DAY_MS;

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
function meanReturn(points: ReturnPoint[], days: number, latest: number) {
  const dayOf = (timestamp: number) => Math.floor((timestamp + HISTORY_TARGET_TOLERANCE_MS) / HISTORY_DAY_MS);
  const lastDay = dayOf(latest);
  const window = points.filter(point => dayOf(point.timestamp) > lastDay - days);
  return window.length === days && window.every((point, index) => dayOf(point.timestamp) === lastDay - days + 1 + index)
    ? window.reduce((sum, point) => sum + point.value, 0) / days : null;
}

const minimumObservations = 6;

function chartWindow(samples: NavHistoryPoint[] | undefined, returns: ReturnPoint[], range: 30 | 90, isApy: boolean) {
  const latest = samples?.at(-1)?.timestamp ?? 0;
  if (isApy) return { latest, points: navHistoryRange(returns, range, latest), period: null };
  const shares = navHistoryRange(samples ?? [], range, latest);
  return {
    latest,
    points: shares.map(point => ({ timestamp: point.timestamp, value: point.price })),
    period: navPeriodReturn(shares),
  };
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
  const shortReturns = useMemo(() => trailingNavReturns(recent.data ?? []), [recent.data]);
  const longReturns = useMemo(() => trailingNavReturns(extended.data ?? []), [extended.data]);
  const isApy = metric === 'yield';
  const label = isApy ? 'Historical APY' : 'Share value';
  const format = isApy ? percent : usd.format;
  const { latest, points, period } = useMemo(() => {
    const archive = chartWindow(extended.data, longReturns, range, isApy);
    if (range === 90 || !recent.data) return archive;
    const primary = chartWindow(recent.data, shortReturns, range, isApy);
    // A partial archive may still cover 30D. Keep the primary's gaps and
    // expiry for the same NAV window, even when the archive has more anchors.
    if (archive.points.length < minimumObservations) return primary;
    if (primary.points.length < minimumObservations) return archive;
    const newerWindow = archive.latest > primary.latest
      && archive.points.at(-1)!.timestamp > primary.points.at(-1)!.timestamp;
    return newerWindow && archive.points.length >= primary.points.length ? archive : primary;
  }, [recent.data, extended.data, shortReturns, longReturns, range, isApy]);
  const last = points.at(-1);
  const chartFresh = useFreshObservation(last?.timestamp);
  const ready = points.length >= minimumObservations && chartFresh;
  // Keep uncovered days on the time axis when a metric lacks its first or last sample.
  const start = Math.min(points[0]?.timestamp ?? latest, latest - range * HISTORY_DAY_MS);
  const sliderDate = new Date(start).getUTCFullYear() === new Date(latest).getUTCFullYear() ? chartDate : sampleDate;

  const series = useMemo(() => {
    if (!ready) return null;
    const values = points.map(point => point.value);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const padding = Math.max(isApy ? .1 : .0001, (high - low) * .15);
    const minimum = isApy ? low - padding : Math.max(0, low - padding);
    const maximum = Math.max(high + padding, minimum + padding * 2);
    const x = (timestamp: number) => 8 + (timestamp - start) / Math.max(1, latest - start) * (width - 16);
    const y = (value: number) => 126 - (value - minimum) / (maximum - minimum) * 112;
    const ticks: [string, string, string] = [format(maximum), format((minimum + maximum) / 2), format(minimum)];
    const periodMean = isApy ? meanReturn(points, range, latest) : null;
    const average = periodMean ?? values.reduce((sum, value) => sum + value, 0) / values.length;
    const guide = y(average);

    // Trace and fill share the same rounded coordinates and gaps.
    const segments: ReturnPoint[][] = [];
    const segmentIndex: number[] = [];
    for (const point of points) {
      const segment = segments.at(-1);
      if (!segment || point.timestamp - segment[segment.length - 1].timestamp > gapLimit) segments.push([point]);
      else segment.push(point);
      segmentIndex.push(segments.length - 1);
    }
    const coordinates = segments.map(segment => segment.map(point => `${x(point.timestamp).toFixed(2)},${y(point.value).toFixed(2)}`));
    const line = coordinates.map(run => 'M' + run.join(' L')).join(' ');
    const drawing = <>
      {segments.map((segment, index) => {
        const from = segment[0];
        const to = segment[segment.length - 1];
        return segment.length === 1
          ? <circle key={from.timestamp} cx={x(from.timestamp)} cy={y(from.value)} r="2" fill="currentColor" />
          : <polygon key={from.timestamp} fill={`url(#${id}-fill)`} points={`${x(from.timestamp)},126 ${coordinates[index].join(' ')} ${x(to.timestamp)},126`} />;
      })}
      <line x1={8} x2={width - 8} y1={guide} y2={guide} className={plot.averageGuide} />
      <path d={line} className={plot.trace} vectorEffect="non-scaling-stroke" />
    </>;
    return { x, y, ticks, drawing, average: format(average), segmentIndex };
  }, [ready, points, isApy, range, start, latest, width, format, id]);

  // Both reads must cover the same end date to contribute a breakdown value.
  const latestDay = Math.max(recent.data?.at(-1)?.timestamp ?? 0, extended.data?.at(-1)?.timestamp ?? 0);
  const breakdownFresh = useFreshObservation(latestDay);
  const breakdownPending = recent.isPending || recent.isFetching || extended.isPending || extended.isFetching;
  const means = useMemo(() => [7, 30, 90].map(days => ({
    days, value: breakdownFresh ? meanReturn(longReturns, days, latestDay) ?? meanReturn(shortReturns, days, latestDay) : null,
  })), [breakdownFresh, longReturns, shortReturns, latestDay]);
  const toolbar = <div className={controls.toolbar} role="group" aria-label="Performance chart controls">
    <div className={controls.choices} role="group" aria-label="Performance metric">
      {(['yield', 'share'] as const).map(value => <button key={value} type="button" aria-pressed={metric === value} onClick={() => setMetric(value)}>{value === 'yield' ? 'APY' : 'Share value'}</button>)}
    </div>
    <div className={controls.choices} role="group" aria-label="Performance range" data-equal-width="">
      {([30, 90] as const).map(days => <button key={days} type="button" aria-pressed={range === days} onClick={() => setRange(days)}>{days}D</button>)}
    </div>
  </div>;
  return <>
    <section className={`${plot.card} ${controls.card}`} aria-label="fxSAVE performance">
      <HistoryInspector points={points} start={start} end={latest} width={width} scope={`${metric}:${range}`} mode="nearest">
        {inspection => {
          const active = inspection.index === null ? undefined : points[inspection.index];
          const observation = active ?? last;
          const observedValue = ready && observation ? format(observation.value) : undefined;
          const sampled = ready && observation ? new Date(observation.timestamp) : undefined;
          return <>
            <header className={controls.header}>
              <div className={controls.summary}>
                <h3 className={earn.readout} aria-labelledby={id + '-label ' + id + '-value'} aria-describedby={series ? id + '-mean' : undefined}>
                  <span id={id + '-label'}>{label}</span>
                  <InfoHelp minimal label={label}>
                    <span>{isApy
                      ? 'Each point annualizes the previous 30 days of growth in the USD value of one fxSAVE. The 30D and 90D buttons change the chart range. Current APY is a separate estimate from f(x) Protocol.'
                      : 'USD value of one fxSAVE share at the sampled Ethereum block.'}</span>
                    {ready && !isApy && period && period.days >= range && <span> The share value changed by {percent(period.percent)} over this range.</span>}
                    {sampled && <span> Sampled <time dateTime={sampled.toISOString()}>{sampled.toUTCString()}</time>.</span>}
                  </InfoHelp>
                  <span className={earn.figures}>
                    <strong id={id + '-value'}>{observedValue ??
                      <MissingValue width="sm" status={historyPending ? 'loading' : 'unavailable'} label={`${label} ${historyPending ? 'loading' : 'unavailable'}`} announce={false} />}</strong>
                    {series && <span id={id + '-mean'} className={active ? 'sr-only' : earn.mean}>Avg {series.average}</span>}
                    {sampled && active && <time className={earn.sampleDate} dateTime={sampled.toISOString()}>{sampleDate.format(active.timestamp)}</time>}
                  </span>
                </h3>
              </div>
              {toolbar}
            </header>
            {series && observation ?
              <HistoryPlot id={id} plotRef={ref} width={width} ticks={series.ticks} startMs={start} endMs={latest} dateFormat={chartDate}
                slider={{ 'aria-label': `Explore fxSAVE ${isApy ? 'historical APY' : 'share value'}`, 'aria-valuemin': 0,
                  'aria-valuemax': points.length - 1, 'aria-valuenow': inspection.index ?? points.length - 1,
                  'aria-valuetext': `${sliderDate.format(observation.timestamp)}: ${observedValue} ${isApy ? 'historical APY' : 'per fxSAVE'}`, ...inspection.handlers }}>
                {series.drawing}
                <ChartIndicator key={`${metric}:${range}:${series.segmentIndex[inspection.index ?? points.length - 1]}`}
                  x={series.x(observation.timestamp)} y={series.y(observation.value)} active={Boolean(active)} immediate={inspection.dragging} />
              </HistoryPlot>
              : <div className={plot.axes}>
                <div ref={ref} className={plot.pendingTrack}>
                  <MissingValue className={earn.loading} status={historyPending ? 'loading' : 'unavailable'} label={historyStatus} />
                  {!historyPending && <button type="button" aria-label={`Retry ${range}-day ${metricName} history`} onClick={() => void history.refetch()}><RefreshCw aria-hidden="true" size={16} /></button>}
                </div>
                <div className={plot.scale} aria-hidden="true">{[0, 1, 2].map(tick =>
                  <MissingValue key={tick} width="sm" loading={historyPending} announce={false} />)}</div>
                <div className={plot.dates} aria-hidden="true">&nbsp;</div>
              </div>}
          </>;
        }}
      </HistoryInspector>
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
      <div className={earn.comparison}>
        {currentApy}
        <div className={earn.averages}>
          <MetricLabel minimalHelp label="Average historical APY" help="Each figure averages the daily trailing APYs for that period. Every day must have a reading. Each reading compounds 30 days of fxSAVE price changes over a 365-day year." />
          <dl aria-label="Average historical APY">{means.map(({ days, value }) => <div key={days}>
            <dt>{days} days</dt>
            <dd data-state={value !== null ? 'ready' : breakdownPending ? 'loading' : 'unavailable'}>
              {value !== null ? percent(value) : <MissingValue width="sm" status={breakdownPending ? 'loading' : 'unavailable'} announce={false} label={breakdownPending ? `Loading ${days}-day mean` : `${days}-day mean unavailable`} />}
            </dd>
          </div>)}</dl>
        </div>
      </div>
      {range === 30 && extended.isError && means[2].value === null && <button type="button" disabled={extended.isFetching} onClick={() => void extended.refetch()}>Retry 90D history</button>}
    </section>
  </>;
}
