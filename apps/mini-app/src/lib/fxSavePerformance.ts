/** Pure, display-only performance math. Never a quote or transaction input. */
export const HISTORY_DEADLINE_MS = 30_000;
export const HISTORY_DAY_MS = 86_400_000;
export const RETURN_WINDOW_MS = 30 * HISTORY_DAY_MS;
export const HISTORY_TARGET_TOLERANCE_MS = 60_000;
/** An archive scan already ran. Only an explicit new read should start another. */
export class NavArchiveUnavailableError extends Error {}
export type SharePricePoint = { timestamp: number; price: number };
export type NavHistoryPoint = SharePricePoint & { windowStart?: SharePricePoint };
export type ReturnPoint = { timestamp: number; value: number };

function valid(point: SharePricePoint): boolean {
  return Number.isSafeInteger(point.timestamp) && point.timestamp > 0 && Number.isFinite(point.price) && point.price > 0;
}

/** Historical APY (%) compounds the observed NAV ratio over a 365-day year.
 * Use the actual elapsed block time and require the complete trailing window. */
export function annualizedNavReturn(start: SharePricePoint, end: SharePricePoint): number | null {
  const elapsed = end.timestamp - start.timestamp;
  if (!valid(start) || !valid(end) || elapsed < RETURN_WINDOW_MS || elapsed > RETURN_WINDOW_MS + HISTORY_TARGET_TOLERANCE_MS) return null;
  const value = Math.expm1(Math.log(end.price / start.price) * (365 * HISTORY_DAY_MS / elapsed)) * 100;
  return Number.isFinite(value) ? value : null;
}

export function trailingNavReturns(points: readonly NavHistoryPoint[]): ReturnPoint[] {
  const sorted = points.filter(valid).slice().sort((a, b) => a.timestamp - b.timestamp);
  const result: ReturnPoint[] = [];
  let start = 0;
  for (const end of sorted) {
    const target = end.timestamp - RETURN_WINDOW_MS;
    while (start + 1 < sorted.length && sorted[start + 1].timestamp <= target) start++;
    const anchor = end.windowStart ?? sorted[start];
    const value = anchor ? annualizedNavReturn(anchor, end) : null;
    if (value !== null) result.push({ timestamp: end.timestamp, value });
  }
  return result;
}

/** Exclude the baseline and require one observation for every UTC day. */
export function meanReturn(points: readonly ReturnPoint[], days: number, latest: number): number | null {
  const dayOf = (timestamp: number) => Math.floor((timestamp + HISTORY_TARGET_TOLERANCE_MS) / HISTORY_DAY_MS);
  const lastDay = dayOf(latest);
  const window = points.filter(point => dayOf(point.timestamp) > lastDay - days);
  return window.length === days && window.every((point, index) => dayOf(point.timestamp) === lastDay - days + 1 + index)
    ? window.reduce((sum, point) => sum + point.value, 0) / days : null;
}

/** UTC boundaries are stable across range changes; the warmup stays hidden. */
export function navHistoryRange<T extends { timestamp: number }>(points: readonly T[], days: 30 | 90, latest: number): T[] {
  const cutoff = Math.floor((latest + HISTORY_TARGET_TOLERANCE_MS) / HISTORY_DAY_MS) * HISTORY_DAY_MS - days * HISTORY_DAY_MS - HISTORY_TARGET_TOLERANCE_MS;
  return points.filter(point => point.timestamp >= cutoff && point.timestamp <= latest);
}

export function navPeriodReturn(points: readonly SharePricePoint[]): { percent: number; days: number } | null {
  const first = points[0], last = points.at(-1);
  if (!first || !last || !valid(first) || !valid(last) || last.timestamp <= first.timestamp) return null;
  const percent = (last.price / first.price - 1) * 100;
  return Number.isFinite(percent) ? { percent, days: (last.timestamp - first.timestamp) / HISTORY_DAY_MS } : null;
}
