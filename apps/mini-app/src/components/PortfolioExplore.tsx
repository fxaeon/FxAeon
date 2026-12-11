'use client';

import { useEffect, useState } from 'react';
import { fetchFxSaveApy } from '@/lib/fxSaveApy';
import { FX_SAVE_APY_MAX_AGE_MS } from '@/lib/fxSaveApyCache';
import { saveFxSaveMarket } from '@/lib/fxSavePublicCache';
import { MarketMiniCard } from './MarketChart';
import { MissingValue } from './MissingValue';
import { PortfolioExploreView } from './PortfolioExploreView';

/** Public discovery stays available while wallet restoration completes. */
export default function PortfolioExplore() {
  const [apy, setApy] = useState<string>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active: AbortController | undefined;
    let timer = 0;
    function refresh() {
      active?.abort();
      window.clearTimeout(timer);
      setApy(undefined);
      if (document.hidden) return;
      setLoading(true);
      const controller = new AbortController();
      active = controller;
      void fetchFxSaveApy(controller.signal).then(value => {
        if (!controller.signal.aborted) {
          saveFxSaveMarket(value);
          setApy(`${value.apy.toFixed(2)}% APY`);
        }
      }).catch(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
      timer = window.setTimeout(refresh, FX_SAVE_APY_MAX_AGE_MS);
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active?.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return <PortfolioExploreView apy={apy ?? <MissingValue width="md" loading={loading} announce={false}
    label={loading ? 'Loading vault APY' : 'Vault APY unavailable'} />}
    markets={<><MarketMiniCard market="ETH" /><MarketMiniCard market="BTC" /></>}
  />;
}
