import type { CSSProperties } from 'react';
import { formatUnits } from 'viem';
import { MetricLabel } from '@/components/InfoHelp';
import { borrowLtvCeiling, formatBorrowBasisPoints } from '@/components/review/borrowLimitPresentation';
import { loanToValueBps } from '@/lib/fx/borrowLimits';
import { formatUsdPrice } from '@/lib/prices';
import styles from '@/components/BorrowWorkspace.module.css';

// The scale can end at the pool maximum while the form enforces its lower, guarded limit.
function meterScale(debt: bigint, collateralUsd: bigint, limitBps: bigint, maximumRatio: bigint) {
  const maximum = formatUnits(maximumRatio, 16);
  const used = Number(debt * 10n ** 21n / (collateralUsd * maximumRatio)) / 10;
  const nearFormLimit = debt * 1_000_000n >= collateralUsd * limitBps * 85n;
  const tone = debt * 10_000n > collateralUsd * limitBps ? 'over' : nearFormLimit ? 'near' : 'ok';
  return {
    maximum, tone,
    fill: Math.min(used, 100),
    now: Math.min(Number(loanToValueBps(debt, collateralUsd)) / 100, Number(maximum)),
  };
}

function LimitTrack({ scale, label, current }: { scale: ReturnType<typeof meterScale>; label: string; current: string }) {
  return <div className={styles.limitTrack} role="meter" aria-label={label}
    aria-valuemin={0} aria-valuemax={Number(scale.maximum)} aria-valuenow={scale.now}
    aria-valuetext={`${current} of a ${scale.maximum}% limit`}>
    <span style={{ '--fill': `${scale.fill}%` } as CSSProperties} />
  </div>;
}

export function BorrowLimitMeter({ debt, collateralUsd, limitBps, before }: {
  debt: bigint; collateralUsd: bigint; limitBps: bigint; before: string | null;
}) {
  const scale = meterScale(debt, collateralUsd, limitBps, limitBps * 10n ** 14n);
  const current = borrowLtvCeiling(debt, collateralUsd);
  return <div className={styles.limitMeter} data-tone={scale.tone}>
    <div className={styles.limitMeterRow}>
      <MetricLabel minimalHelp label="Loan-to-value" definition="loanToValue" />
      <strong>{before && <><small>{before}</small><span aria-hidden="true"> → </span></>}{current}</strong>
    </div>
    <div className={styles.limitCaption}><MetricLabel label="Borrowing limit" help="This is lower than the pool maximum because the form reserves a safety buffer. It uses display prices, not a guaranteed borrowing quote; the route is checked again before signing." /><span>{scale.maximum}%</span></div>
    <LimitTrack scale={scale} label="Loan-to-value against the borrowing limit" current={current} />
  </div>;
}

type RiskProps = {
  hasCollateral: boolean;
  collateralUsd: bigint | null;
  debt: bigint | null;
  poolMaxRatio: bigint | null;
  limitPending: boolean;
  limitBps: bigint;
  rebalance: string | null;
  tokenPrice: number | undefined;
  symbol: string;
};

export function BorrowRiskSummary({ hasCollateral, collateralUsd, debt, poolMaxRatio, limitPending, limitBps, rebalance, tokenPrice, symbol }: RiskProps) {
  const priced = hasCollateral && collateralUsd !== null && collateralUsd > 0n;
  const current = priced && debt !== null ? borrowLtvCeiling(debt, collateralUsd) : null;
  const scale = priced && debt !== null && poolMaxRatio !== null && limitBps > 0n
    ? meterScale(debt, collateralUsd, limitBps, poolMaxRatio) : null;
  const brakePrice = priced && debt !== null && rebalance && tokenPrice
    ? tokenPrice * Number(debt) / Number(collateralUsd) * 100 / Number.parseFloat(rebalance) : null;
  function caption() {
    if (!hasCollateral && debt === null) return 'Enter both amounts to see LTV.';
    if (!hasCollateral) return 'Enter collateral to see LTV.';
    if (debt === null) return 'Enter a borrow amount to see LTV.';
    if (!priced) return 'Collateral valuation unavailable.';
    if (debt === 0n) return 'No debt at this amount.';
    if (brakePrice === null || !Number.isFinite(brakePrice) || brakePrice <= 0) return 'Rebalance price unavailable.';
    return `Rebalance near ${formatUsdPrice(brakePrice)} per ${symbol}.`;
  }
  const help = 'Current loan-to-value is the entered debt divided by estimated collateral value. The meter ends at the maximum LTV for opening a loan. At the rebalance LTV, the protocol may use collateral to repay debt.'
    + (limitBps > 0n ? ` The form reserves a buffer and limits borrowing to ${formatBorrowBasisPoints(limitBps)}.` : '')
    + ' The estimated rebalance price uses the entered amounts before fees or conversion.';
  return <section className={styles.riskSummary} aria-label="Position risk">
    <div className={styles.riskBody} data-tone={scale?.tone}>
      <dl className={styles.riskFacts}>
        <div><dt><MetricLabel minimalHelp label="Current LTV" help={help} /></dt>
          <dd>{current ?? <><span aria-hidden="true">—</span><span className="sr-only">Awaiting estimate</span></>}</dd></div>
        <div><dt>Pool max<span className="sr-only"> LTV</span></dt><dd>{poolMaxRatio !== null ? formatUnits(poolMaxRatio, 16) + '%' : <small>{limitPending ? 'Loading…' : 'Unavailable'}</small>}</dd></div>
        <div><dt>Rebalance LTV</dt><dd>{rebalance ?? <small>Unavailable</small>}</dd></div>
      </dl>
      {scale && current
        ? <LimitTrack scale={scale} label="Loan-to-value against the pool maximum" current={current} />
        : <div className={styles.awaitingTrack} aria-hidden="true" />}
      <p className={styles.riskCaption}>
        {current && !scale && (limitPending ? 'Loading pool limit for comparison… ' : 'Pool limit unavailable for comparison. ')}
        {scale?.tone === 'over' && <strong>Above form limit · </strong>}
        {scale?.tone === 'near' && <strong>Near form limit · </strong>}
        {caption()}
      </p>
    </div>
  </section>;
}
