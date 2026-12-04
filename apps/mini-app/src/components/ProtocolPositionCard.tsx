'use client';

import Link from 'next/link';
import { AlertTriangle, ArrowUpRight, ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import React from 'react';
import {
  positionKey,
  positionTokenDecimals,
  type PositionGroupFailure,
  type UiPosition,
} from '@/app/trade/fxUi';
import { useLiveMarketQuote, useUsdPrices } from '@/components/PriceProvider';
import { usePositionBrake } from '@/components/PositionBrakeContext';
import { usePositionCostBasis } from '@/components/PositionCostBasisContext';
import { MissingValue } from '@/components/MissingValue';
import TokenIcon from '@/components/TokenIcon';
import { formatUsdPrice, priceKeyForSymbol } from '@/lib/prices';
import { freshDisplayPrices } from '@/lib/displayPrices';
import { useInitialReadPending } from '@/lib/useInitialReadPending';
import { brakeThresholdText, positionBrakeCopy, positionBrakeView } from '@/lib/positionBrake';
import { calculatePositionUsdPresentation, debtCollateralRatioPercent } from '@/lib/positionValuation';
import { positionLeveragePresentation } from '@/lib/positionPresentation';
import { PositionLeverage, PositionTokenAmount } from '@/components/PositionPresentation';
import { positionName, positionSideLabel } from '@/lib/positionNaming';
import { positionCollateralSymbol } from '@/lib/positionUnits';
import { openExternalLink } from '@/lib/telegram';
import styles from './ProtocolPositionCard.module.css';
// After the stylesheet on purpose: on the portfolio route this card is the first
// module to reach InfoHelp, and reaching it earlier regroups the CSS chunks every
// route shares, adding stylesheets to every page.
import { costBasisFigures, estimatedPnlHelp, PositionCostBasisFacts } from '@/components/PositionCostBasisFacts';
import { PositionShare } from './PositionShare';
import { AccountReadFailure } from './AccountReadFailure';

function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`skeleton ${className}`} />;
}

/** Leaves FxAeon through Telegram's own browser in the Mini App, a new tab elsewhere. */
function openDocs(href: string) {
  return (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (openExternalLink(href)) event.preventDefault();
  };
}

function positionValuation(position: UiPosition, prices: ReturnType<typeof useUsdPrices>['prices']) {
  const collateralKey = priceKeyForSymbol(position.info.rawCollsToken);
  const debtKey = priceKeyForSymbol(position.info.rawDebtsToken);
  return calculatePositionUsdPresentation({
    collateralRaw: position.info.rawColls,
    collateralDecimals: positionTokenDecimals(position, 'collateral'),
    collateralPrice: collateralKey ? prices[collateralKey] : undefined,
    debtRaw: position.info.rawDebts,
    debtDecimals: positionTokenDecimals(position, 'debt'),
    debtPrice: debtKey ? prices[debtKey] : undefined,
  });
}

/** The sheet's identity stays put while its accounting and form scroll. */
export function ProtocolPositionIdentity({ position, headingId }: { position: UiPosition; headingId?: string }) {
  const leverage = positionLeveragePresentation(position);
  return <div className={styles.compactIdentity}>
    <TokenIcon symbol={position.market === 'ETH' ? 'ETH' : 'WBTC'} size={32} />
    <div>
      <h2 id={headingId} aria-label={`${positionName(position.market, position.side)} · #${position.info.positionId}`}>
        {position.market} <span className={position.side === 'long' ? styles.long : styles.short}>{positionSideLabel(position.side)}</span>
      </h2>
      <span className={styles.positionMeta}><strong><PositionLeverage position={position} /></strong>{leverage.state === 'available' && <span className="sr-only">leverage</span>}<span aria-hidden="true">·</span>#{position.info.positionId}</span>
    </div>
  </div>;
}

/**
 * One position: identity and value, the f(x) split with its brake, and (in
 * full) the figures behind them. Rows sit inside links and buttons, so
 * their parts are phrasing elements styled as blocks.
 */
