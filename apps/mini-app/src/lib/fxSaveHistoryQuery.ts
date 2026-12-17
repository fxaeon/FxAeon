import type { QueryClient } from '@tanstack/react-query';
import { isLocalForkMode } from './fx/config';
import { warmEarnActivity } from './fxSaveActivityQuery';
import { hasCompleteHistory, readHistorySnapshot, saveHistorySnapshot } from './fxSaveHistoryCache';
import { HISTORY_DEADLINE_MS, NavArchiveUnavailableError, type NavHistoryPoint } from './fxSavePerformance';
import { fetchFxSaveShareHistory } from '@/lib/fxSaveShareHistory';

const reuseMs = 60 * 60_000;
const partialReuseMs = 60_000;
type Range = 30 | 90;
type HistoryQueryState = { state: { data?: NavHistoryPoint[]; dataUpdatedAt: number } };
let warm: { signal: AbortSignal; startedAt: number; result: ReturnType<typeof fetchFxSaveShareHistory> } | undefined;
let defaultReads = 0;

function freshness(days: Range, points: NavHistoryPoint[] | undefined, readAt: number) {
  return points && hasCompleteHistory(days, points, readAt) ? reuseMs : partialReuseMs;
}

async function read(days: Range, signal: AbortSignal, deadlineMs = HISTORY_DEADLINE_MS, startupHead?: Promise<bigint>) {
  if (days === 30) defaultReads++;
  try {
    const points = await fetchFxSaveShareHistory(signal, days, { deadlineMs, startupHead });
    signal.throwIfAborted();
    return saveHistorySnapshot(days, points);
  } finally {
    if (days === 30) defaultReads--;
  }
}

/** Start independent public reads while the wallet UI is mounting. */
export function warmEarnHistory(signal: AbortSignal) {
  if (signal.aborted || defaultReads || isLocalForkMode()) return;
  if (warm && Date.now() - warm.startedAt < HISTORY_DEADLINE_MS) return;
  let startupHead: Promise<bigint> | undefined;
  try { startupHead = warmEarnActivity(signal); } catch { /* NAV can still use a deployment seed without RPC. */ }
  const snapshot = readHistorySnapshot(30);
  if (snapshot && Date.now() - snapshot.readAt < freshness(30, snapshot.points, snapshot.readAt)) return;
  const request = { signal, startedAt: Date.now(), result: read(30, signal, HISTORY_DEADLINE_MS, startupHead) };
  warm = request;
  const release = () => { if (warm === request) warm = undefined; };
  signal.addEventListener('abort', release, { once: true });
  // Hand a completed scan failure to the first observer too. Dropping it
  // before mount would immediately schedule another full archive scan.
  void request.result.catch(error => {
    if (!(error instanceof NavArchiveUnavailableError)) release();
  });
}

export function historyQuery(days: Range, enabled: boolean) {
  const queryKey = ['fxsave-nav-performance-v2', days];
  return {
    queryKey,
    initialData: () => readHistorySnapshot(days)?.points,
    initialDataUpdatedAt: () => readHistorySnapshot(days)?.readAt,
    queryFn: async ({ signal, client }: { signal: AbortSignal; client?: QueryClient }) => {
      const request = warm;
      if (days !== 30 || !request) return read(days, signal);
      // A warm result may already have hydrated the chart via initialData.
      // An explicit retry must then go back to the reader.
      const updatedAt = client?.getQueryState(queryKey)?.dataUpdatedAt ?? 0;
      if (request.signal.aborted || updatedAt >= request.startedAt || Date.now() - request.startedAt >= HISTORY_DEADLINE_MS) {
        warm = undefined;
        return read(days, signal);
      }
      try {
        const points = await request.result;
        signal.throwIfAborted();
        return points;
      } catch (error) {
        signal.throwIfAborted();
        const remaining = HISTORY_DEADLINE_MS - Math.max(0, Date.now() - request.startedAt);
        if (error instanceof NavArchiveUnavailableError || remaining <= 0) throw error;
        return read(days, signal, remaining);
      } finally {
        if (warm === request) warm = undefined;
      }
    },
    enabled, gcTime: 2 * reuseMs, retry: false,
    staleTime: ({ state }: HistoryQueryState) => freshness(days, state.data, state.dataUpdatedAt),
    refetchOnWindowFocus: ({ state }: HistoryQueryState) =>
      Boolean(state.data && !hasCompleteHistory(days, state.data, state.dataUpdatedAt)),
  };
}
