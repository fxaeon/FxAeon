'use client';

import { useQuery } from '@tanstack/react-query';
import { COINBASE_MARKET_API_ROOT } from '@/lib/liveMarket';
import type { MarketSymbol } from '@/lib/marketData';

// A compact ticker still has a 24-hour observation when its chart is closed.
// This public read is display-only and never enters the price or route providers.
export function useTradeDayQuote(market: MarketSymbol, enabled: boolean) {
  const query = useQuery({
    queryKey: ['trade-day-quote', market],
    enabled,
    staleTime: 30_000,
    refetchInterval: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch(`${COINBASE_MARKET_API_ROOT}/products/${market}-USD/stats`, {
        cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      });
      if (!response.ok) throw new Error('Market ticker unavailable');
      const data = await response.json();
      const numbers = [data.open, data.last, data.high, data.low].map(value =>
        typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN);
      const [open, price, high24h, low24h] = numbers;
      const percentChange24h = (price / open - 1) * 100;
      if (!numbers.every(value => Number.isFinite(value) && value > 0) || !Number.isFinite(percentChange24h)
        || high24h < Math.max(open, price) || low24h > Math.min(open, price)) throw new Error('Invalid market ticker');
      return { price, percentChange24h, high24h, low24h };
    },
  });
  return {
    quote: enabled && query.isSuccess && Date.now() - query.dataUpdatedAt < 60_000 ? query.data : undefined,
    loading: enabled && query.isLoading,
  };
}
