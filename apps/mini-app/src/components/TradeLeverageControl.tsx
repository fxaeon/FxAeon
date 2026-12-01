'use client';

import { useChartWidth } from './useChartWidth';
import { LeverageField } from '@/components/ProtocolForm';
import { useUsdPrices } from '@/components/PriceProvider';
import { amountUsdValue } from '@/components/review/transactionAmountPresentation';
import { leverageTrackPosition, type LeverageSide } from '@/lib/leverageShare';
import { formatUsd } from '@/lib/prices';
import { haptic } from '@/lib/telegram';
import styles from './TradeLeverageControl.module.css';

function leveragePresets(min: number, max: number, railWidth: number) {
  if (min === max) return [min];
  const visible = [min, max];
  if (railWidth <= 0) return visible;

  // Convert the button width to leverage units on this rail. One extra pixel
  // covers the rounding of clientWidth and fractional CSS positions.
  const minimumGap = (max - min) * 45 / railWidth;
  const stride = Math.max(1, Math.ceil((max - min) / 6));
  const clearance = Math.max(0.8, (max - min) / 8, minimumGap);
  const candidates: number[] = [];
  for (let stop = Math.ceil((min + clearance) / stride) * stride; stop <= max - clearance; stop += stride) {
    candidates.push(stop);
  }

  const preferred = candidates.includes(3) ? 3 : (min + max) / 2;
  candidates.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
  for (const stop of candidates) {
    if (visible.every(other => Math.abs(other - stop) >= minimumGap)) visible.push(stop);
  }
  return visible.sort((a, b) => a - b);
}

export function TradeLeverageControl({ value, onChange, min, max, error, side, amount, token }: {
  value: number; onChange: (value: number) => void; min: number; max: number;
  error?: string | null; side: LeverageSide; amount: string | null; token: string;
}) {
  const { ref: railRef, element: rail, width } = useChartWidth();
  const prices = useUsdPrices();
  const inputUsd = amount ? amountUsdValue(amount, token, prices) : null;
  const exposure = inputUsd !== null && value >= min && value <= max ? inputUsd * value : NaN;
  const showExposure = Number.isFinite(exposure) && exposure > 0;
  return <div className={styles.control} data-exposure={showExposure || undefined}>
    <LeverageField label="Target leverage" value={value} onChange={onChange} min={min} max={max} error={error} compact split={{ side }} />
    {showExposure && <span className={styles.estimate} title="Target exposure before fees, based on the current input asset price">≈ {formatUsd(exposure)} exposure</span>}
    <div ref={railRef} className={styles.presets} role="group" aria-label="Leverage presets">
      {leveragePresets(min, max, rail ? width : 0).map(stop => <button key={stop} type="button"
        style={{ left: `${leverageTrackPosition(stop, min, max) * 100}%` }}
        aria-pressed={value === stop} onClick={() => { haptic('selection'); onChange(stop); }}>{stop}×</button>)}
    </div>
  </div>;
}
