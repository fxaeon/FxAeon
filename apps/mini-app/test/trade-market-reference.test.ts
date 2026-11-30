import test from 'node:test';
import assert from 'node:assert/strict';
import { tradeMarketReference } from '../src/lib/tradeMarketReference';
import { USD_PRICE_MAX_AGE_MS, type UsdPriceSnapshot } from '../src/lib/prices';

test('Trade quote fallback selects the market and rejects stale or invalid observations', () => {
  const now = 10_000_000;
  const snapshot: UsdPriceSnapshot = { status: 'partial', prices: { ETH: 2400, WBTC: 90_000 }, updatedAt: now - USD_PRICE_MAX_AGE_MS, updatedAts: { ETH: now - 1000, WBTC: now - 2000 } };
  assert.equal(tradeMarketReference(snapshot, 'ETH', now), 2400);
  assert.equal(tradeMarketReference(snapshot, 'BTC', now), 90_000);
  assert.equal(tradeMarketReference({ ...snapshot, updatedAts: undefined }, 'ETH', now), null);
  assert.equal(tradeMarketReference({ ...snapshot, updatedAts: { ETH: now + 1 } }, 'ETH', now), null);
  for (const status of ['stale', 'unavailable'] as const) assert.equal(tradeMarketReference({ ...snapshot, status }, 'ETH', now), null);
  for (const price of [undefined, NaN, Infinity, 0, -1]) assert.equal(tradeMarketReference({ ...snapshot, prices: { ETH: price } }, 'ETH', now), null);
});
