/** FxAeon's minimum editable short exposure. Measured positions can be below it. */
export const MIN_SHORT_TARGET = 1;

/** Trade saves numeric targets, while position management saves decimal strings. */
export function restoredLeverageTarget(side: 'long' | 'short', saved: unknown): number | null {
  const target = typeof saved === 'string' && /^(?:\d+\.?\d*|\.\d+)$/.test(saved) ? Number(saved) : saved;
  if (typeof target !== 'number' || !Number.isFinite(target) || target <= 0) return null;
  return side === 'short' ? Math.max(MIN_SHORT_TARGET, target) : target;
}
