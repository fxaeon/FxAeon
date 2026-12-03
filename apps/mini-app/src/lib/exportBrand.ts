import { fxAeonMark } from './fxAeonMark';

/** Canvas uses its sans-serif fallback if the brand font is unavailable. */
export function loadExportFont() {
  return document.fonts?.load('650 44px Manrope', 'FxAeon').catch(() => undefined);
}

/** Typeset the FxAeon wordmark alongside the same two ribbons used in the app header. */
export function drawExportBrand(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, ink = '#f4f4f4') {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(height / 64, height / 64);
  ctx.fillStyle = fxAeonMark.blue;
  ctx.fill(new Path2D(fxAeonMark.upper));
  const lower = new Path2D(fxAeonMark.lower);
  ctx.fill(lower);
  ctx.strokeStyle = '#080808';
  ctx.lineWidth = 2.5;
  ctx.stroke(lower);
  ctx.strokeStyle = 'rgba(255,255,255,.92)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke(new Path2D(fxAeonMark.seam));

  ctx.font = '650 44px Manrope, sans-serif';
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const bounds = ctx.measureText('FxAeon');
  ctx.fillText('FxAeon', 71, 32 + (bounds.actualBoundingBoxAscent - bounds.actualBoundingBoxDescent) / 2);
  ctx.restore();
}
