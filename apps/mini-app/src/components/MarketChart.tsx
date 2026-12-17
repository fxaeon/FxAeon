'use client';

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import Link from 'next/link';
import { BarChart3, ChartCandlestick, ChartLine, ChevronDown, RefreshCw } from 'lucide-react';
import TokenIcon from '@/components/TokenIcon';
import { useLiveMarketQuote, useUsdPrices } from '@/components/PriceProvider';
import { type MarketHistorySnapshot, type MarketRange, type MarketSymbol } from '@/lib/marketData';
import { fetchMarketCandles, fetchMarketHistoryWithCoinbaseFallback, liveQuoteCandle, liveQuotePending, type LiveMarketRange, type MarketCandleSnapshot } from '@/lib/liveMarket';
import { formatUsdPrice } from '@/lib/prices';
import { haptic } from '@/lib/telegram';
import { subscribeToForegroundResume } from '@/lib/foreground';
import { createCoalescedReadCache } from '@/lib/coalescedRead';
import { formatScrubTime, type ChartScrubReading } from '@/lib/chartTime';
import { Segmented } from '@/components/ProtocolForm';
import { ValueOrSkeleton } from '@/components/MissingValue';
import styles from './TradeMarketChart.module.css';
import { useTradeDayQuote } from './useTradeDayQuote';
import { TradeMarketPlot, barMinutes, tradeChartExport } from './TradeMarketPlot';
import { ChartExport } from './ChartExport';
import { tradeMarketReference } from '@/lib/tradeMarketReference';
import miniCard from '@/components/MarketMiniCard.module.css';

type HistoryState = { status: 'loading' | 'ready' | 'unavailable'; snapshot: MarketHistorySnapshot | null };
const MARKET_CACHE_MAX_AGE_MS = 90_000;
const historyCache = createCoalescedReadCache<MarketHistorySnapshot>();
const candleCache = createCoalescedReadCache<MarketCandleSnapshot>();
const RANGE_OPTIONS: LiveMarketRange[] = ['1H', '1D', '7D', '30D'];
type ChartStyle = 'line' | 'candles';
const CHART_STYLES: readonly ChartStyle[] = ['line', 'candles'];
const CHART_STYLE_LABELS: Record<ChartStyle, string> = { line: 'Line chart', candles: 'Candlestick chart' };
const CHART_STYLE_KEY = 'fxaeon.chart-style.v1';
const RADIO_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

/** Device-local display preference only; it never reaches protocol state. */
function useChartStyle(): [ChartStyle, (style: ChartStyle) => void] {
  const [style, setStyle] = useState<ChartStyle>('line');
  useEffect(() => {
    try { if (window.localStorage.getItem(CHART_STYLE_KEY) === 'candles') setStyle('candles'); } catch { /* storage unavailable */ }
  }, []);
  const update = useCallback((next: ChartStyle) => {
    setStyle(next);
    try { window.localStorage.setItem(CHART_STYLE_KEY, next); } catch { /* storage unavailable */ }
  }, []);
  return [style, update];
}

/** Roving radio-group keys: arrows wrap, Home and End jump, focus follows the choice. */
function moveRadio<T>(event: KeyboardEvent<HTMLButtonElement>, options: readonly T[], focused: T, select: (value: T) => void) {
  if (!RADIO_KEYS.includes(event.key)) return;
  event.preventDefault();
  const current = options.indexOf(focused);
  const backwards = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (current + (backwards ? -1 : 1) + options.length) % options.length;
  select(options[next]);
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  haptic('selection');
}

function boundedSignal(signal: AbortSignal, timeoutMs = 15_000): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
}

export function useMarketHistory(market: MarketSymbol, range: MarketRange): HistoryState & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<HistoryState>({ status: 'loading', snapshot: null });
  const stateRef = useRef(state);
  stateRef.current = state;
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    const key = `${market}:${range}`;
    const cached = historyCache.getFresh(key, Date.now(), MARKET_CACHE_MAX_AGE_MS);
    if (cached) setState({ status: 'ready', snapshot: cached });
    else setState({ status: 'loading', snapshot: null });
    if (cached) return () => { active = false; };
    void historyCache.read(key, () => {
      const controller = new AbortController();
      return fetchMarketHistoryWithCoinbaseFallback(market, range, fetch, boundedSignal(controller.signal));
    }).then((snapshot) => {
      if (!active) return;
      setState({ status: 'ready', snapshot });
    }).catch(() => { if (active) setState((current) => current.snapshot ? current : { status: 'unavailable', snapshot: null }); });
    return () => { active = false; };
  }, [attempt, market, range]);
  useEffect(() => subscribeToForegroundResume(() => {
    if (stateRef.current.status === 'loading') return;
    const key = `${market}:${range}`;
    if (stateRef.current.status === 'unavailable' || !historyCache.getFresh(key, Date.now(), MARKET_CACHE_MAX_AGE_MS)) retry();
  }), [market, range, retry]);
  return { ...state, retry };
}

