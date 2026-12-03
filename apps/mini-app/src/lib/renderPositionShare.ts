import { POSITION_SHARE_SIZE, type PositionShareCard } from './positionShare';
import { drawExportBrand } from './exportBrand';
import { drawExportMeme } from './exportMeme';

const ink = '#f4f4f4';
const muted = '#a8b4c8';

/** Engraved, twisted rings. Their orientation denotes position type, never a price series. */
function drawRibbon(ctx: CanvasRenderingContext2D, kind: PositionShareCard['kind']) {
  ctx.save();
  ctx.translate(805, 399);
  ctx.rotate(kind === 'Short' ? .48 : kind === 'Borrow' ? -.13 : -.48);
  for (let layer = 0; layer <= 48; layer++) {
    const depth = layer / 48;
    const path = new Path2D();
    for (const radius of [182, 92]) {
      for (let i = 0; i <= 120; i++) {
        const t = i * Math.PI / 60;
        const r = radius * (1 + .115 * Math.cos(3 * t + depth * 1.55));
        const x = Math.cos(t) * r * 1.09 + 44 * depth;
        const y = Math.sin(t) * r * .71 - 130 * depth + 64;
        if (!i) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      path.closePath();
    }
    const alloy = ctx.createLinearGradient(-170, -100, 200, 70);
    alloy.addColorStop(0, '#17264b');
    alloy.addColorStop(.24, '#2973ff');
    alloy.addColorStop(.43, layer === 48 ? '#b9dcff' : '#689dfd');
    alloy.addColorStop(.56, '#305db7');
    alloy.addColorStop(.76, '#102b69');
    alloy.addColorStop(1, '#5392ff');
    ctx.fillStyle = alloy;
    ctx.fill(path, 'evenodd');
    ctx.strokeStyle = layer === 48 ? '#a2c5ff' : 'rgba(5, 16, 39, .65)';
    ctx.lineWidth = layer === 48 ? 1.8 : 1.15;
    ctx.stroke(path);
  }
  ctx.restore();
}

/** Paint the preview itself. Download encodes these pixels, including its chosen privacy setting. */
export function drawPositionShare(canvas: HTMLCanvasElement, card: PositionShareCard, meme?: HTMLImageElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const size = POSITION_SHARE_SIZE;
  ctx.fillStyle = '#080b11';
  ctx.fillRect(0, 0, size, size);
  const glow = ctx.createRadialGradient(850, 280, 18, 850, 280, 665);
  glow.addColorStop(0, '#243d67');
  glow.addColorStop(.57, '#101d30');
  glow.addColorStop(1, '#080b11');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  if (card.meme && meme) drawExportMeme(ctx, meme, 545, 154, 465, 428);
  else drawRibbon(ctx, card.kind);

  function line(y: number) {
    ctx!.fillStyle = '#324055';
    ctx!.fillRect(64, y, 952, 1.5);
  }
  function text(value: string, x: number, y: number, pixels: number, weight: number, color: string, width: number) {
    const font = (px: number) => `${weight} ${px}px Manrope, sans-serif`;
    ctx!.font = font(pixels);
    const measured = ctx!.measureText(value).width;
    if (measured > width) ctx!.font = font(pixels * width / measured);
    ctx!.fillStyle = color;
    ctx!.fillText(value, x, y);
  }
  drawExportBrand(ctx, 62, 48, 66);
  ctx.textAlign = 'left';
  line(147);
  text(card.market, 58, 360, 164, 680, ink, 500);
  const accent = card.kind === 'Long' ? '#53d5a0' : card.kind === 'Short' ? '#ff7888' : '#7da5ff';
  text(card.kind === 'Borrow' ? 'Borrow position' : card.kind + ' position', 66, 432, 47, 540, accent, 480);

  text(card.primary.label, 66, 568, 36, 500, muted, 610);
  text(card.primary.value, 59, 695, card.primary.value === 'Unavailable' ? 83 : 120, 640, ink, 945);
  line(746);
  card.facts.forEach((fact, i) => {
    const x = i === 0 ? 66 : 506;
    const width = i === 0 ? 400 : 510;
    text(fact.label, x, 807, 30, 500, muted, width);
    text(fact.value, x, 868, 48, 620, ink, width);
  });
  if (card.collateral) {
    text(card.collateral.label, 66, 938, 30, 500, muted, 380);
    ctx.textAlign = 'right';
    text(card.collateral.value, 1016, 938, 34, 600, ink, 565);
    ctx.textAlign = 'left';
  }
  line(972);
  ctx.textAlign = 'right';
  text('fxaeon.com', 1016, 1031, 29, 650, ink, 235);
  ctx.textAlign = 'left';
}
