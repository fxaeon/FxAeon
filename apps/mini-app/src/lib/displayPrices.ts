import { USD_PRICE_MAX_AGE_MS, type UsdPriceMap, type UsdPriceSnapshot } from './prices';
import type { FxTokenKey } from './fx/tokens';

/** Display-only quote validation shared by portfolio and position summaries.
 * A provider failure never renews a timestamp or supplies a stablecoin peg. */
export function freshDisplayPrice(snapshot: UsdPriceSnapshot, key: FxTokenKey, now = Date.now()): number | undefined {
  const value = snapshot.prices[key];
  const timestamp = snapshot.updatedAts?.[key] ?? snapshot.updatedAt;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return undefined;
  return timestamp <= now + 30_000 && now - timestamp <= USD_PRICE_MAX_AGE_MS ? value : undefined;
}

export function freshDisplayPrices(snapshot: UsdPriceSnapshot, now = Date.now()): UsdPriceMap {
  const prices: UsdPriceMap = {};
  for (const key of Object.keys(snapshot.prices) as FxTokenKey[]) {
    const value = freshDisplayPrice(snapshot, key, now);
    if (value !== undefined) prices[key] = value;
  }
  return prices;
}
