'use client';

import { useEffect, useMemo } from 'react';
import type { MarketCandleSnapshot, MarketCandle, LiveMarketRange } from '@/lib/liveMarket';
import type { ChartScrubReading } from '@/lib/chartTime';
import { scrubChangePercent } from '@/lib/chartTime';
import { formatUsdPrice } from '@/lib/prices';
import { useChartInspection } from './useChartInspection';
import { useChartWidth } from './useChartWidth';
import styles from './TradeMarketChart.module.css';

export const barMinutes: Record<LiveMarketRange, number> = { '1H': 1, '1D': 30, '7D': 180, '30D': 720 };
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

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

export function TradeMarketPlot({ snapshot, chartStyle, price, onScrub }: {
  snapshot: MarketCandleSnapshot; chartStyle: 'line' | 'candles'; price: number;
  onScrub: (reading: ChartScrubReading | null) => void;
}) {
  const { ref, width } = useChartWidth();
  const bars = useMemo(() => groupTradeBars(snapshot.candles, barMinutes[snapshot.range]), [snapshot.candles, snapshot.range]);
  const first = bars[0];
  const last = bars[bars.length - 1];
  const { index, handlers, reset } = useChartInspection({ points: bars, start: first.timestamp, end: last.timestamp, width, scope: snapshot.market + snapshot.range, mode: 'nearest' });
  const selected = index === null ? undefined : bars[index];
  const close = selected?.close;
  const time = selected?.time;
  useEffect(() => {
    onScrub(close !== undefined && time !== undefined ? { price: close, changePercent: scrubChangePercent(first.open, close), unixSeconds: time } : null);
  }, [close, time, first.open, onScrub]);
  useEffect(() => () => onScrub(null), [onScrub]);

  const high = Math.max(snapshot.high, price);
  const low = Math.min(snapshot.low, price);
  const pad = Math.max((high - low) * .12, price * .0015);
  const ceiling = high + pad;
  const floor = Math.max(0, low - pad);
  const y = (value: number) => 4 + 92 * (ceiling - value) / (ceiling - floor);
  const x = (stamp: number) => bars.length === 1 ? width / 2 : 8 + (width - 16) * (stamp - first.timestamp) / (last.timestamp - first.timestamp);
  const ticks = [ceiling, (ceiling + floor) / 2, floor];
  const bodyWidth = Math.max(1, Math.min(7, .62 * (width - 16) * barMinutes[snapshot.range] * 60 / Math.max(1, last.timestamp - first.timestamp)));
  const ink = snapshot.percentChange < 0 ? 'var(--danger)' : 'var(--success)';
  const axisTime = (stamp: number, middle: boolean) => {
    const instant = stamp * 1000;
    if (snapshot.range === '1H' || (snapshot.range === '1D' && middle)) return timeFormat.format(instant);
    return dateFormat.format(instant) + (snapshot.range === '1D' ? ' ' + timeFormat.format(instant) : '');
  };
  return <div className={styles.stage} data-chart-style={chartStyle}>
    <div className={styles.plot} ref={ref}>
      <svg viewBox={`0 0 ${width} 100`} preserveAspectRatio="none" role="slider" tabIndex={0}
        aria-label={`${snapshot.market} ${snapshot.range} USD price chart`} aria-orientation="horizontal"
        aria-valuemin={0} aria-valuemax={bars.length - 1} aria-valuenow={index ?? bars.length - 1}
        aria-valuetext={`${formatUsdPrice((selected ?? last).close)} · ${dateFormat.format((selected ?? last).time * 1000)} ${timeFormat.format((selected ?? last).time * 1000)} UTC`}
        {...handlers} onPointerUp={event => { handlers.onPointerUp(event); if (event.pointerType !== 'mouse') reset(); }}>
        {ticks.map(value => <line key={value} x1="0" x2={width} y1={y(value)} y2={y(value)} stroke="var(--line)" />)}
        {chartStyle === 'line'
          ? <polyline points={bars.map(bar => x(bar.timestamp) + ',' + y(bar.close)).join(' ')} fill="none" stroke={ink} strokeWidth="2" strokeLinejoin="round" />
          : bars.map(bar => <g key={bar.timestamp} style={{ color: bar.close >= bar.open ? 'var(--success)' : 'var(--danger)' }}>
              <line x1={x(bar.timestamp)} x2={x(bar.timestamp)} y1={y(bar.high)} y2={y(bar.low)} stroke="currentColor" />
              <rect x={x(bar.timestamp) - bodyWidth / 2} y={y(Math.max(bar.open, bar.close))} width={bodyWidth} height={Math.max(.65, Math.abs(y(bar.open) - y(bar.close)))} fill="currentColor" />
            </g>)}
        <line x1="0" x2={width} y1={y(price)} y2={y(price)} stroke={ink} strokeDasharray="2 4" />
        {selected && <line x1={x(selected.timestamp)} x2={x(selected.timestamp)} y1="0" y2="100" stroke="var(--mut)" strokeDasharray="3 4" />}
      </svg>
      {selected && <i className={styles.marker} style={{ left: x(selected.timestamp), top: y(selected.close) + '%' }} />}
    </div>
    <div className={styles.priceAxis} aria-hidden="true">
      {ticks.map(value => Math.abs(y(value) - y(price)) > 11 && <span key={value} style={{ top: y(value) + '%' }}>{formatUsdPrice(value).slice(1)}</span>)}
      <b style={{ top: y(price) + '%', background: ink }}>{formatUsdPrice(price)}</b>
    </div>
    <div className={styles.timeAxis} aria-hidden="true"><span>{axisTime(first.time, false)}</span>
      {width > 210 && bars.length > 2 && <span>{axisTime((first.time + last.time) / 2, true)}</span>}
      <span>{axisTime(last.time, false)}</span></div>
  </div>;
}
