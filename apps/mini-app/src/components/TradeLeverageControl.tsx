'use client';

import { useId } from 'react';
import { useChartWidth } from './useChartWidth';
import { LeverageSplitRange } from './LeverageSplit';
import { leverageTrackPosition, type LeverageSide } from '@/lib/leverageShare';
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

export function TradeLeverageControl({ value, onChange, min, max, error, side }: {
  value: number; onChange: (value: number) => void; min: number; max: number;
  error?: string | null; side: LeverageSide;
}) {
  const { ref: railRef, element: rail, width } = useChartWidth();
  const id = useId();
  const stops = leveragePresets(min, max, rail ? width : 0);
  const valid = Number.isFinite(value) && value >= min && value <= max;
  const position = leverageTrackPosition(value, min, max) * 100;
  return <div className={styles.control} data-side={side}>
    <div className={styles.selection} aria-hidden="true">
      {valid && !stops.includes(value) && <span style={{ left: `${position}%`, transform: `translateX(-${position}%)` }}>{value}×</span>}
    </div>
    <LeverageSplitRange id={id} label="Target leverage slider" side={side} value={valid ? value : min} min={min} max={max} onChange={onChange} />
    <div ref={railRef} className={styles.presets} role="group" aria-label="Leverage presets">
      {stops.map(stop => <button key={stop} type="button"
        style={{ left: `${leverageTrackPosition(stop, min, max) * 100}%` }}
        aria-pressed={value === stop} onClick={() => { haptic('selection'); onChange(stop); }}><span>{stop}×</span></button>)}
    </div>
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
  </div>;
}
