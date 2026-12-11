import { isLocalForkMode } from './fx/config';
import { readHistorySnapshot, saveHistorySnapshot } from './fxSaveHistoryCache';
import { fetchFxSaveShareHistory } from '@/lib/fxSaveShareHistory';

const reuseMs = 60 * 60_000;
type Range = 30 | 90;
let warm: { signal: AbortSignal; startedAt: number; result: ReturnType<typeof fetchFxSaveShareHistory> } | undefined;
let defaultReads = 0;

async function read(days: Range, signal: AbortSignal) {
  if (days === 30) defaultReads++;
  try {
    const points = await fetchFxSaveShareHistory(signal, days);
    signal.throwIfAborted();
    saveHistorySnapshot(days, points);
    return points;
  } finally {
    if (days === 30) defaultReads--;
  }
}

/** Start only the public, finalized chart read while the wallet UI is mounting. */
export function warmEarnHistory(signal: AbortSignal) {
  if (signal.aborted || defaultReads || isLocalForkMode()) return;
  const snapshot = readHistorySnapshot(30);
  if (snapshot && Date.now() - snapshot.readAt < reuseMs) return;
  const request = { signal, startedAt: Date.now(), result: read(30, signal) };
  warm = request;
  const release = () => { if (warm === request) warm = undefined; };
  signal.addEventListener('abort', release, { once: true });
  void request.result.catch(release);
}

export function historyQuery(days: Range, enabled: boolean) {
  return {
    queryKey: ['fxsave-nav-performance-v2', days],
    initialData: () => readHistorySnapshot(days)?.points,
    initialDataUpdatedAt: () => readHistorySnapshot(days)?.readAt,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const request = warm;
      if (days !== 30 || !request || request.signal.aborted || Date.now() - request.startedAt >= reuseMs) {
        return read(days, signal);
      }
      warm = undefined;
      const points = await request.result;
      signal.throwIfAborted();
      return points;
    },
    enabled, staleTime: reuseMs, gcTime: 2 * reuseMs, retry: false, refetchOnWindowFocus: false,
  };
}
