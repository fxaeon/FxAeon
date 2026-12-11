import { fetchFxSaveApy, type FxSaveApyResponse } from '@/lib/fxSaveApy';
import { FX_SAVE_APY_MAX_AGE_MS, FX_SAVE_APY_REUSE_MS, fxSaveApyObservationIsCurrent, shouldRefreshFxSaveApy } from './fxSaveApyCache';
import { readFxSaveMarket, saveFxSaveMarket } from './fxSavePublicCache';
import { isLocalForkMode } from './fx/config';

type MarketStatus = 'loading' | 'ready' | 'unavailable';
type Listener = (quote: FxSaveApyResponse | null, status: MarketStatus) => void;
const listeners = new Set<Listener>();
let session: ReturnType<typeof start> | undefined;
let stopTimer: number | undefined;

/** A single public feed request and expiry deadline span the provider handoff. */
function start() {
  let quote = readFxSaveMarket();
  let status: MarketStatus = quote ? 'ready' : 'loading';
  let pending: { controller: AbortController; result: Promise<void> } | undefined;
  let expiryTimer: number | undefined;
  let refreshTimer: number | undefined;
  const notify = () => { for (const listener of listeners) listener(quote, status); };
  function expire() {
    if (quote && !fxSaveApyObservationIsCurrent(quote)) {
      quote = null;
      status = 'unavailable';
      notify();
    }
  }
  function scheduleExpiry() {
    window.clearTimeout(expiryTimer);
    if (quote) expiryTimer = window.setTimeout(expire, Math.max(0, quote.observedAt + FX_SAVE_APY_MAX_AGE_MS - Date.now()));
  }
  function refresh(force = false): Promise<void> {
    expire();
    window.clearTimeout(refreshTimer);
    if (document.visibilityState !== 'visible' || !navigator.onLine) {
      pending?.controller.abort();
      pending = undefined;
      return Promise.resolve();
    }
    if (pending) return pending.result;
    if (quote && !shouldRefreshFxSaveApy(quote, force)) {
      refreshTimer = window.setTimeout(refresh, quote.observedAt + FX_SAVE_APY_REUSE_MS - Date.now());
      return Promise.resolve();
    }
    const controller = new AbortController();
    if (!quote) { status = 'loading'; notify(); }
    const result = fetchFxSaveApy(controller.signal).then(value => {
      if (controller.signal.aborted) return;
      quote = value;
      status = 'ready';
      saveFxSaveMarket(value);
      scheduleExpiry();
      notify();
    }).catch(() => {
      if (controller.signal.aborted) return;
      expire();
      status = quote ? 'ready' : 'unavailable';
      notify();
    }).finally(() => {
      if (pending?.controller !== controller) return;
      pending = undefined;
      const age = quote ? Date.now() - quote.observedAt : FX_SAVE_APY_REUSE_MS;
      const delay = age >= 0 && age < FX_SAVE_APY_REUSE_MS ? FX_SAVE_APY_REUSE_MS - age : FX_SAVE_APY_REUSE_MS;
      refreshTimer = window.setTimeout(refresh, delay);
    });
    pending = { controller, result };
    return result;
  }
  const recover = () => { void refresh(); };
  document.addEventListener('visibilitychange', recover);
  window.addEventListener('online', recover);
  window.addEventListener('offline', recover);
  scheduleExpiry();
  void refresh();
  return {
    current: (listener: Listener) => listener(quote, status),
    refresh,
    stop() {
      pending?.controller.abort();
      pending = undefined;
      window.clearTimeout(expiryTimer);
      window.clearTimeout(refreshTimer);
      document.removeEventListener('visibilitychange', recover);
      window.removeEventListener('online', recover);
      window.removeEventListener('offline', recover);
    },
  };
}

export function subscribeFxSaveMarket(listener: Listener) {
  window.clearTimeout(stopTimer);
  session ??= start();
  listeners.add(listener);
  session.current(listener);
  return () => {
    listeners.delete(listener);
    // React cleans up the outgoing view before running the incoming view's effect.
    if (!listeners.size) stopTimer = window.setTimeout(() => {
      session?.stop();
      session = undefined;
    }, 0);
  };
}

export const refreshFxSaveMarket = () => session?.refresh(true) ?? Promise.resolve();

export function subscribeStartupMarket(show: (quote: FxSaveApyResponse | null) => void) {
  if (isLocalForkMode()) return () => {};
  return subscribeFxSaveMarket(show);
}
