'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { DeepPartial, IChartApi, ISeriesApi, TickMarkType, Time, TimeChartOptions, UTCTimestamp } from 'lightweight-charts';
import type { MarketCandleSnapshot, MarketCandle, LiveMarketRange } from '@/lib/liveMarket';
import type { ChartExportData } from '@/lib/chartExport';
import { formatScrubTime, RANGE_GRANULARITY_SECONDS, scrubChangePercent, type ChartScrubReading } from '@/lib/chartTime';
import { formatUsdPrice } from '@/lib/prices';

export const barMinutes: Record<LiveMarketRange, number> = { '1H': 1, '1D': 30, '7D': 180, '30D': 720 };
type ChartStyle = 'line' | 'candles';
type ChartModule = typeof import('lightweight-charts');
type ChartTheme = { accent: string; axis: string; grid: string; label: string; surface: string; up: string; down: string; font: string };
type SeriesEntry = { style: 'line'; series: ISeriesApi<'Area'> } | { style: 'candles'; series: ISeriesApi<'Candlestick'> };

// Group observed exchange bars on UTC boundaries. A missing interval stays empty.
export function groupTradeBars(candles: MarketCandle[], minutes: number) {
  const seconds = minutes * 60;
  const bars: (MarketCandle & { timestamp: number })[] = [];
  for (const candle of candles) {
    const timestamp = Math.floor(candle.time / seconds) * seconds;
    const last = bars.at(-1);
    if (last?.timestamp === timestamp) {
      last.high = Math.max(last.high, candle.high);
      last.low = Math.min(last.low, candle.low);
      last.close = candle.close;
      last.time = candle.time;
    } else {
      bars.push({ ...candle, timestamp });
    }
  }
  return bars;
}

/** The canvas cannot read CSS variables, so the chart samples the live tokens. */
function readChartTheme(): ChartTheme {
  const tokens = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) => tokens.getPropertyValue(name).trim() || fallback;
  return {
    accent: token('--mint-bright', '#7da5ff'),
    axis: token('--mut', '#b3b3b3'),
    grid: token('--line', '#2b2b2b'),
    label: token('--surface-3', '#282535'),
    surface: token('--surface', '#16151e'),
    up: token('--success', '#53d5a0'),
    down: token('--danger', '#ff5c70'),
    font: getComputedStyle(document.body).fontFamily || 'Inter, system-ui, sans-serif',
  };
}

/** `#rgb`/`#rrggbb` with an alpha channel; other color syntaxes pass through. */
function withAlpha(color: string, alpha: number): string {
  const hex = color.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (!hex) return alpha === 0 ? 'transparent' : color;
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex;
  const [red, green, blue] = [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16));
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

const axisDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const priceCents = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const priceWhole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
/** The crosshair keeps the exact price, including cents. */
function formatPrice(price: number) { return priceCents.format(price); }
/** Omit cents on large whole-dollar scales. A tight BTC range still needs its cents. */
function formatTickmarks(prices: number[]) {
  const wholeDollars = prices.every(price => Math.abs(price) >= 10_000 && Number.isInteger(price));
  return prices.map(price => (wholeDollars ? priceWhole : priceCents).format(price));
}

