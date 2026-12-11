'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { formatUnits } from 'viem';
import { BORROW_HISTORY_MAX_INDEX_AGE_SECONDS, readBorrowFundingHistory, readBorrowFundingSnapshot, type BorrowFundingHistoryRange } from '@/lib/fx/borrowFundingHistory';
import { BORROW_FUNDING_PERIODS_PER_YEAR, formatBorrowFundingApr, formatBorrowFundingEightHour } from '@/lib/fx/borrowFunding';
import type { FxSdkMarket } from '@/lib/fx/tokens';
import { MetricLabel } from './InfoHelp';
import { MissingValue } from './MissingValue';
import { useChartWidth } from './useChartWidth';
import { useChartInspection } from './useChartInspection';
import { ChartIndicator } from './ChartIndicator';
import { chartStepObservations } from '@/lib/chartObservation';
import { HistoryAverage, HistoryPlot } from './HistoryPlot';
import { ChartExport } from './ChartExport';
import plot from './HistoryPlot.module.css';
import controls from './HistoryControls.module.css';

const date = (timestamp: number, year = false) => new Date(timestamp * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...(year ? { year: 'numeric' as const } : {}) });
const ranges: BorrowFundingHistoryRange[] = ['1M', '3M', '6M', '1Y', 'All'];

/** Round the overview headline in integer hundredths of a percent. */
function overviewApr(ratio: bigint): string {
  const hundredth = 10n ** 14n;
  if (ratio > 0n && ratio < hundredth) return formatBorrowFundingApr(ratio);
  const rounded = (ratio + hundredth / 2n) / hundredth;
  const prefix = rounded * hundredth === ratio ? '' : '≈ ';
  return `${prefix}${rounded / 100n}.${String(rounded % 100n).padStart(2, '0')}%`;
}

/** Round the axis in the selected unit. Observation readouts still use the
 * original bigint ratio and protocol formatter. */
function fundingAxis(peak: bigint, annual: boolean): { ceilingRatio: number; ticks: [string, string, string] } {
  const ratioPerPercent = 1e16 * (annual ? 1 : Number(BORROW_FUNDING_PERIODS_PER_YEAR));
  const peakPercent = Number(peak || 10n ** 16n) / ratioPerPercent;
  const halfRange = peakPercent * 1.04 / 2;
  const magnitude = 10 ** Math.floor(Math.log10(halfRange));
  const multiple = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10].find(value => value * magnitude >= halfRange) ?? 10;
  const step = multiple * magnitude;
  const label = (value: number) => {
    const rounded = Number(value.toPrecision(12));
    return `${rounded >= 1e6 || rounded < 1e-5 ? rounded.toExponential().replace('e+', 'e') : rounded}%`;
  };
  return { ceilingRatio: 2 * step * ratioPerPercent, ticks: [label(2 * step), label(step), '0%'] };
}

export function useBorrowHistoryWindow(market: FxSdkMarket, range: BorrowFundingHistoryRange, enabled = true) {
  const queryClient = useQueryClient();
  const saved = useMemo(() => queryClient.getQueryData(['borrow-funding-history', market, range]) === undefined
    ? readBorrowFundingSnapshot(market, range) : undefined, [queryClient, market, range]);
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
    initialData: saved?.history, initialDataUpdatedAt: saved?.readAt,
    enabled: enabled && foreground,
    staleTime: ({ state }) => Math.max(0, Math.min(5 * 60_000,
      ((state.data?.indexedAt ?? 0) + BORROW_HISTORY_MAX_INDEX_AGE_SECONDS) * 1000 - state.dataUpdatedAt)),
    gcTime: 10 * 60_000, retry: false, refetchOnWindowFocus: true,
    refetchInterval: enabled && foreground ? 5 * 60_000 : false, refetchIntervalInBackground: false });
  const indexedAt = !history.isPlaceholderData && history.data?.market === market ? history.data.indexedAt : undefined;
  const expiresAt = indexedAt === undefined ? 0 : (indexedAt + BORROW_HISTORY_MAX_INDEX_AGE_SECONDS) * 1000;
  const [, updateClock] = useState(0);
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => updateClock(clock => clock + 1), Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  const now = Date.now();
  const data = indexedAt !== undefined && indexedAt <= now / 1000 + 60 && now < expiresAt ? history.data ?? null : null;
  return { data, history, online, foreground, loading: history.isPending && online !== false };
}

