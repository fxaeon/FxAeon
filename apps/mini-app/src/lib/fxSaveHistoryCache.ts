import { FX_SAVE_TOKEN_ADDRESS } from './fxSaveApy';
import { isLocalForkMode } from './fx/config';
import { HISTORY_DAY_MS, HISTORY_TARGET_TOLERANCE_MS, RETURN_WINDOW_MS, type NavHistoryPoint, type SharePricePoint } from './fxSavePerformance';

type Range = 30 | 90;
type Snapshot = { readAt: number; points: NavHistoryPoint[] };
const key = (days: Range) => `fxaeon:ethereum:${FX_SAVE_TOKEN_ADDRESS}:nav:v1:${days}`;

/** Check the merged observations, including older snapshots without explicit anchors. */
export function hasCompleteHistory(days: Range, points: NavHistoryPoint[], readAt: number) {
  if (points.length !== days + 31) return false;
  const boundary = Math.floor(readAt / HISTORY_DAY_MS) * HISTORY_DAY_MS;
  return points.every((point, index) => {
    const target = boundary - (points.length - 1 - index) * HISTORY_DAY_MS;
    if (point.timestamp > target || target - point.timestamp > HISTORY_TARGET_TOLERANCE_MS) return false;
    if (index < 30) return true;
    const anchor = point.windowStart ?? points[index - 30];
    const elapsed = point.timestamp - anchor.timestamp;
    return elapsed >= RETURN_WINDOW_MS && elapsed <= RETURN_WINDOW_MS + HISTORY_TARGET_TOLERANCE_MS;
  });
}

function validPoint(value: unknown, now: number): value is SharePricePoint {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<SharePricePoint>;
  return typeof p.timestamp === 'number' && Number.isSafeInteger(p.timestamp)
    && p.timestamp > now - 157 * HISTORY_DAY_MS && p.timestamp <= now
    && typeof p.price === 'number' && Number.isFinite(p.price) && p.price > 0 && p.price < 10;
}

/** Display-only daily observations from finalized Ethereum blocks. */
export function readHistorySnapshot(days: Range, now = Date.now()): Snapshot | undefined {
  if (typeof window === 'undefined' || isLocalForkMode()) return;
  try {
    const raw = window.localStorage.getItem(key(days));
    if (!raw || raw.length > 32_768) return;
    const snapshot: Snapshot = JSON.parse(raw);
    if (!snapshot || !Number.isSafeInteger(snapshot.readAt) || snapshot.readAt > now
      || now - snapshot.readAt >= 3 * HISTORY_DAY_MS || !Array.isArray(snapshot.points)
      || snapshot.points.length < 2 || snapshot.points.length > days + 31) return;
    let previous = 0;
    for (const point of snapshot.points) {
      if (!validPoint(point, snapshot.readAt) || point.timestamp <= previous) return;
      if (point.windowStart !== undefined) {
        if (!validPoint(point.windowStart, snapshot.readAt)) return;
        const overshoot = point.timestamp - point.windowStart.timestamp - RETURN_WINDOW_MS;
        if (overshoot < 0 || overshoot > HISTORY_TARGET_TOLERANCE_MS) return;
      }
      previous = point.timestamp;
    }
    if (now - previous <= 3 * HISTORY_DAY_MS) return snapshot;
  } catch { /* Storage is optional in embedded browsers. */ }
}

/** A partial archive read can add verified days without erasing earlier observations. */
export function mergeHistoryPoints(days: Range, previous: NavHistoryPoint[], incoming: NavHistoryPoint[]) {
  const dayFor = (point: NavHistoryPoint) => Math.floor((point.timestamp + HISTORY_TARGET_TOLERANCE_MS) / HISTORY_DAY_MS);
  const samples = new Map(previous.map(point => [dayFor(point), point]));
  for (const point of incoming) {
    const day = dayFor(point);
    const old = samples.get(day);
    // Retain an exact trailing anchor only when it belongs to this same sample.
    samples.set(day, !point.windowStart && old?.windowStart && old.timestamp === point.timestamp && old.price === point.price
      ? old : point);
  }
  if (!samples.size) return [];
  const firstDay = Math.max(...samples.keys()) - days - 30;
  return Array.from(samples).filter(([day]) => day >= firstDay).sort(([a], [b]) => a - b).map(([, point]) => point);
}

export function saveHistorySnapshot(days: Range, incoming: NavHistoryPoint[]) {
  if (typeof window === 'undefined' || isLocalForkMode()) return incoming;
  const now = Date.now();
  const previous = readHistorySnapshot(days, now);
  const points = previous ? mergeHistoryPoints(days, previous.points, incoming) : incoming;
  try { window.localStorage.setItem(key(days), JSON.stringify({ readAt: now, points })); }
  catch { /* The query remains usable in memory. */ }
  return points;
}
