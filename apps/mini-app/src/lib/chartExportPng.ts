import type { ChartExportData, ChartSeries } from './chartExport';
import { drawExportBrand, loadExportFont } from './exportBrand';

/** Pad the observations symmetrically. Rounding the guide values separately
 * keeps an outlying tick from squeezing the trace into one half of the plot. */
function valueScale(series: ChartSeries) {
  if (!series.points.length) throw new Error('No observations to export');
  let low = Infinity;
  let high = -Infinity;
  for (const point of series.points) {
    low = Math.min(low, 'low' in point ? point.low : Number(point.value));
    high = Math.max(high, 'high' in point ? point.high : Number(point.value));
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) throw new Error('Invalid chart range');

  const span = Math.max(high - low || Math.abs(high) * .04 || .01, Math.abs(high) * 1e-12);
  const padding = (span - (high - low)) / 2 + span * .08;
  const min = low - padding;
  const max = high + padding;
  const target = (max - min) / 5;
  const exponent = Math.floor(Math.log10(target));
  const magnitude = 10 ** exponent;
  const multiple = [1, 2, 2.5, 5, 10].reduce((best, candidate) =>
    Math.abs(candidate * magnitude - target) < Math.abs(best * magnitude - target) ? candidate : best);
  const step = multiple * magnitude;
  if (!(step > 0) || !Number.isFinite(step)) throw new Error('Invalid chart scale');
  const extraDigit = multiple === 2.5 ? 1 : 0;
  const digits = Math.max(0, extraDigit - Math.floor(Math.log10(step)));
  const scientific = digits > 15 || exponent > 10;
  const axis = new Intl.NumberFormat('en-US', scientific
    ? { notation: 'scientific', maximumSignificantDigits: 15 }
    : { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const ticks = [];
  const first = Math.ceil(min / step);
  const last = Math.floor(max / step);
  for (let index = first; index <= last; index++) {
    const value = index === 0 ? 0 : index * step;
    ticks.push({ value, label: scientific && value === 0 ? '0' : axis.format(value) });
  }
  return { min, max, ticks };
}

/** Intervals are measured from the actual start of the supplied window.
 * A partially populated period can be shorter than the selected range. */
function elapsedTicks(duration: number) {
  const units = [[86_400_000, 'd'], [3_600_000, 'h'], [60_000, 'm']] as const;
  const [unit, suffix] = units.find(([size]) => duration >= 4 * size) ?? [1000, 's'] as const;
  const length = duration / unit;
  const interval = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 24, 30, 45, 60, 90, 120, 180, 365]
    .find(step => length <= step * 6) ?? Math.ceil(length / 6);
  const ticks = [];
  for (let offset = 0; offset <= length; offset += interval) {
    ticks.push({ elapsed: offset * unit, label: `${offset ? '+' : ''}${offset}${suffix}` });
  }
  return ticks;
}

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
  const scale = valueScale(series);
  const duration = end - start;
  if (!Number.isFinite(duration) || duration < 0) throw new Error('Invalid chart window');
  const family = css.getPropertyValue('--font-sans').trim() || css.fontFamily || 'Manrope, sans-serif';
  const left = 64;
  const edge = canvas.width - left;
  const top = 124;
  const bottom = 626;
  const axisFont = `500 25px ${family}`;
  ctx.font = axisFont;
  const labelWidth = Math.max(...scale.ticks.map(tick => ctx.measureText(tick.label).width));
  const right = edge - Math.ceil(labelWidth) - 30;
  const y = (value: number) => bottom - (value - scale.min) / (scale.max - scale.min) * (bottom - top);

  // Leave half a candle at either edge so the first and last bodies fit.
  const candleWidth = series.kind === 'candles'
    ? Math.max(1, Math.min(24, (right - left) * series.intervalMs / Math.max(1, duration) * .68))
    : 0;
  const x = (time: number) => {
    const fraction = duration > 0 ? Math.min(1, Math.max(0, (time - start) / duration)) : .5;
    return left + candleWidth / 2 + fraction * (right - left - candleWidth);
  };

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
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.fillStyle = ink;
  ctx.font = `600 32px ${family}`;
  ctx.fillText(data.range, edge, 66);
  const divider = edge - ctx.measureText(data.range).width - 26;
  stroke(divider, 49, divider, 83, rule, 2);
  ctx.fillStyle = muted;
  ctx.font = `500 28px ${family}`;
  ctx.fillText(data.unit, divider - 26, 66);
  const titleSpace = divider - 26 - ctx.measureText(data.unit).width - 56 - left;
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `600 46px ${family}`;
  const titleWidth = ctx.measureText(data.title).width;
  if (titleWidth > titleSpace) ctx.font = `600 ${Math.floor(46 * titleSpace / titleWidth)}px ${family}`;
  ctx.fillText(data.title, left, 66);

  ctx.font = axisFont;
  ctx.fillStyle = muted;
  ctx.textAlign = 'right';
  for (const tick of scale.ticks) {
    const py = Math.floor(y(tick.value)) + .5;
    stroke(left, py, right, py, rule, 1);
    ctx.fillText(tick.label, edge, py);
  }
  if (duration > 0) {
    for (const tick of elapsedTicks(duration)) {
      ctx.textAlign = tick.elapsed === 0 ? 'left' : tick.elapsed === duration ? 'right' : 'center';
      ctx.fillText(tick.label, x(start + tick.elapsed), bottom + 42);
    }
  }

  if (series.kind === 'candles') {
    for (const bar of series.points) {
      const px = x(bar.timestamp);
      const shade = bar.close >= bar.open ? up : down;
      const open = y(bar.open);
      const close = y(bar.close);
      const height = Math.max(2, Math.abs(open - close));
      stroke(px, y(bar.high), px, y(bar.low), shade, Math.min(candleWidth, 2));
      ctx.fillStyle = shade;
      ctx.fillRect(px - candleWidth / 2, (open + close - height) / 2, candleWidth, height);
    }
  } else {
    ctx.strokeStyle = accent;
    ctx.fillStyle = accent;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const wash = ctx.createLinearGradient(0, top, 0, bottom);
    wash.addColorStop(0, accent);
    wash.addColorStop(1, surface);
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
      ctx.fillStyle = wash;
      ctx.fill();
      ctx.restore();
      if (i === first) { ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill(); }
      first = i + 1;
    }
  }
  stroke(left, 710.5, edge, 710.5, rule, 1);
  drawExportBrand(ctx, left - 6, 734, 52, ink);
  ctx.font = `500 24px ${family}`;
  ctx.fillStyle = muted;
  ctx.textAlign = 'right';
  ctx.fillText('fxaeon.com', edge, 760);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png'));
}
