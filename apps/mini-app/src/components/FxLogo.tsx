'use client';

import { fxAeonMark } from '@/lib/fxAeonMark';

/**
 * FxAeon logo mark — two opposing ribbons join into an abstract x / bridge.
 * The blue ribbon silhouette is distinct from the f(x) protocol mark
 * and remains recognizable at favicon size.
 */

export function FxLogo({ size = 56, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      role="img"
      aria-label="FxAeon"
    >
      <path
        d={fxAeonMark.upper}
        fill={fxAeonMark.blue}
      />
      <path
        d={fxAeonMark.lower}
        fill={fxAeonMark.blue}
        stroke="var(--bg)"
        strokeWidth="2.5"
      />
      <path d={fxAeonMark.seam} stroke="#fff" strokeOpacity="0.92" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export default FxLogo;
