'use client';

import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, CircleAlert, Layers3, RefreshCw, Wallet, X } from 'lucide-react';
import TokenIcon from '@/components/TokenIcon';
import { MissingValue, ValueOrSkeleton } from '@/components/MissingValue';
import { usePositionBrake } from '@/components/PositionBrakeContext';
import { useLiveMarketQuote, useUsdPrices } from '@/components/PriceProvider';
import { MobileFlowSheetContext } from '@/components/MobileFlowSheet';
import { useOverlayDialog } from '@/lib/useOverlayDialog';
import { useInitialReadPending } from '@/lib/useInitialReadPending';
import { freshDisplayPrices } from '@/lib/displayPrices';
import { brakeThresholdText, positionBrakeView } from '@/lib/positionBrake';
import { priceKeyForSymbol } from '@/lib/prices';
import { calculatePositionUsdPresentation, debtCollateralRatioPercent } from '@/lib/positionValuation';
import { positionCollateralSymbol } from '@/lib/positionUnits';
import { BorrowPositionAmount } from './review/BorrowPositionAmount';
import { PositionTokenAmount } from '@/components/PositionPresentation';
import { positionCollateralDecimals, positionDebtDecimals, type UiPosition } from '@/app/trade/fxUi';
import styles from './BorrowPositionCards.module.css';
import { PositionShare } from './PositionShare';

function usePositionFigures(position: UiPosition, stale = false) {
  const snapshot = useUsdPrices();
  const prices = freshDisplayPrices(snapshot);
  const collateralKey = priceKeyForSymbol(position.info.rawCollsToken);
  const debtKey = priceKeyForSymbol(position.info.rawDebtsToken);
  const valuationInput = {
    collateralRaw: position.info.rawColls, collateralDecimals: positionCollateralDecimals(position),
    collateralPrice: !stale && collateralKey ? prices[collateralKey] : undefined,
    debtRaw: position.info.rawDebts, debtDecimals: positionDebtDecimals(position),
    debtPrice: !stale && debtKey ? prices[debtKey] : undefined,
  };
  const valuation = calculatePositionUsdPresentation(valuationInput);
  // BasePool counts the face amount of fxUSD against stETH or WBTC.
  // Keep the market marks above for the dollar equivalents and net equity.
  const poolUnit = priceKeyForSymbol(positionCollateralSymbol(position));
  const ltv = stale || debtKey !== 'fxUSD' || !poolUnit ? null : debtCollateralRatioPercent({
    ...valuationInput,
    collateralPrice: prices[poolUnit],
    debtPrice: 1,
  });
  return {
    ...valuation, ltv,
    collateralUsdText: stale ? null : valuation.collateralUsdText,
    debtUsdText: stale ? null : valuation.debtUsdText,
    netEquityUsdText: stale ? null : valuation.netEquityUsdText,
    pending: !stale && (snapshot.status === 'loading' || snapshot.refreshing) && (valuation.collateralUsdCents === null || valuation.debtUsdCents === null),
    status: !stale && (snapshot.status === 'loading' || snapshot.refreshing) ? 'loading' as const : 'unavailable' as const,
  };
}

/**
 * The position's estimated rebalance price, as its Positions row shows it: on
 * the live market quote's basis, or the pool's own price per stETH or WBTC.
 */
function RebalancePrice({ position, stale }: { position: UiPosition; stale: boolean }) {
  const brake = usePositionBrake(position);
  const { quote, isFresh } = useLiveMarketQuote(position.market);
  if (brake.status === 'none') return <>No debt</>;
  const view = !stale && brake.status === 'ready' ? positionBrakeView(brake.reading, isFresh && quote ? quote.price : null) : null;
  if (view && view.state !== 'clear') return <span className={styles.reached}>Reached</span>;
  const text = view ? brakeThresholdText(view, 'rebalance', position.market) : null;
  const loading = !stale && brake.status === 'loading';
  return <>{text ?? <MissingValue announce={false} width="lg" status={loading ? 'loading' : 'unavailable'} label={loading ? 'Loading rebalance price' : 'Estimated rebalance price unavailable'} />}</>;
}

