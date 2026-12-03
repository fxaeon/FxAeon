import type { MarketCandle } from './liveMarket';

/** Export coordinates are UTC milliseconds. */
type ValuePoint = { timestamp: number; value: number | string };
export type ChartSeries =
  | { kind: 'line'; points: readonly ValuePoint[]; maxGapMs: number }
  | { kind: 'step'; points: readonly ValuePoint[] }
  | { kind: 'candles'; points: readonly (MarketCandle & { timestamp: number })[]; intervalMs: number };

export type ChartExportData = {
  title: string;
  slug: string;
  range: string;
  unit: string;
  source?: string;
  start: number;
  end: number;
  series: ChartSeries;
};

export function chartFilename(data: ChartExportData) {
  const date = new Date(data.end).toISOString().slice(0, 10);
  return `fxaeon-${data.slug}-${data.range.toLowerCase()}-${date}.png`;
}
