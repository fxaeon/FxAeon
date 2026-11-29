'use client';

import { LeverageField } from '@/components/ProtocolForm';
import { useUsdPrices } from '@/components/PriceProvider';
import { amountUsdValue } from '@/components/review/transactionAmountPresentation';
import { leverageTrackPosition, type LeverageSide } from '@/lib/leverageShare';
import { formatUsd } from '@/lib/prices';
import { haptic } from '@/lib/telegram';
import styles from './TradeLeverageControl.module.css';

function leveragePresets(min: number, max: number) {
  if (min === max) return [min];
  const values = [min];
  // Keep the endpoints legible when a pool changes its range. Both those
  // endpoints and the integer stops use the slider's linear leverage scale.
  const stride = Math.max(1, Math.ceil((max - min) / 6));
  const clearance = Math.max(0.8, (max - min) / 8);
  for (let stop = Math.ceil((min + clearance) / stride) * stride; stop <= max - clearance; stop += stride) {
    values.push(stop);
  }
  return [...values, max];
}

export function TradeLeverageControl({ value, onChange, min, max, error, side, amount, token }: {
  value: number; onChange: (value: number) => void; min: number; max: number;
  error?: string | null; side: LeverageSide; amount: string | null; token: string;
}) {
  const prices = useUsdPrices();
  const inputUsd = amount ? amountUsdValue(amount, token, prices) : null;
  const exposure = inputUsd !== null && value >= min && value <= max ? inputUsd * value : NaN;
  const showExposure = Number.isFinite(exposure) && exposure > 0;
  return <div className={styles.control} data-exposure={showExposure || undefined}>
    <LeverageField label="Target leverage" value={value} onChange={onChange} min={min} max={max} error={error} compact split={{ side }} />
    {showExposure && <span className={styles.estimate} title="Target exposure before fees, based on the current input asset price">≈ {formatUsd(exposure)} exposure</span>}
    <div className={styles.presets} role="group" aria-label="Leverage presets">
      {leveragePresets(min, max).map(stop => <button key={stop} type="button"
        style={{ left: `${leverageTrackPosition(stop, min, max) * 100}%` }}
        aria-pressed={value === stop} onClick={() => { haptic('selection'); onChange(stop); }}>{stop}×</button>)}
    </div>
  </div>;
}