function chartOptions(theme: ChartTheme, module: ChartModule): DeepPartial<TimeChartOptions> {
  return {
    layout: { background: { color: 'transparent' }, textColor: theme.axis, fontFamily: theme.font, fontSize: 11, attributionLogo: true },
    localization: { priceFormatter: formatPrice, tickmarksPriceFormatter: formatTickmarks },
    grid: { vertLines: { visible: false }, horzLines: { color: withAlpha(theme.grid, 0.72), style: module.LineStyle.Solid } },
    // The bottom margin keeps the line clear of the attribution mark; the fill fades beneath it.
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.17, bottom: 0.23 } },
    timeScale: {
      borderVisible: false, timeVisible: true, secondsVisible: false, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true,
      tickMarkFormatter: (time: Time, type: TickMarkType) => typeof time === 'number' && type === module.TickMarkType.DayOfMonth
        ? axisDay.format(time * 1000) : null,
    },
    crosshair: {
      mode: module.CrosshairMode.Magnet,
      vertLine: { color: theme.axis, width: 1, style: module.LineStyle.Dashed, labelBackgroundColor: theme.label },
      horzLine: { color: withAlpha(theme.axis, 0.65), width: 1, style: module.LineStyle.Dashed, labelBackgroundColor: theme.label },
    },
    // A display chart: vertical swipes and the mouse wheel keep scrolling the page.
    handleScroll: { mouseWheel: false, vertTouchDrag: false },
    handleScale: { mouseWheel: false },
    // A long press scrubs; lifting the finger ends it, so the header returns to live.
    trackingMode: { exitMode: module.TrackingModeExitMode.OnTouchEnd },
  };
}

function lineOptions(theme: ChartTheme) {
  return {
    lineColor: theme.accent,
    lineWidth: 2 as const,
    relativeGradient: true,
    topColor: withAlpha(theme.accent, 0.26),
    bottomColor: withAlpha(theme.accent, 0),
    priceLineVisible: false,
    lastValueVisible: false,
    crosshairMarkerRadius: 4,
    crosshairMarkerBorderWidth: 2,
    crosshairMarkerBorderColor: theme.surface,
    crosshairMarkerBackgroundColor: theme.accent,
  };
}

function candleOptions(theme: ChartTheme) {
  return {
    upColor: theme.up, downColor: theme.down, borderVisible: false,
    wickUpColor: theme.up, wickDownColor: theme.down,
    priceLineVisible: false, lastValueVisible: false,
  };
}

function addPriceSeries(chart: IChartApi, module: ChartModule, style: ChartStyle, theme: ChartTheme): SeriesEntry {
  return style === 'line'
    ? { style, series: chart.addSeries(module.AreaSeries, lineOptions(theme)) }
    : { style, series: chart.addSeries(module.CandlestickSeries, candleOptions(theme)) };
}

type Plot = { chart: IChartApi; entry?: SeriesEntry };

function tradeChartBars(snapshot: MarketCandleSnapshot, style: ChartStyle) {
  return style === 'line' ? snapshot.candles.map(candle => ({ ...candle, timestamp: candle.time }))
    : groupTradeBars(snapshot.candles, barMinutes[snapshot.range]);
}

export function tradeChartExport(snapshot: MarketCandleSnapshot, style: ChartStyle): ChartExportData {
  const bars = tradeChartBars(snapshot, style);
  const { market, range } = snapshot;
  const intervalMs = barMinutes[range] * 60000;
  return {
    title: `${market} / USD`,
    slug: `trade-${market.toLowerCase()}-usd-${style}`, range, unit: 'USD',
    start: bars[0].timestamp * 1000, end: bars[bars.length - 1].time * 1000,
    series: style === 'line'
      ? { kind: 'line', maxGapMs: RANGE_GRANULARITY_SECONDS[range] * 1000, points: bars.map(bar => ({ timestamp: bar.timestamp * 1000, value: bar.close })) }
      : { kind: 'candles', intervalMs, points: bars.map(bar => ({ ...bar, timestamp: bar.timestamp * 1000 })) },
  };
}