function BorrowPositionSkeleton({ loading, label, action }: { loading: boolean; label: string; action?: ReactNode }) {
  const bar = { className: 'skeleton', 'data-state': loading ? 'loading' : 'unavailable' };
  return <div className={styles.shareCard}><div className={styles.card} role="status" aria-live="off" aria-label={label} aria-busy={loading}>
    <span className={styles.loadingIdentity} aria-hidden="true"><i {...bar} /><span><i {...bar} /><i {...bar} /></span></span>
    <span className={styles.loadingDebt} aria-hidden="true"><i {...bar} /><i {...bar} /><i {...bar} /></span>
    <span className={styles.loadingFacts} aria-hidden="true">{[0, 1, 2].map(index => <span key={index}><i {...bar} /><i {...bar} /><i {...bar} /></span>)}</span>
  </div>{action}</div>;
}

export function BorrowPositionCard({ position, stale, onOpen }: { position: UiPosition; stale: boolean; onOpen: (trigger: HTMLButtonElement) => void }) {
  const figures = usePositionFigures(position, stale);
  const figuresId = useId();
  const pending = useInitialReadPending(`${position.market}:${position.info.positionId}`, figures.pending);
  if (pending) return <BorrowPositionSkeleton loading label="Loading borrowing position" />;
  return <div className={styles.shareCard}><button type="button" className={styles.card} aria-label={`Manage ${position.market} position #${position.info.positionId}`} aria-describedby={`${figuresId}-debt ${figuresId}-facts`} onClick={event => onOpen(event.currentTarget)}>
    <span className={styles.identity}>
      <TokenIcon symbol={position.market === 'BTC' ? 'WBTC' : 'ETH'} size={32} />
      <span><strong>{position.market} collateral</strong><small>Position #{position.info.positionId}</small></span>
      <ChevronRight size={18} aria-hidden="true" />
    </span>
    <span id={`${figuresId}-debt`} className={styles.debt}><span>Outstanding debt</span><strong><BorrowPositionAmount raw={position.info.rawDebts} decimals={positionDebtDecimals(position)} symbol={position.info.rawDebtsToken} /></strong>
      <DollarEquivalent value={figures.debtUsdText} status={figures.status} label="Debt value" />
    </span>
    <span id={`${figuresId}-facts`} className={styles.facts}>
      <span><span>Collateral</span><strong><BorrowPositionAmount raw={position.info.rawColls} decimals={positionCollateralDecimals(position)} symbol={positionCollateralSymbol(position)} /></strong><DollarEquivalent value={figures.collateralUsdText} status={figures.status} label="Collateral value" /></span>
      <span><span>Loan-to-value</span><strong><ValueOrSkeleton announce={false} value={figures.ltv ?? '—'} status={figures.status} label="Loan-to-value unavailable" /></strong></span>
      <span><span>Est. rebalance</span><strong data-position-price="rebalance"><RebalancePrice position={position} stale={stale} /></strong></span>
    </span>
    {stale && <span className={styles.stale}><CircleAlert size={14} aria-hidden="true" />Update needed before managing</span>}
  </button><PositionShare position={position} borrow ltv={figures.ltv} stale={stale} /></div>;
}

function DollarEquivalent({ value, status, label }: { value: string | null; status: 'loading' | 'unavailable'; label: string }) {
  return <small className={styles.dollarEquivalent}><ValueOrSkeleton announce={false} value={value !== null ? `≈ ${value}` : '—'} status={status} label={`${label} ${status}`} /></small>;
}