/** Official pool snapshots: eight-hour collateral charges, separate from yield. */
export function BorrowFundingHistory({ market, overview = false }: { market: FxSdkMarket; overview?: boolean }) {
  const { ref, width } = useChartWidth();
  const id = useId();
  const [range, setRange] = useState<BorrowFundingHistoryRange>('1Y');
  const [annualUnits, setAnnual] = useState(true);
  const annual = overview || annualUnits;
  const { data, history, online, foreground, loading } = useBorrowHistoryWindow(market, range);
  // Preserve the effective baseline's real date; the last equal-time row wins.
  const points = data ? chartStepObservations(data.snapshots, data.startAt) : [];
  const last = points.at(-1);
  const inspection = useChartInspection({ points, start: data?.startAt ?? 0, end: data?.endAt ?? 0, width, scope: `${market}:${range}`, mode: 'step' });
  const activeIndex = inspection.index;
  const active = activeIndex === null ? undefined : points[activeIndex];
  const formatRate = annual ? formatBorrowFundingApr : formatBorrowFundingEightHour;
  const averageLabel = annual ? 'Avg Funding Cost' : 'Avg Funding Cost / 8h';
  const unit = annual ? 'APR' : 'per eight hours';
  const peak = points.reduce((max, point) => point.ratio > max ? point.ratio : max, 0n);
  const axis = fundingAxis(peak, annual);
  const x = (timestamp: number) => 8 + Math.max(0, timestamp - (data?.startAt ?? 0)) / Math.max(1, (data?.endAt ?? 0) - (data?.startAt ?? 0)) * (width - 16);
  const y = (ratio: bigint) => 126 - 112 * Number(ratio) / axis.ceilingRatio;
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'H'}${x(point.timestamp).toFixed(2)}${index === 0 ? ',' : ' V'}${y(point.ratio).toFixed(2)}`).join(' ') + (data && last ? ` H${x(data.endAt).toFixed(2)}` : '');
  const observation = active ?? last;
  const observedAt = observation ? new Date(observation.timestamp * 1000).toISOString() : undefined;
  const observedDate = observation ? date(observation.timestamp, true) : undefined;
  // Equal-time snapshots already share one keyboard stop. Expose seconds only
  // where two distinct neighboring observations would read as the same minute.
  const sharesMinute = active && activeIndex !== null && [points[activeIndex - 1], points[activeIndex + 1]].some(
    neighbor => neighbor && Math.floor(neighbor.timestamp / 60) === Math.floor(active.timestamp / 60),
  );
  const observedLabel = active && observedAt ? `${observedDate} · ${observedAt.slice(11, sharesMinute ? 19 : 16)} UTC` : observedDate;
  const averageRatio = data?.averageRatio;
  const plotPending = loading || (history.isFetching && foreground);
  const plotLabel = plotPending ? 'Loading funding history' : online === false ? 'Offline · funding history unavailable' : 'Funding history unavailable';
  return <section className={`${plot.card} ${controls.card} ${controls.funding}`} data-overview={overview || undefined} aria-label={`${market} borrow funding history`}>
    <header className={controls.header}>
      <div className={controls.summary}>
        <h3><MetricLabel minimalHelp label={`${averageLabel} (${range})`}
          help={<>{`Time-weighted gross funding cost on the whole collateral over the covered dates, before any short-pool offset. Shown as ${annual ? 'annualized APR' : 'a charge per 8 hours'}. Each step holds the observed rate until the next snapshot or verified index block.`}{annual && averageRatio != null && <span> {formatUnits(averageRatio, 16)}% APR</span>}</>} /></h3>
      </div>
      <div className={controls.toolbar} role="group" aria-label="Funding chart controls">
        <div className={controls.choices} role="group" aria-label="Funding history period">
          {ranges.map(value => <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>{value}</button>)}
        </div>
        {!overview && <div className={controls.choices} role="group" aria-label="Funding chart units">
          <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)}>APR</button>
          <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)}>8h</button>
        </div>}
      </div>
    </header>
    <div className={controls.well}>
      {data && last && observation ? <>
        <HistoryPlot plotRef={ref} width={width} ticks={axis.ticks}
          dates={[0, .25, .5, .75, 1].map(fraction => new Date((data.startAt + (data.endAt - data.startAt) * fraction) * 1000).toLocaleDateString('en-US', { month: 'short', ...(range === '1M' || range === '3M' ? { day: 'numeric' as const } : { year: '2-digit' as const }), timeZone: 'UTC' }))}
          slider={{ 'aria-label': 'Explore historical gross funding', 'aria-valuemin': 0, 'aria-valuemax': points.length - 1,
            'aria-valuenow': activeIndex ?? points.length - 1, 'aria-describedby': id + '-hint',
            'aria-valuetext': `${observedAt}: ${formatRate(observation.ratio)} ${unit}`, ...inspection.handlers }}>
          <defs>
            <linearGradient id={id + '-wash'} x1="0" y1="14" x2="0" y2="126" gradientUnits="userSpaceOnUse">
              <stop stopColor="currentColor" stopOpacity=".16" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line} V126 H${x(points[0].timestamp).toFixed(2)} Z`} fill={`url(#${id}-wash)`} aria-hidden="true" />
          {averageRatio != null && <line aria-hidden="true" className={plot.averageGuide} x1={8} x2={width - 8} y1={y(averageRatio)} y2={y(averageRatio)} />}
          <path d={line} className={plot.trace} vectorEffect="non-scaling-stroke" />
          <ChartIndicator key={market + range} x={x(active ? active.timestamp : data.endAt)} y={y(observation.ratio)} active={Boolean(active)} immediate={inspection.dragging} step />
        </HistoryPlot>
        <span id={id + '-hint'} className="sr-only">Drag or use arrow keys to inspect snapshots. Home and End select the first and last observation. Escape clears inspection. Dates are UTC.</span>
      </> : <div className={plot.axes}>
        <div className={plot.pendingTrack}>
          <div className={`skeleton ${plot.plotShape}`} data-state={plotPending ? 'loading' : 'unavailable'} role="img" aria-label={plotLabel} />
          {!plotPending && <button type="button" aria-label="Retry funding history" title="Retry funding history" disabled={!foreground} onClick={() => void history.refetch()}><RefreshCw size={16} aria-hidden="true" /></button>}
        </div>
        <div className={plot.scale} aria-hidden="true">{[0, 1, 2].map(i => <MissingValue key={i} width="xs" loading={plotPending} announce={false} />)}</div>
        <div className={plot.dates} aria-hidden="true"><div className={plot.datePlaceholders}>
          <MissingValue width="sm" loading={plotPending} announce={false} /><MissingValue width="sm" loading={plotPending} announce={false} />
        </div></div>
      </div>}
      <HistoryAverage y={averageRatio != null && !active ? y(averageRatio) : undefined}>
        Avg <b title={annual && averageRatio != null ? formatUnits(averageRatio, 16) + '%' : undefined}>
          {averageRatio != null ? (overview ? overviewApr(averageRatio) : formatRate(averageRatio)) : <MissingValue width="sm" loading={plotPending} label="Average gross funding" announce={false} />}</b> {annual ? 'APR' : '/ 8h'}
      </HistoryAverage>
    </div>
    <div className={controls.footer}>
      <div className={controls.snapshot} data-active={Boolean(active)}>
        <span>{active ? 'Selected rate' : 'Latest rate'}</span>
        <strong>{observation ? <>{formatRate(observation.ratio)} <small>{annual ? 'APR' : '/ 8h'}</small></>
          : <MissingValue width="md" loading={plotPending} label="Funding observation" announce={false} />}</strong>
        {observedAt && (active || !overview) ? <time dateTime={observedAt} title={observedAt}>{observedLabel}</time>
          : null}
      </div>
      <ChartExport above getData={data && last ? () => ({
        title: `${market} gross funding`, slug: `borrow-${market.toLowerCase()}-funding-${annual ? 'apr' : '8h'}`,
        range, unit: annual ? '% APR' : '% / 8h',
        start: data.startAt * 1000, end: data.endAt * 1000, source: 'f(x) Protocol · Funding index',
        series: { kind: 'step', points: points.map(p => ({
          timestamp: p.timestamp * 1000,
          value: annual ? formatUnits(p.ratio, 16) : formatUnits(p.ratio * 100000000n / BORROW_FUNDING_PERIODS_PER_YEAR, 24),
        })) },
      }) : null} />
    </div>
    {!overview && <div className={plot.meta}><span>{market === 'ETH' ? 'stETH collateral' : 'WBTC collateral'}</span><a href="https://fx.aladdin.club/v2/fxmint" target="_blank" rel="noopener noreferrer">f(x) Advanced<ExternalLink size={11} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a></div>}
  </section>;
}
