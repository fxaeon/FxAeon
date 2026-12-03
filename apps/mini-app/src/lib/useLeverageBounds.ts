import { useCallback, useEffect, useMemo, useState } from 'react';
import { leverageBoundsFor, MAX_FX_SLIPPAGE_PERCENT, readLeverageBounds, type LeverageBounds } from '@/lib/fx';
import { DEFAULT_SLIPPAGE_PERCENT } from './settings';

/** Apply the selected pool's fallback on the first render, including a restored draft. */
export function useLeverageBounds(market: 'BTC' | 'ETH' | undefined, side: 'long' | 'short' | undefined, slippage: number) {
  const validSlippage = Number.isFinite(slippage) && slippage > 0 && slippage <= MAX_FX_SLIPPAGE_PERCENT;
  const fallback = useMemo(() => leverageBoundsFor(market ?? 'ETH', side ?? 'long', validSlippage ? slippage : DEFAULT_SLIPPAGE_PERCENT),
    [market, side, slippage, validSlippage]);
  const [read, setRead] = useState<{ fallback: LeverageBounds; bounds: LeverageBounds } | null>(null);
  const accept = useCallback((bounds: LeverageBounds) => setRead(current =>
    current?.fallback === fallback && current.bounds.min === bounds.min && current.bounds.max === bounds.max && current.bounds.source === bounds.source
      ? current : { fallback, bounds }), [fallback]);
  useEffect(() => {
    if (!market || !side || !validSlippage) return;
    let active = true;
    void readLeverageBounds(market, side, undefined, slippage).then(bounds => {
      if (active) accept(bounds);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [market, side, validSlippage, slippage, accept]);
  return [read?.fallback === fallback ? read.bounds : fallback, accept] as const;
}