export function TradeMarketPlot({ snapshot, chartStyle, onScrub, onReady }: {
  snapshot: MarketCandleSnapshot; chartStyle: ChartStyle; onScrub: (reading: ChartScrubReading | null) => void;
  onReady: (ready: boolean) => void;
}) {
  const [engine, setEngine] = useState<ChartModule | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedTime, setSelectedTime] = useState<number | null>(null);
  const instructionsId = useId();
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<Plot | null>(null);
  const bars = useMemo(() => tradeChartBars(snapshot, chartStyle), [snapshot, chartStyle]);
  const indexByTime = useMemo(() => new Map(bars.map((bar, index) => [bar.timestamp, index])), [bars]);

  useEffect(() => {
    let active = true;
    void import('lightweight-charts').then(module => { if (active) setEngine(module); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!engine || !host.current) return;
    let chart: IChartApi;
    try {
      chart = engine.createChart(host.current, { autoSize: true, ...chartOptions(readChartTheme(), engine) });
    } catch {
      setFailed(true);
      return;
    }
    plot.current = { chart };
    onReady(true);
    chart.subscribeCrosshairMove(({ point, time, seriesData }) => {
      const entry = plot.current?.entry;
      setSelectedTime(point && typeof time === 'number' && entry && seriesData.has(entry.series) ? time : null);
    });
    return () => { onReady(false); plot.current = null; chart.remove(); };
  }, [engine, onReady]);

  useEffect(() => {
    const state = plot.current;
    if (!engine || !state) return;
    const replace = state.entry?.style !== chartStyle;
    if (replace) {
      if (state.entry) state.chart.removeSeries(state.entry.series);
      state.entry = addPriceSeries(state.chart, engine, chartStyle, readChartTheme());
      setSelectedTime(null);
    }
    const entry = state.entry!;
    if (entry.style === 'line') {
      entry.series.setData(bars.map(bar => ({ time: bar.timestamp as UTCTimestamp, value: bar.close })));
    } else {
      entry.series.setData(bars.map(bar => ({ ...bar, time: bar.timestamp as UTCTimestamp })));
    }
    if (replace) state.chart.timeScale().fitContent();
  }, [engine, chartStyle, bars]);

  const index = selectedTime == null ? -1 : indexByTime.get(selectedTime) ?? -1;
  const selected = bars[index];
  const readout = selected ?? bars[bars.length - 1];
  const firstOpen = bars[0].open;
  const close = selected?.close;
  const time = selected?.time;
  useEffect(() => {
    onScrub(close !== undefined && time !== undefined ? { price: close, changePercent: scrubChangePercent(firstOpen, close), unixSeconds: time } : null);
  }, [close, time, firstOpen, onScrub]);
  useEffect(() => () => onScrub(null), [onScrub]);

  function clearSelection() {
    setSelectedTime(null);
    plot.current?.chart.clearCrosshairPosition();
  }
  function inspect(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Escape') { event.preventDefault(); clearSelection(); return; }
    if (!['Home', 'End', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'].includes(event.key)) return;
    const state = plot.current;
    if (!state?.entry) return;
    event.preventDefault();
    const last = bars.length - 1;
    const step = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? last : Math.max(0, Math.min(last, (index < 0 ? last : index) + step));
    const bar = bars[next];
    inspectBar(bar);
  }
  function inspectBar(bar: typeof readout) {
    const state = plot.current;
    if (state?.entry) state.chart.setCrosshairPosition(bar.close, bar.timestamp as UTCTimestamp, state.entry.series);
    setSelectedTime(bar.timestamp);
  }
  if (failed) return <div className="market-chart-skeleton" data-state="unavailable" role="status" aria-label="Market chart unavailable" />;
  return <div ref={host} className="market-chart-graphic" data-chart-style={chartStyle} role="slider" tabIndex={0}
    aria-label={`${snapshot.market} ${snapshot.range} USD price chart`} aria-orientation="horizontal" aria-describedby={instructionsId}
    aria-valuemin={0} aria-valuemax={bars.length - 1} aria-valuenow={index < 0 ? bars.length - 1 : index}
    aria-valuetext={`${formatUsdPrice(readout.close)} · ${formatScrubTime(readout.time, snapshot.range, 'en-GB', 'UTC')} UTC`}
    onFocus={event => { if (event.target === event.currentTarget && event.currentTarget.matches(':focus-visible')) inspectBar(readout); }}
    onKeyDown={inspect} onBlur={clearSelection}>
    <span id={instructionsId} className="sr-only">Use arrow keys to inspect prices. Home and End select the first and last. Escape returns to the current quote.</span>
  </div>;
}
