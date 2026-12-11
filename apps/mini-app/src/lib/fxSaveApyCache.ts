import { validFxSaveApy, validFxSaveTvl, type FxSaveApyResponse } from './fxSaveApy';

export const FX_SAVE_APY_REUSE_MS = 60_000;
export const FX_SAVE_APY_MAX_AGE_MS = 5 * 60_000;

export function fxSaveObservationIsCurrent(observedAt: unknown, now: number, maxAgeMs: number): observedAt is number {
  return typeof observedAt === 'number' && Number.isSafeInteger(observedAt) && observedAt > 0
    && observedAt <= now && now - observedAt < maxAgeMs;
}

/** Display snapshots keep their original observation time through reuse/failure. */
export function fxSaveApyObservationIsCurrent(snapshot: FxSaveApyResponse | null, now = Date.now()): boolean {
  return Boolean(snapshot && validFxSaveApy(snapshot.apy) && (snapshot.tvlUsd === undefined || validFxSaveTvl(snapshot.tvlUsd))
    && fxSaveObservationIsCurrent(snapshot.observedAt, now, FX_SAVE_APY_MAX_AGE_MS));
}
export function shouldRefreshFxSaveApy(snapshot: FxSaveApyResponse | null, force = false, now = Date.now()): boolean {
  return force || !fxSaveApyObservationIsCurrent(snapshot, now) || now - snapshot!.observedAt >= FX_SAVE_APY_REUSE_MS;
}