export function BorrowPositionsState({ kind, refreshing, onRetry, children }: {
  kind: 'loading' | 'unavailable' | 'empty' | 'disconnected'; refreshing?: boolean; onRetry?: () => void; children?: ReactNode;
}) {
  if (kind === 'loading' || kind === 'unavailable') {
    const loading = kind === 'loading' || Boolean(refreshing);
    return <BorrowPositionSkeleton loading={loading} label={loading ? 'Loading your positions' : 'Borrowing positions unavailable'}
      action={onRetry && <button type="button" className={styles.close} disabled={loading} aria-label="Reload positions" title="Reload positions" onClick={onRetry}><RefreshCw size={16} aria-hidden="true" /></button>} />;
  }
  const Icon = kind === 'disconnected' ? Wallet : Layers3;
  const title = kind === 'disconnected' ? 'Your borrowing positions' : 'No borrowing positions yet';
  const description = kind === 'disconnected' ? 'Connect your wallet to view and manage your collateral.' : 'Borrow fxUSD against your ETH or BTC.';
  return <section className={styles.state}>
    <span className={styles.stateIcon}><Icon size={23} aria-hidden="true" /></span>
    <div role="status"><h2>{title}</h2><p>{description}</p></div>
    {children}
  </section>;
}

/** Management and review share one dialog, so edits never jump to another surface. */
export function BorrowPositionManager({ position, stale, inputStage, locked, triggerRef, onClose, children, limitAction }: {
  position: UiPosition; stale: boolean; inputStage: boolean; locked: boolean; triggerRef: RefObject<HTMLElement | null>; onClose: () => void; children: ReactNode; limitAction?: ReactNode;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const figures = usePositionFigures(position, stale);
  const dialogRef = useOverlayDialog<HTMLElement>({ open: true, onClose, triggerRef, initialFocusRef: closeRef, dismissible: !locked,
    restoreFocusFallback: () => document.querySelector<HTMLElement>('[data-borrow-positions-heading]') });
  return createPortal(<div data-product-ui="v2" className={styles.backdrop} onMouseDown={event => { if (event.target === event.currentTarget && !locked) onClose(); }}>
    <section ref={dialogRef} data-inline-review-sheet className={styles.manager} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
      <header className={styles.managerHeader}>
        <span className={styles.handle} aria-hidden="true" />
        <TokenIcon symbol={position.market === 'BTC' ? 'WBTC' : 'ETH'} size={32} />
        <div><h2 id={titleId}>{position.market} position #{position.info.positionId}</h2><p>Borrowing · Ethereum</p></div>
        {limitAction}
        <button ref={closeRef} type="button" className={styles.close} disabled={locked} onClick={onClose} aria-label="Close position manager"><X size={20} aria-hidden="true" /></button>
      </header>
      <div className={styles.managerBody}>
        {inputStage && <>
          <details className={styles.details}><summary><span className="sr-only">Position details: </span>
            <span className={styles.managerMetrics}>
              <span><span>Outstanding debt</span><strong><BorrowPositionAmount raw={position.info.rawDebts} decimals={positionDebtDecimals(position)} symbol={position.info.rawDebtsToken} /></strong><DollarEquivalent value={figures.debtUsdText} status={figures.status} label="Debt value" /></span>
              <span><span>Loan-to-value</span><strong><ValueOrSkeleton announce={false} value={figures.ltv ?? '—'} status={figures.status} label="Loan-to-value unavailable" /></strong></span>
            </span><ChevronDown size={15} aria-hidden="true" />
          </summary>
            <dl><div><dt>Collateral</dt><dd><PositionTokenAmount raw={position.info.rawColls} decimals={positionCollateralDecimals(position)} symbol={positionCollateralSymbol(position)} /><DollarEquivalent value={figures.collateralUsdText} status={figures.status} label="Collateral value" /></dd></div>
              <div><dt>Outstanding debt</dt><dd><PositionTokenAmount raw={position.info.rawDebts} decimals={positionDebtDecimals(position)} symbol={position.info.rawDebtsToken} /><DollarEquivalent value={figures.debtUsdText} status={figures.status} label="Debt value" /></dd></div>
              <div><dt>Net position value</dt><dd><ValueOrSkeleton announce={false} value={figures.netEquityUsdText !== null ? `≈ ${figures.netEquityUsdText}` : '—'} status={figures.status} label="Net position value unavailable" /></dd></div></dl>
          </details>
        </>}
        <MobileFlowSheetContext.Provider value>{children}</MobileFlowSheetContext.Provider>
      </div>
    </section>
  </div>, document.body);
}
