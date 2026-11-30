'use client';

import { useEffect, useState } from 'react';
import { readDebtRatioRange, withReadDeadline } from '@/lib/fx';
import { fetchFxSaveApy } from '@/lib/fxSaveApy';
import { FX_SAVE_APY_MAX_AGE_MS } from '@/lib/fxSaveApyCache';
import ConnectWalletButton from './ConnectWalletButton';
import { MarketMiniCard } from './MarketChart';
import { PortfolioExploreView } from './PortfolioExploreView';
import styles from './PortfolioExplore.module.css';

/** Public discovery stays available while wallet restoration completes. */
export default function PortfolioExplore() {
  const [apy, setApy] = useState<string>();
  const [maxLtv, setMaxLtv] = useState<string>();
  useEffect(() => {
    let active: AbortController | undefined;
    let timer = 0;
    function refresh() {
      active?.abort();
      window.clearTimeout(timer);
      setApy(undefined);
      setMaxLtv(undefined);
      if (document.hidden) return;
      const controller = new AbortController();
      active = controller;
      void fetchFxSaveApy(controller.signal).then(value => {
        if (!controller.signal.aborted) setApy(`${value.apy.toFixed(2)}% APY`);
      }).catch(() => {});
      void (async () => {
        const range = await withReadDeadline(readDebtRatioRange('ETH', 'long'));
        if (!controller.signal.aborted && range.source === 'live' && range.min >= 0n && range.max > range.min && range.max < 10n ** 18n) {
          setMaxLtv(`${(Number(range.max / 10n ** 15n) / 10).toFixed(1)}% max LTV`);
        }
      })().catch(() => {});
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
  return <PortfolioExploreView apy={apy} maxLtv={maxLtv}
    connect={<ConnectWalletButton className={`button button-primary ${styles.connect}`}>Connect wallet</ConnectWalletButton>}
    markets={<><MarketMiniCard market="ETH" /><MarketMiniCard market="BTC" /></>}
  />;
}
