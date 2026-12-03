import type { ChartExportData } from './chartExport';
import { drawExportBrand, loadExportFont } from './exportBrand';

const stamp = (value: number, options: Intl.DateTimeFormatOptions) =>
  new Date(value).toLocaleString('en-GB', { ...options, timeZone: 'UTC' });

/** An opaque, self-contained print of the selected series. No DOM capture or remote assets. */
export async function chartPng(data: ChartExportData, element: HTMLElement): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1440;
  canvas.height = 810;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('PNG rendering unavailable');
  const ctx = context;
  await loadExportFont();
  const css = getComputedStyle(element);
  const color = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const surface = color('--bg', '#080808');
  const ink = color('--text', '#f4f4f4');
  const muted = color('--mut', '#b3b3b3');
  const rule = color('--line', '#343434');
  const accent = color('--chart-export-accent', color('--mint', '#2563eb'));
  const up = color('--success', '#53d5a0');
  const down = color('--danger', '#ff5c70');
  const { series, start, end } = data;
  const left = 66, right = 1216, top = 298, bottom = 654;
  const x = (time: number) => left + (end === start ? .5 : Math.max(0, time - start) / (end - start)) * (right - left);
  if (!series.points.length) throw new Error('No observations to export');
  let low = Infinity, high = -Infinity;
  for (const p of series.points) {
    low = Math.min(low, 'low' in p ? p.low : Number(p.value));
    high = Math.max(high, 'high' in p ? p.high : Number(p.value));
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) throw new Error('Invalid chart range');
  const span = Math.max(high - low || Math.abs(high) * .04 || .01, Math.abs(high) * 1e-12);
  const magnitude = 10 ** Math.floor(Math.log10(span / 4));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * magnitude >= span / 4) ?? 10) * magnitude;
  const firstTick = Math.floor((low - span * .03) / step);
  const lastTick = Math.ceil((high + span * .03) / step);
  const min = firstTick * step, max = lastTick * step;
  const y = (value: number) => bottom - (value - min) / (max - min) * (bottom - top);
  const axis = new Intl.NumberFormat('en-US', { maximumFractionDigits: Math.min(12, Math.max(0, -Math.floor(Math.log10(step)) + 1)) });
  function label(text: string, px: number, py: number, size: number, fill: string, weight = 400, align: CanvasTextAlign = 'left') {
    ctx.font = `${weight} ${size}px ${css.fontFamily || 'system-ui'}`;
    ctx.fillStyle = fill;
    ctx.textAlign = align;
    ctx.fillText(text, px, py);
  }
  function stroke(x1: number, y1: number, x2: number, y2: number, shade: string, width: number) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = shade;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  ctx.fillStyle = surface;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawExportBrand(ctx, left - 5, 32, 54, ink);
  label(data.range, 1374, 70, 28, ink, 600, 'right');
  stroke(left, 107, 1374, 107, rule, 1);
  label(data.title, left, 163, 36, ink, 550);
  const last = series.points[series.points.length - 1];
  const latest = 'close' in last ? last.close : Number(last.value);
  const priceDigits = data.unit === 'USD / fxSAVE' ? 4 : 2;
  const figure = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: priceDigits, maximumFractionDigits: data.unit === '% / 8h' ? 6 : priceDigits,
    ...(latest !== 0 && Math.abs(latest) < 10 ** -priceDigits ? { minimumSignificantDigits: 2, maximumSignificantDigits: 4 } : {}),
  }).format(latest);
  const display = data.unit.startsWith('USD') ? '$' + figure : figure + '%';
  label(display, left - 3, 244, 76, ink, 600);
  if (series.kind === 'step') {
    const valueWidth = ctx.measureText(display).width;
    label(data.unit === '% APR' ? 'latest APR' : 'latest 8h rate', left + valueWidth + 13, 240, 26, muted, 500);
  }
  label(data.unit, right + 24, top - 17, 18, muted, 550);
  for (let i = firstTick; i <= lastTick; i++) {
    const value = i * step;
    const py = y(value);
    stroke(left, py, right, py, rule, 1);
    label(axis.format(value), right + 24, py + 7, 22, muted);
  }
  const intraday = end - start <= 86400000;
  const ticks = end === start ? 1 : 5;
  for (let i = 0; i < ticks; i++) {
    const time = start + (end - start) * i / Math.max(1, ticks - 1);
    label(stamp(time, intraday ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: end - start > 31536000000 ? '2-digit' : undefined }),
      x(time), bottom + 38, 22, muted, 450, i === 0 ? 'left' : i === ticks - 1 ? 'right' : 'center');
  }

  if (series.kind === 'candles') {
    const width = Math.max(1, Math.min(23, (right - left) * series.intervalMs / Math.max(1, end - start) * .68));
    for (const bar of series.points) {
      const px = x(bar.timestamp);
      const shade = bar.close >= bar.open ? up : down;
      stroke(px, y(bar.high), px, y(bar.low), shade, 1.6);
      ctx.fillStyle = shade;
      ctx.fillRect(px - width / 2, Math.min(y(bar.open), y(bar.close)), width, Math.max(1.8, Math.abs(y(bar.open) - y(bar.close))));
    }
  } else {
    ctx.strokeStyle = accent;
    ctx.fillStyle = accent;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    const points = series.points;
    let first = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i], px = x(p.timestamp), py = y(Number(p.value));
      if (i === first) { ctx.beginPath(); ctx.moveTo(px, py); }
      else {
        if (series.kind === 'step') ctx.lineTo(px, y(Number(points[i - 1].value)));
        ctx.lineTo(px, py);
      }
      const next = points[i + 1];
      if (next && (series.kind === 'step' || next.timestamp - p.timestamp <= series.maxGapMs)) continue;
      if (series.kind === 'step') ctx.lineTo(right, py);
      ctx.stroke();
      const lastX = series.kind === 'step' ? right : px;
      ctx.lineTo(lastX, bottom);
      ctx.lineTo(x(points[first].timestamp), bottom);
      ctx.closePath();
      ctx.save();
      ctx.globalAlpha = .14;
      const wash = ctx.createLinearGradient(0, top, 0, bottom);
      wash.addColorStop(0, accent);
      wash.addColorStop(1, surface);
      ctx.fillStyle = wash;
      ctx.fill();
      ctx.restore();
      if (i === first) { ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill(); }
      first = i + 1;
    }
  }
  stroke(left, 737, 1374, 737, rule, 1);
  if (data.source) label(data.source, left, 780, 24, muted);
  label('fxaeon.com', 1374, 780, 23, muted, 550, 'right');
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png'));
}