function useLiveCandles(market: MarketSymbol, range: LiveMarketRange, enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'unavailable'; snapshot: MarketCandleSnapshot | null }>({ status: 'loading', snapshot: null });
  const stateRef = useRef(state);
  stateRef.current = state;
  const baseSnapshotRef = useRef<MarketCandleSnapshot | null>(null);
  const live = useLiveMarketQuote(market);
  useEffect(() => {
    let active = true;
    const key = `${market}:${range}`;
    if (!enabled) return () => undefined;
    const cached = candleCache.getFresh(key, Date.now(), MARKET_CACHE_MAX_AGE_MS);
    if (cached) {
      baseSnapshotRef.current = cached;
      setState({ status: 'ready', snapshot: cached });
    } else { baseSnapshotRef.current = null; setState({ status: 'loading', snapshot: null }); }
    if (cached) return () => { active = false; };
    void candleCache.read(key, () => {
      const controller = new AbortController();
      return fetchMarketCandles(market, range, fetch, controller.signal);
    }).then((snapshot) => {
      if (!active) return;
      baseSnapshotRef.current = snapshot;
      setState({ status: 'ready', snapshot });
    }).catch(() => { if (active) setState((current) => current.snapshot ? current : { status: 'unavailable', snapshot: null }); });
    return () => { active = false; };
  }, [attempt, enabled, market, range]);
  useEffect(() => {
    if (!enabled) return undefined;
    return subscribeToForegroundResume(() => {
      if (stateRef.current.status === 'loading') return;
      const key = `${market}:${range}`;
      if (stateRef.current.status === 'unavailable' || !candleCache.getFresh(key, Date.now(), MARKET_CACHE_MAX_AGE_MS)) setAttempt((value) => value + 1);
    });
  }, [enabled, market, range]);
  const baseSnapshot = baseSnapshotRef.current;
  const displayedSnapshot = useMemo(() => {
    if (!baseSnapshot || !live.isFresh || !live.quote) return baseSnapshot;
    const next = liveQuoteCandle(baseSnapshot, live.quote);
    if (!next) return baseSnapshot;
    const candles = baseSnapshot.candles.slice();
    if (candles.at(-1)?.time === next.time) candles[candles.length - 1] = next;
    else candles.push(next);
    return { ...baseSnapshot, candles, points: candles.map(candle => ({ timestamp: candle.time * 1_000, price: candle.close })),
      currentPrice: next.close, high: Math.max(baseSnapshot.high, next.high), low: Math.min(baseSnapshot.low, next.low),
      percentChange: ((next.close - candles[0].open) / candles[0].open) * 100, updatedAt: live.quote.sourceAt };
  }, [baseSnapshot, live.isFresh, live.quote]);
  return { ...state, snapshot: enabled ? displayedSnapshot : null, retry: () => setAttempt((value) => value + 1) };
}

