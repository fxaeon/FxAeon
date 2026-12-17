'use client';

import { useEffect, useState } from 'react';
import { subscribeFxSaveMarket } from '@/lib/fxSaveMarketSubscription';
import { MarketMiniCard } from './MarketChart';
import { MissingValue } from './MissingValue';
import { PortfolioExploreView } from './PortfolioExploreView';

/** Public discovery stays available while wallet restoration completes. */
export default function PortfolioExplore() {
  const [{ apy, loading }, setMarket] = useState<{ apy?: string; loading: boolean }>({ loading: true });
  useEffect(() => subscribeFxSaveMarket((quote, status) => {
    setMarket({ apy: quote ? `${quote.apy.toFixed(2)}%` : undefined, loading: status === 'loading' });
  }), []);

  return <PortfolioExploreView apy={apy ? <>{apy} <small>APY</small></> : <MissingValue width="md" loading={loading} announce={false}
    label={loading ? 'Loading vault APY' : 'Vault APY unavailable'} />}
    markets={<><MarketMiniCard market="ETH" /><MarketMiniCard market="BTC" /></>}
  />;
}
