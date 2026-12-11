import { FX_SAVE_TOKEN_ADDRESS } from './fxSaveApy';
import { isLocalForkMode } from './fx/config';
import { HISTORY_DAY_MS, HISTORY_TARGET_TOLERANCE_MS, RETURN_WINDOW_MS, type NavHistoryPoint, type SharePricePoint } from './fxSavePerformance';

type Range = 30 | 90;
type Snapshot = { readAt: number; points: NavHistoryPoint[] };
const key = (days: Range) => `fxaeon:ethereum:${FX_SAVE_TOKEN_ADDRESS}:nav:v1:${days}`;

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

export function saveHistorySnapshot(days: Range, points: NavHistoryPoint[]) {
  if (typeof window === 'undefined' || isLocalForkMode()) return;
  try { window.localStorage.setItem(key(days), JSON.stringify({ readAt: Date.now(), points })); }
  catch { /* The query remains usable in memory. */ }
}
