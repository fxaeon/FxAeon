/** A guide and focus ring fixed to the recorded value, even across funding steps. */
export function ChartIndicator({ x, y, active, immediate }: {
  x: number; y: number; active: boolean; immediate: boolean;
}) {
  return <g data-chart-indicator data-immediate={immediate || undefined}
    aria-hidden="true" style={{ transform: `translateX(${x}px)` }}>
    <line x1="0" x2="0" y1="14" y2="126" opacity={active ? .8 : 0} />
    {active && <ellipse cx="0" cy={y} rx="8" ry="8" fill="currentColor" fillOpacity=".25" />}
    <circle cx="0" cy="0" r={active ? 5 : 4} style={{ transform: `translateY(${y}px)` }} />
  </g>;
}