function PositionBody({
  position,
  interactive,
  details = false,
  compact = false,
  hideIdentity = false,
  headingId,
  children,
}: {
  position: UiPosition;
  interactive: boolean;
  details?: boolean;
  compact?: boolean;
  hideIdentity?: boolean;
  headingId?: string;
  children?: React.ReactNode;
}) {
  const priceSnapshot = useUsdPrices();
  const prices = freshDisplayPrices(priceSnapshot);
  const { quote: liveQuote, isFresh: hasFreshLiveQuote } = useLiveMarketQuote(position.market);
  // Validate each display quote independently, including retained quotes.
  const valuation = positionValuation(position, prices);
  const missingStatus = priceSnapshot.status === 'loading' || priceSnapshot.refreshing ? 'loading' as const : 'unavailable' as const;
  const netEquity = valuation.netEquityUsdCents === null
    ? <MissingValue width="lg" status={missingStatus} />
    : `≈ ${valuation.netEquityUsdText}`;
  const leverageInfo = positionLeveragePresentation(position);
  const leverage = <PositionLeverage position={position} />;
  const positionValueTitle = valuation.netEquityUsdCents === null
    ? missingStatus === 'loading' ? 'Loading position value' : 'Position value unavailable until prices refresh'
    : 'Collateral value minus debt';
  const sideLabel = positionSideLabel(position.side);
  // The f(x) split on this position: its collateral value is debt plus the
  // holder's share. Drawn only from the same validated values as the figures.
  const debtShare = valuation.collateralUsdCents !== null && valuation.debtUsdCents !== null
    && valuation.collateralUsdCents > 0n && valuation.debtUsdCents >= 0n && valuation.debtUsdCents <= valuation.collateralUsdCents
    ? Number((valuation.debtUsdCents * 10_000n) / valuation.collateralUsdCents) / 10_000
    : null;
  // The liquidation brake: this position's on-chain debt ratio against its
  // pool's live thresholds, moved with the live quote between chain reads.
  // Without a current read the bar keeps the split above and draws no marker.
  const brake = usePositionBrake(position);
  const brakeView = brake.status === 'ready'
    ? positionBrakeView(brake.reading, hasFreshLiveQuote && liveQuote ? liveQuote.price : null)
    : null;
  const brakeCopy = brakeView ? positionBrakeCopy(brakeView, position.market, position.side) : null;
  const splitFill = brakeView?.fill ?? debtShare;
  const Block = details ? 'div' : 'span';
  const thresholdValue = (kind: 'rebalance' | 'liquidation') => {
    if (position.info.rawDebts === 0n) return 'No debt';
    const reached = brakeView && (kind === 'rebalance' ? brakeView.state !== 'clear' : brakeView.state === 'liquidation');
    if (reached) return <span data-threshold-reached>Reached</span>;
    const price = brakeView ? brakeThresholdText(brakeView, kind, position.market) : null;
    if (price !== null) return price;
    return <MissingValue width="sm" status={brake.status === 'loading' ? 'loading' : 'unavailable'} label={`Estimated ${kind} price ${brake.status === 'loading' ? 'loading' : 'unavailable'}`} />;
  };
  const thresholds = <span className={styles.cardMetrics}>
    <span><span className={styles.cardMetricLabel}>Est. rebalance</span><span className={styles.cardMetricValue} data-position-price="rebalance">{thresholdValue('rebalance')}</span></span>
    <span><span className={styles.cardMetricLabel}>Est. liquidation</span><span className={styles.cardMetricValue} data-position-price="liquidation">{thresholdValue('liquidation')}</span></span>
  </span>;

  return (
    <Block className={styles.content}>
      {headingId && !compact && <h2 id={headingId} className="sr-only">{positionName(position.market, position.side)} · #{position.info.positionId}</h2>}
      {compact ? !hideIdentity && <ProtocolPositionIdentity position={position} headingId={headingId} /> : <span className={styles.identity}>
        <span className={styles.tokenIcon}><TokenIcon symbol={position.market === 'ETH' ? 'ETH' : 'WBTC'} size={32} /></span>
        {/* Two lines that each share out their own width: market and value, then leverage, ID and the value's label. */}
        <span className={styles.identityText}>
          <span className={styles.identityLine}>
            <span className={styles.marketLine}>
              <span className={styles.market}>{position.market}</span>
              {' '}
              <span className={`${styles.side} ${position.side === 'long' ? styles.long : styles.short}`}>{sideLabel}</span>
            </span>
            <span className={styles.positionValueNumber} title={positionValueTitle}>{netEquity}</span>
            {interactive && <ChevronRight className={styles.navigateIcon} aria-hidden="true" />}
          </span>
          <span className={styles.identityLine}>
            <span className={styles.positionMeta}><strong>{leverage}</strong> {leverageInfo.state === 'available' ? 'leverage' : null}<span aria-hidden="true">·</span>#{position.info.positionId}</span>
            <span className={styles.valueBasis}>Position value</span>
            {interactive && <span className={styles.navigateSpace} aria-hidden="true" />}
          </span>
        </span>
      </span>}
      {splitFill !== null && <span
        className={styles.split}
        aria-hidden="true"
        data-position-split
        data-brake={brakeView?.state}
        title={brakeView ? 'Debt share of collateral, with the rebalance point marked (liquidation fainter)' : undefined}
        style={{ '--debt-share': splitFill, '--rebalance-at': brakeView?.rebalanceAt ?? undefined, '--liquidate-at': brakeView?.liquidateAt ?? undefined } as React.CSSProperties}
      >
        <span className={styles.splitTrack}><i className={styles.splitDebt} /><i className={styles.splitShare} /></span>
        {brakeView?.liquidateAt != null && <i className={styles.liquidationMarker} data-brake-marker="liquidation" />}
        {brakeView?.rebalanceAt != null && <i className={styles.rebalanceMarker} data-brake-marker="rebalance" />}
      </span>}
      {!brakeView && <span className={styles.brake} role="status" aria-label={brake.status === 'loading' ? 'Loading rebalance point' : 'Rebalance point unavailable'}>
        <span aria-hidden="true" className={`skeleton ${styles.brakeSkeleton}`} data-state={brake.status === 'loading' ? undefined : 'unavailable'} />
      </span>}
      {brakeView && brakeCopy && <span
        className={styles.brake}
        data-tone={brakeCopy.tone}
        data-position-brake={brakeView.state}
        title={brakeCopy.tone === 'warn' && interactive ? `${brakeCopy.docsLabel}: ${brakeCopy.docsUrl}` : undefined}
      >
        {brakeCopy.tone === 'warn' && <AlertTriangle aria-hidden="true" />}
        <span>
          {brakeCopy.line}
          {brakeCopy.liquidation && <span className="sr-only"> {brakeCopy.liquidation}</span>}
          {/* A link cannot sit inside a row that is itself a link or button. */}
          {brakeCopy.tone === 'warn' && !interactive && <>
            {' '}<a href={brakeCopy.docsUrl} target="_blank" rel="noopener noreferrer" onClick={openDocs(brakeCopy.docsUrl)}>{brakeCopy.docsLabel}<ArrowUpRight aria-hidden="true" /></a>
          </>}
        </span>
      </span>}
      {!compact && thresholds}
      {details && <>
        {compact
          ? <details className={styles.metricDisclosure}>
              <summary title="View position details"><span>Position details</span><span className={styles.disclosureValue} title={positionValueTitle}>{netEquity}</span><ChevronDown aria-hidden="true" /></summary>
              {thresholds}
              <PositionFacts position={position} prices={prices} valuation={valuation} missingStatus={missingStatus} liveQuote={hasFreshLiveQuote ? liveQuote?.price : undefined} />
              {children}
            </details>
          : <PositionFacts position={position} prices={prices} valuation={valuation} missingStatus={missingStatus} liveQuote={hasFreshLiveQuote ? liveQuote?.price : undefined} />}
      </>}
    </Block>
  );
}

/** Collateral, debt, entry price, estimated PnL, market price and debt / collateral as a plain two-column list. */
function PositionFacts({ position, prices, valuation, missingStatus, liveQuote, section = 'all' }: {
  position: UiPosition;
  prices: ReturnType<typeof freshDisplayPrices>;
  valuation: ReturnType<typeof positionValuation>;
  missingStatus: 'loading' | 'unavailable';
  liveQuote: number | undefined;
  section?: 'primary' | 'secondary' | 'all';
}) {
  const collateralKey = priceKeyForSymbol(position.info.rawCollsToken);
  const debtKey = priceKeyForSymbol(position.info.rawDebtsToken);
  const usd = (value: string | null) => value === null ? <MissingValue width="md" status={missingStatus} /> : `≈ ${value}`;
  const marketPrice = liveQuote ?? prices[position.market === 'ETH' ? 'ETH' : 'WBTC'];
  const ratio = debtCollateralRatioPercent({
    collateralRaw: position.info.rawColls,
    collateralDecimals: positionTokenDecimals(position, 'collateral'),
    collateralPrice: !collateralKey ? undefined : prices[collateralKey],
    debtRaw: position.info.rawDebts,
    debtDecimals: positionTokenDecimals(position, 'debt'),
    debtPrice: !debtKey ? undefined : prices[debtKey],
  });
  return (
    <dl className={styles.facts}>
      {section !== 'secondary' && <><div className={styles.fact}>
        <dt>Collateral</dt>
        <dd><PositionTokenAmount raw={position.info.rawColls} decimals={positionTokenDecimals(position, 'collateral')} symbol={positionCollateralSymbol(position)} unitClassName={styles.factUnit} /><small>{usd(valuation.collateralUsdText)}</small></dd>
      </div>
      <div className={styles.fact}>
        <dt>Debt</dt>
        <dd><PositionTokenAmount raw={position.info.rawDebts} decimals={positionTokenDecimals(position, 'debt')} symbol={position.info.rawDebtsToken} unitClassName={styles.factUnit} /><small>{usd(valuation.debtUsdText)}</small></dd>
      </div>
      </>}
      {section === 'secondary' && <>
        <div className={styles.fact}><dt>Collateral value</dt><dd>{usd(valuation.collateralUsdText)}</dd></div>
        <div className={styles.fact}><dt>Debt value</dt><dd>{usd(valuation.debtUsdText)}</dd></div>
      </>}
      {section !== 'primary' && <PositionCostBasisFacts position={position} factClassName={styles.fact} />}
      {section !== 'primary' && <><div className={styles.fact}>
        <dt>Market price</dt>
        <dd>{marketPrice === undefined || !Number.isFinite(marketPrice) ? <MissingValue width="lg" status={missingStatus} /> : formatUsdPrice(marketPrice)}</dd>
      </div>
      <div className={styles.fact} title="Debt value divided by collateral value">
        <dt>Debt / collateral</dt>
        <dd>{ratio ?? <MissingValue width="md" status={missingStatus} />}</dd>
      </div>
      </>}
    </dl>
  );
}

/**
 * A position as a compact row: a link or button when it opens the position,
 * an article otherwise. Rows have no box; a list rules them apart.
 */
export function ProtocolPositionCard({
  position,
  highlighted = false,
  selected = false,
  href,
  onSelect,
  onNavigate,
  className = '',
  overview = false,
  stale = false,
}: {
  position: UiPosition;
  highlighted?: boolean;
  selected?: boolean;
  href?: string;
  onSelect?: () => void;
  onNavigate?: () => void;
  className?: string;
  overview?: boolean;
  stale?: boolean;
}) {
  const interactive = Boolean(href || onSelect);
  const classes = [styles.row, interactive && styles.interactive, selected && styles.selected, highlighted && styles.highlighted, overview && styles.overviewRow, className].filter(Boolean).join(' ');
  const selection = (body: React.ReactNode) => href
    ? <Link href={href} onClick={onNavigate} className={classes} data-position-key={positionKey(position)}>{body}</Link>
    : onSelect ? <button type="button" onClick={onSelect} className={classes} aria-current={selected ? 'true' : undefined} data-position-key={positionKey(position)}>{body}</button>
      : <article className={classes} data-position-key={positionKey(position)}>{body}</article>;
  const render = (body: React.ReactNode) => <div className={styles.shareRow}>
    {selection(body)}<PositionShare position={position} stale={stale} />
  </div>;
  return overview ? <PositionOverviewRow position={position} render={render} className={className} /> : render(<PositionBody position={position} interactive={interactive} />);
}

/** A scan-friendly position row; the management view holds the full accounting. */
function PositionOverviewRow({ position, render, className }: { position: UiPosition; render: (body: React.ReactNode) => React.ReactNode; className: string }) {
  const snapshot = useUsdPrices();
  const valuation = positionValuation(position, freshDisplayPrices(snapshot));
  const { quote, isFresh } = useLiveMarketQuote(position.market);
  const brake = usePositionBrake(position);
  const costBasis = usePositionCostBasis(position);
  const pricesPending = snapshot.status === 'loading' || snapshot.refreshing;
  const pending = useInitialReadPending(positionKey(position), brake.status === 'loading' || pricesPending && valuation.netEquityUsdCents === null);
  if (pending) return <div className={`${styles.row} ${className}`} role="status" aria-label="Loading position" aria-busy="true" data-position-key={positionKey(position)}>
    <span className={styles.overviewContent} aria-hidden="true">
      <span className={styles.overviewIdentity}><Skeleton className={styles.skeletonToken} /><span><Skeleton className={styles.skeletonMarket} /><span className={styles.overviewMeta}><Skeleton className={styles.skeletonMeta} /></span></span></span>
      <span className={styles.overviewValue}><Skeleton className={styles.skeletonValue} /></span>
      <span className={styles.overviewPnl}><span className={styles.overviewMetricLabel}><Skeleton className={styles.skeletonBasis} /></span><Skeleton className={styles.skeletonMarket} /></span>
      {[0, 1].map(index => <span key={index} className={styles.overviewThreshold}><span className={styles.overviewMetricLabel}><Skeleton className={styles.skeletonBasis} /></span><Skeleton className={styles.skeletonMarket} /></span>)}
      <span />
    </span>
  </div>;
  const view = brake.status === 'ready' ? positionBrakeView(brake.reading, isFresh && quote ? quote.price : null) : null;
  const warning = view && view.state !== 'clear' ? positionBrakeCopy(view, position.market, position.side) : null;
  const threshold = (kind: 'rebalance' | 'liquidation') => {
    if (position.info.rawDebts === 0n) return 'No debt';
    if (view && (kind === 'rebalance' ? view.state !== 'clear' : view.state === 'liquidation')) return <span data-threshold-reached>Reached</span>;
    const price = view ? brakeThresholdText(view, kind, position.market) : null;
    return price ?? <MissingValue status={brake.status === 'loading' ? 'loading' : 'unavailable'} label={`Estimated ${kind} price unavailable`} width="sm" />;
  };
  const pnl = costBasisFigures(costBasis, position.market);
  return render(<span className={styles.overviewContent}>
    <span className={styles.overviewIdentity}>
      <TokenIcon symbol={position.market === 'ETH' ? 'ETH' : 'WBTC'} size={38} />
      <span><span className={styles.overviewName}>{position.market} <span className={position.side === 'long' ? styles.long : styles.short}>{positionSideLabel(position.side)}</span></span>
        <span className={styles.overviewMeta}><PositionLeverage position={position} /><span aria-hidden="true"> · </span><span>#{position.info.positionId}</span></span>
      </span>
    </span>
    <span className={styles.overviewValue}>{valuation.netEquityUsdCents === null
      ? <MissingValue status={pricesPending ? 'loading' : 'unavailable'} label="Position value unavailable" />
      : <><span className={styles.approximation}>≈ </span>{valuation.netEquityUsdText}</>}</span>
    {/* Its own figure, never the value's label. A row is itself a link or
        button, so the assumptions sit in its title and the position's details. */}
    <span className={styles.overviewPnl} data-position-cost-basis="pnl" title={estimatedPnlHelp(position.market)}>
      <span className={styles.overviewMetricLabel}>Est. PnL</span>{' '}
      <span className={styles.overviewPnlFigure}>{pnl.pnl ?? <MissingValue width="sm" status={pnl.pnlStatus} label={pnl.pnlStatus === 'loading' ? 'Loading estimated PnL' : 'Estimated PnL unavailable'} />}</span>
    </span>
    <span className={styles.overviewThreshold}><span className={styles.overviewMetricLabel}>Est. rebalance</span><span data-position-price="rebalance">{threshold('rebalance')}</span></span>
    <span className={styles.overviewThreshold}><span className={styles.overviewMetricLabel}>Est. liquidation</span><span data-position-price="liquidation">{threshold('liquidation')}</span></span>
    <ChevronRight className={styles.overviewArrow} size={17} aria-hidden="true" />
    {warning && <span className={styles.overviewWarning}><AlertTriangle size={14} aria-hidden="true" />{warning.line}</span>}
  </span>);
}

/** One position in full, as its manager shows it: the row, then its figures. */
export function ProtocolPositionDetails({ position, headingId, className = '', compact = false, hideIdentity = false, children }: { position: UiPosition; headingId?: string; className?: string; compact?: boolean; hideIdentity?: boolean; children?: React.ReactNode }) {
  return (
    <section className={`${styles.details}${compact ? ` ${styles.compactDetails}` : ''} ${className}`} data-position-details={positionKey(position)} data-separate-identity={hideIdentity || undefined} aria-labelledby={headingId}>
      <PositionBody position={position} interactive={false} details compact={compact} hideIdentity={hideIdentity} headingId={headingId}>{children}</PositionBody>
    </section>
  );
}

/** Position cards remain one selection target each. */
export function ProtocolPositionList({ label, children, className = '' }: { label?: string; children?: React.ReactNode; className?: string }) {
  return (
    <div role="list" aria-label={label} className={`${styles.list} ${className}`}>
      {React.Children.map(children, (child) => child ? <div role="listitem" className={styles.listItem}>{child}</div> : null)}
    </div>
  );
}

export { positionIsStale } from '@/app/trade/fxUi';

export function ProtocolPositionNotice({
  status,
  failedGroups,
  hasPositions,
  refreshing,
  onRefresh,
  compact = false,
  placeholder,
}: {
  status: 'idle' | 'loading' | 'ready' | 'partial' | 'unavailable';
  failedGroups: readonly PositionGroupFailure[];
  hasPositions: boolean;
  refreshing: boolean;
  onRefresh?: () => void;
  compact?: boolean;
  placeholder?: React.ReactNode;
}) {
  if (status === 'idle' || status === 'loading' || status === 'ready') return null;
  const groups = failedGroups.map((group) => `${group.market} ${group.side}`).join(', ');
  // Each notice names what failed, what is still shown, and offers the retry beside it.
  const label = status === 'partial' && hasPositions
    ? `Couldn’t check ${groups || 'some positions'}. Showing the rest.`
    : hasPositions
      ? `Couldn’t refresh ${groups || 'positions'}. Showing the last verified details.`
      : 'Couldn’t load positions. Your funds are unaffected.';

  if (placeholder) return <AccountReadFailure label={label} onRetry={onRefresh} retrying={refreshing}>{placeholder}</AccountReadFailure>;
  return <div role="status" aria-label={refreshing ? 'Checking positions' : label} className={styles.notice} data-compact={compact || undefined}>
    <AlertTriangle aria-hidden="true" />
    <span>{refreshing ? 'Checking positions…' : label}</span>
    {onRefresh && <button type="button" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing}>
      <RefreshCw className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />Retry
    </button>}
  </div>;
}

export { ProtocolPositionSkeleton } from './ProtocolPositionSkeleton';