export function TradeMarketChart({ market, onMarketChange, layoutRef }: {
  market: MarketSymbol;
  onMarketChange?: (market: MarketSymbol) => void;
  layoutRef: RefObject<HTMLDivElement | null>;
}) {
  const [range, setRange] = useState<LiveMarketRange>('1D');
  const [chartStyle, setChartStyle] = useChartStyle();
  const [plotReady, setPlotReady] = useState(false);
  // Keep candle reads off until the workspace has resolved its layout.
  const [isCompact, setIsCompact] = useState<boolean | null>(null);
  const [compactExpanded, setCompactExpanded] = useState(false);
  const [desktopExpanded, setDesktopExpanded] = useState(true);
  const chartId = useId();
  const expanded = isCompact !== null && (isCompact ? compactExpanded : desktopExpanded);
  const history = useLiveCandles(market, range, expanded);
  const usdPrices = useUsdPrices();
  const priceStatus = usdPrices.status;
  const live = useLiveMarketQuote(market);
  const fallbackPrice = tradeMarketReference(usdPrices, market);
  const historyStats = history.snapshot?.market === market && history.snapshot.range === range ? history.snapshot : null;
  const statsPeriod = !expanded || range === '1D' ? '24h' : range;
  // Exchanges can return a partial window. Plot those observations, but a
  // short history cannot supply a change, high or low for the whole period.
  const durationHours = { '1H': 1, '1D': 24, '7D': 168, '30D': 720 }[range];
  const candles = historyStats?.candles;
  const fullWindow = candles?.length && candles.at(-1)!.time - candles[0].time >= durationHours * 3600 - barMinutes[range] * 60
    ? historyStats : null;
  const day = useTradeDayQuote(market, isCompact !== null && statsPeriod === '24h' && !live.isFresh && !fullWindow);
  const dailyTicker = statsPeriod === '24h' ? (live.isFresh ? live.quote : day.quote) : undefined;
  const statsPeriodLabel = statsPeriod === '24h' ? '24 hour' : statsPeriod === '1H' ? '1 hour' : statsPeriod === '7D' ? '7 day' : '30 day';
  const quotePrice = live.isFresh ? live.quote?.price : day.quote?.price ?? fallbackPrice;
  const price = quotePrice ?? historyStats?.lastClosedPrice;
  const showingLastClose = quotePrice == null && price != null;
  const change = dailyTicker?.percentChange24h ?? fullWindow?.percentChange;
  // History loads only while the chart is open, so a closed chart never waits on it.
  const changeStatus = day.loading || liveQuotePending(live.status) || (expanded && history.status === 'loading') ? 'loading' : 'unavailable';
  // The price can also come from the first price read; the range only from the feed or open history.
  const priceValueStatus = changeStatus === 'loading' || priceStatus === 'loading' ? 'loading' : 'unavailable';
  const high = dailyTicker?.high24h ?? fullWindow?.high;
  const low = dailyTicker?.low24h ?? fullWindow?.low;
  const positive = change !== undefined && change >= 0;
  // While a finger or pointer scrubs the chart, the header reads the hovered
  // bar instead of the live quote; releasing returns it to live.
  const [scrub, setScrub] = useState<ChartScrubReading | null>(null);
  useEffect(() => setScrub(null), [market, range, expanded]);
  const scrubRising = scrub?.changePercent != null && scrub.changePercent >= 0;
  useEffect(() => {
    const layout = layoutRef.current;
    const workspace = layout?.closest('[data-trade-workspace]');
    if (!layout || !workspace) return;
    // The sidebar can change the grid without resizing the viewport. Use the
    // same container query as the ticket and keep each layout's disclosure.
    const update = () => {
      setIsCompact(getComputedStyle(layout).getPropertyValue('--trade-side-by-side').trim() !== '1');
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(workspace);
    return () => observer.disconnect();
  }, [layoutRef]);
  return <section className={`${styles.marketChart} market-chart-panel`} data-mobile-expanded={expanded} data-scrubbing={scrub ? true : undefined} aria-label={`${market} market chart`}>
    <header className="market-chart-header">
      <div className="flex min-w-0 items-center gap-3">
        <span className="market-chart-token"><TokenIcon symbol={market === 'BTC' ? 'WBTC' : 'ETH'} size={34} /></span>
        <h2 className="truncate">{market} / USD</h2>
      </div>
      <div className={styles.quote}>
        <p className="text-display tabular-nums" data-scrub-price={scrub ? true : undefined}>
          {scrub ? formatUsdPrice(scrub.price) : <ValueOrSkeleton
            value={formatUsdPrice(price)}
            width="lg" status={priceValueStatus} label={priceValueStatus === 'loading' ? 'Market price loading' : 'Market price unavailable'} />}
        </p>
        {scrub ? <p className={`${styles.quoteDetail} mt-1 text-[11px] font-semibold ${scrub.changePercent === null ? 'text-mut' : scrubRising ? 'text-success' : 'text-danger'}`} data-scrub-time>
          {scrub.changePercent !== null && <><span aria-hidden="true">{scrubRising ? '↗ ' : '↘ '}</span>{scrubRising ? '+' : ''}{scrub.changePercent.toFixed(2)}% · </>}
          <time className="text-mut" dateTime={new Date(scrub.unixSeconds * 1_000).toISOString()}>{formatScrubTime(scrub.unixSeconds, range, 'en-GB', 'UTC')} UTC</time>
        </p> : <p className={`${styles.quoteDetail} mt-1 text-[11px] font-semibold ${change === undefined ? 'text-mut' : positive ? 'text-success' : 'text-danger'}`}>
            {showingLastClose && <span className={styles.quoteNote}>Last close</span>}
            <ValueOrSkeleton value={change === undefined ? '—' : <><span aria-hidden="true">{positive ? '↗' : '↘'}</span>{positive ? '+' : ''}{change.toFixed(2)}% {statsPeriod}</>}
              width="md" status={changeStatus} label={`${statsPeriodLabel} change ${changeStatus === 'loading' ? 'loading' : 'unavailable'}`} />
        </p>}
      </div>
    </header>
    <div className="sr-only">
      <dl className="market-chart-stats"><div><dt>{statsPeriod} high</dt><dd><ValueOrSkeleton value={formatUsdPrice(high)} width="lg" status={changeStatus} label={`${statsPeriodLabel} high ${changeStatus === 'loading' ? 'loading' : 'unavailable'}`} /></dd></div><div><dt>{statsPeriod} low</dt><dd><ValueOrSkeleton value={formatUsdPrice(low)} width="lg" status={changeStatus} label={`${statsPeriodLabel} low ${changeStatus === 'loading' ? 'loading' : 'unavailable'}`} /></dd></div></dl>
    </div>
    {onMarketChange && <div className="market-chart-market-switch"><Segmented value={market} onChange={onMarketChange} ariaLabel="Market" options={[{ value: 'ETH', label: 'ETH', sub: 'Ethereum', ariaLabel: 'ETH', icon: <TokenIcon symbol="ETH" size={20} /> }, { value: 'BTC', label: 'BTC', sub: 'Wrapped BTC', ariaLabel: 'BTC', icon: <TokenIcon symbol="WBTC" size={20} /> }]} /></div>}
    <button type="button" className="market-chart-toggle" aria-expanded={expanded} aria-controls={chartId} aria-disabled={isCompact === null || undefined} disabled={isCompact === null} onClick={() => { (isCompact ? setCompactExpanded : setDesktopExpanded)(value => !value); haptic('selection'); }}><BarChart3 className="h-4 w-4" aria-hidden="true" /><span>{expanded ? 'Hide chart' : 'Show chart'}</span><ChevronDown className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" /></button>
    <div id={chartId} className="market-chart-content" hidden={!expanded}><div className="market-chart-frame">
      {history.status !== 'ready' && <div className="market-chart-skeleton" role="status" data-state={history.status}
        aria-label={history.status === 'loading' ? 'Loading market chart' : 'Market chart unavailable'} />}
      {history.status === 'unavailable' && <button type="button" className={styles.retryChart} onClick={history.retry}
        aria-label="Retry market chart" title="Retry market chart"><RefreshCw size={16} aria-hidden="true" /></button>}
      {history.status === 'ready' && historyStats && <TradeMarketPlot key={market + range} snapshot={historyStats} chartStyle={chartStyle} onScrub={setScrub} onReady={setPlotReady} />}
    </div>
    <footer className="market-chart-footer">
      <div role="radiogroup" aria-label="Chart range" className="chart-range-tabs" data-thumb="" style={{ '--seg-index': RANGE_OPTIONS.indexOf(range), '--seg-count': RANGE_OPTIONS.length } as CSSProperties}>{RANGE_OPTIONS.map((option) => <button key={option} type="button" role="radio" aria-checked={range === option} tabIndex={range === option ? 0 : -1} onClick={() => { setRange(option); haptic('selection'); }} onKeyDown={(event) => moveRadio(event, RANGE_OPTIONS, option, setRange)} className={range === option ? 'chart-range-active' : ''}>{option}</button>)}</div>
      <div role="radiogroup" aria-label="Chart style" className="chart-range-tabs chart-style-tabs" data-thumb="" style={{ '--seg-index': CHART_STYLES.indexOf(chartStyle), '--seg-count': CHART_STYLES.length } as CSSProperties}>{CHART_STYLES.map((option) => { const Icon = option === 'line' ? ChartLine : ChartCandlestick; return <button key={option} type="button" role="radio" aria-checked={chartStyle === option} aria-label={CHART_STYLE_LABELS[option]} title={CHART_STYLE_LABELS[option]} tabIndex={chartStyle === option ? 0 : -1} onClick={() => { setChartStyle(option); haptic('selection'); }} onKeyDown={(event) => moveRadio(event, CHART_STYLES, option, setChartStyle)} className={chartStyle === option ? 'chart-range-active' : ''}><Icon aria-hidden="true" /></button>; })}</div>
      <button type="button" className={styles.compactStyle} aria-label="Candlestick chart" aria-pressed={chartStyle === 'candles'}
        title={chartStyle === 'candles' ? 'Switch to line chart' : 'Switch to candlestick chart'}
        onClick={() => { setChartStyle(chartStyle === 'line' ? 'candles' : 'line'); haptic('selection'); }}>
        <ChartCandlestick size={17} aria-hidden="true" />
      </button>
      <ChartExport above getData={history.status === 'ready' && historyStats && plotReady ? () => tradeChartExport(historyStats, chartStyle) : null} />
    </footer></div>
  </section>;
}

export function MarketMiniCard({ market }: { market: MarketSymbol }) {
  const history = useMarketHistory(market, '1D');
  const { prices, status: priceStatus } = useUsdPrices();
  const live = useLiveMarketQuote(market);
  const price = live.isFresh ? live.quote?.price : prices[market === 'ETH' ? 'ETH' : 'WBTC'] ?? history.snapshot?.currentPrice;
  const change = live.isFresh ? live.quote?.percentChange24h : history.snapshot?.percentChange;
  const positive = change !== undefined && change >= 0;
  const changeStatus = liveQuotePending(live.status) || history.status === 'loading' ? 'loading' : 'unavailable';
  const priceValueStatus = changeStatus === 'loading' || priceStatus === 'loading' ? 'loading' : 'unavailable';
  const id = useId();
  const formattedPrice = formatUsdPrice(price);
  const name = market === 'BTC' ? 'Bitcoin' : 'Ethereum';
  return (
    <Link
      prefetch={false}
      href={`/trade?market=${market}`}
      aria-label={`Trade ${market}`}
      aria-describedby={`${id}-price ${id}-change`}
      className={`${miniCard.marketMiniCard} portfolio-market-card`}
    >
      <div className={miniCard.row}>
        <span className={miniCard.asset}>
          <TokenIcon symbol={market === 'BTC' ? 'WBTC' : 'ETH'} size={38} />
          <span><strong>{market}</strong><small>{name}</small></span>
        </span>
        <div className={`${miniCard.trace} market-chart-compact`}>
          {history.status === 'ready' && history.snapshot
            ? <Sparkline snapshot={history.snapshot} rising={change === undefined ? undefined : positive} />
            : <div role="status" className="market-chart-skeleton" data-state={history.status}
                aria-label={history.status === 'loading' ? 'Loading market history' : 'Market history unavailable'} />}
        </div>
        <div className={miniCard.quote}>
          <p id={`${id}-price`} className={miniCard.price}>
            <ValueOrSkeleton
              value={formattedPrice}
              width="md"
              status={priceValueStatus}
              label={priceValueStatus === 'loading' ? 'Market price loading' : 'Market price unavailable'}
            />
          </p>
          <span id={`${id}-change`} title="24-hour price change" className={change === undefined ? 'text-mut' : positive ? 'text-success' : 'text-danger'}>
            <ValueOrSkeleton
              value={change === undefined ? '—' : `${positive ? '+' : ''}${change.toFixed(2)}%`}
              width="sm"
              status={changeStatus}
              label={changeStatus === 'loading' ? '24 hour change loading' : '24 hour change unavailable'}
            />
            {change !== undefined && <span className="sr-only"> over 24 hours</span>}
          </span>
        </div>
      </div>
    </Link>
  );
}

/** Quotes tick independently of the historical points. Only redraw the trace
 * when the snapshot or the direction printed next to it actually changes. */
const Sparkline = memo(function Sparkline({ snapshot, rising }: { snapshot: MarketHistorySnapshot; rising?: boolean }) {
  const fillId = useId();
  const values = snapshot.points.map(point => point.price);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, max * 0.002, 1e-8);
  const step = 100 / Math.max(1, values.length - 1);
  const coordinates = values.map((value, index) => {
    const y = 8 + ((max - value) / span) * 84;
    return `${(index * step).toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
  const color = (rising ?? snapshot.percentChange >= 0) ? 'var(--success)' : 'var(--danger)';
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`${snapshot.market} 24 hour trend`}>
      <defs>
        <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.16" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,100 ${coordinates} 100,100`} fill={`url(#${fillId})`} />
      <polyline points={coordinates} fill="none" stroke={color} strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
});
