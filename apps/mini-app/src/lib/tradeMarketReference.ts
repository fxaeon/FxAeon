import { USD_PRICE_MAX_AGE_MS, type UsdPriceSnapshot } from './prices';

/** Display-only HTTP fallback while the live market stream reconnects. */
export function tradeMarketReference(snapshot: UsdPriceSnapshot, market: 'ETH' | 'BTC', now = Date.now()): number | null {
  const token = market === 'BTC' ? 'WBTC' : 'ETH';
  const observed = snapshot.updatedAts?.[token] ?? snapshot.updatedAt;
  const price = snapshot.prices[token];
  if (snapshot.status === 'stale' || snapshot.status === 'unavailable' || !observed || observed > now || now - observed >= USD_PRICE_MAX_AGE_MS || typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  return price;
}
