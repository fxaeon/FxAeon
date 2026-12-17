import { ReviewFactValue } from './ReviewFactValue';
import { MetricLabel } from '../InfoHelp';
import { reviewTermHelp } from './ReviewTermRow';
import { reviewHelpDefinition } from './reviewHelp';
import { AmountUsd, FeeUsd } from './AmountUsd';
import { reviewFactLabel } from './reviewHierarchy';
import type { ChangedReviewFact, PairedPositionFact } from './actionReviewModel';
import type { ReviewFact } from '@/lib/fx/reviewFormatting';
import { receiptMovementLines, shouldShowReceiptMovementFallback, type ReceiptPresentation } from '@/lib/receiptPresentation';
import { StatusNotice, TransactionHashLink } from '@/components/review/ReviewProgress';
import presentationStyles from './ActionReviewPresentation.module.css';
import { ValueOrSkeleton } from '@/components/MissingValue';
import TokenIcon from '@/components/TokenIcon';

export function CompactQuoteMetrics({ facts, gasStatus }: {
  facts: readonly ReviewFact[];
  gasStatus: 'current' | 'refreshing' | 'unavailable';
}) {
  const byLabel = new Map(facts.map((fact) => [fact.label, fact]));
  const primaryOutcome = facts.find((fact) =>
    fact.label === 'Receive'
    || fact.label === 'Minimum received'
    || fact.label.startsWith('Minimum fxSP'),
  );
  const candidates: Array<ReviewFact | undefined> = [
    primaryOutcome ?? byLabel.get('Estimated collateral'),
    byLabel.get('Gas tier'),
    byLabel.get('Gas fee') ?? { label: 'Network fee max', value: '—' },
  ];
  const metrics = candidates
    .filter((fact): fact is ReviewFact => fact !== undefined)
    .filter((fact, index, all) => all.findIndex((candidate) => candidate.label === fact.label) === index);
  if (!metrics.length) return null;
  return <div className={presentationStyles.quoteMetrics} aria-label="Current quote estimates">
    {metrics.map((fact) => <div className={presentationStyles.quoteMetric} key={fact.label}>
      <span className={presentationStyles.quoteMetricLabel}>{fact.label}</span>
      <span className={presentationStyles.quoteMetricValue}>{fact.value !== '—' ? <ReviewFactValue fact={fact} /> : <ValueOrSkeleton value={fact.value} width="sm" status={gasStatus === 'refreshing' ? 'loading' : 'unavailable'} label={fact.label} />}{['Gas fee', 'Network fee max'].includes(fact.label) && <FeeUsd fact={fact} />}</span>
    </div>)}
  </div>;
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return <div className="grid min-w-0 grid-cols-[minmax(84px,.72fr)_minmax(0,1.28fr)] gap-x-3 py-1 text-[13px] leading-snug">
    <span className="text-mut">{reviewFactLabel(label)}</span><span className="min-w-0 break-words text-right font-semibold tabular-nums"><ReviewFactValue fact={{ label, value }} />{['Gas fee', 'Bridge fee', 'Total cost'].includes(label) && <FeeUsd fact={{ value }} />}</span>
  </div>;
}

export function UpdatedQuoteSummary({ changes }: { changes: readonly ChangedReviewFact[] }) {
  // Current terms already lead the review. Keep one notice with an optional
  // comparison, rather than stacking a second full set of amounts below it.
  const visibleChanges = changes.filter((change) => change.label !== 'Transaction route');
  if (!visibleChanges.length) return changes.length
    ? <p className={presentationStyles.quoteUpdateNotice} role="status">Route updated. Check the details before confirming.</p>
    : null;
  return (
    <details className={presentationStyles.quoteUpdate} aria-label="Updated transaction consequences">
      <summary><span role="status">Quote updated · {visibleChanges.length} {visibleChanges.length === 1 ? 'change' : 'changes'}</span><span className={presentationStyles.quoteUpdateAction}>Compare</span></summary>
      <div className="mt-1.5 flex flex-col gap-3">
        {visibleChanges.map((change) => <div key={change.label} className={presentationStyles.quoteChange}>
          <span className="text-mut">{reviewFactLabel(change.label)}</span>
          <span className={presentationStyles.quoteValues}>
            {change.before && <span className="text-mut"><ReviewFactValue fact={{ label: change.label, value: change.before }} display={change.before} /></span>}
            <span>
              {change.before && ' → '}
              {change.after
                ? <ReviewFactValue fact={{ label: change.label, value: change.after }} display={change.after} />
                : 'No longer included'}
            </span>
            {change.after && ['Gas fee', 'Bridge fee', 'Total cost'].includes(change.label) && <FeeUsd fact={{ value: change.after }} />}
          </span>
        </div>)}
      </div>
    </details>
  );
}

export function ActionConsequenceSummary({ facts }: { facts: readonly ReviewFact[] }) {
  if (!facts.length) return null;
  return (
    <section className="mt-3 rounded-2xl bg-[var(--surface-2)] px-4 py-3" aria-label="Action consequences">
      <p className="text-[12px] font-semibold text-mut">What changes</p>
      <div className="mt-1.5 flex flex-col gap-0.5">
        {facts.map((fact) => <SummaryRow key={`${fact.label}-${fact.value}`} label={fact.label} value={fact.value} />)}
      </div>
    </section>
  );
}

export function PositionOutcomeSummary({ facts, newPosition = false }: { facts: readonly PairedPositionFact[]; newPosition?: boolean }) {
  if (!facts.length) return null;
  return (
    <section className={presentationStyles.positionOutcome} data-new-position={newPosition || undefined} aria-label={newPosition ? 'Estimated position' : 'Current and expected position values'}>
      {!newPosition && <div className={presentationStyles.positionOutcomeHeading}><span>Current → estimated</span></div>}
      <dl>{facts.map((fact) => <div key={fact.label}>
        <dt><MetricLabel minimalHelp label={fact.label === 'Debt' ? 'Total debt' : fact.label === 'Loan-to-value' ? 'LTV' : fact.label} definition={reviewHelpDefinition(fact.label)}
          help={reviewTermHelp({ label: fact.label, value: fact.after, title: fact.afterTitle })} /></dt>
        <dd><span className={presentationStyles.positionPair}>
          {!newPosition && <><ReviewFactValue fact={{ label: fact.label, value: fact.before }} /><span aria-hidden="true">→</span></>}<strong><ReviewFactValue fact={{ label: fact.label, value: fact.after }} /></strong>
        </span></dd>
      </div>)}</dl>
    </section>
  );
}

export function ReceiptSummary({ receipts, variant = 'default' }: { receipts: readonly ReceiptPresentation[]; variant?: 'default' | 'outcome' | 'details' }) {
  if (!receipts.length) return null;
  const { movements, nativeValueIsMovement } = receiptMovementLines(receipts);
  const technicalMovements = receipts.flatMap((receipt) => receipt.technicalMovements);
  const showMovementFallback = shouldShowReceiptMovementFallback(receipts);
  if (variant === 'outcome') {
    if (movements.length === 0) return null;
    // Receipt facts, never the earlier quote, lead the completed action.
    const ordered = [...movements].sort((a, b) => Number(b.startsWith('received ')) - Number(a.startsWith('received ')));
    return <section className={presentationStyles.receiptOutcome} aria-label="Verified receipt">
      <dl>{ordered.map((movement, index) => {
        const fact = /^(sent|received) (.+) ([A-Za-z][A-Za-z0-9]*)$/.exec(movement);
        return fact ? <div key={index} data-direction={fact[1]}>
          <dt>{fact[1] === 'received' ? 'Received' : 'Sent'}</dt>
          <dd><TokenIcon symbol={fact[3]} size={24} /><ReviewFactValue fact={{ label: fact[1] === 'received' ? 'Received' : 'Sent', value: `${fact[2]} ${fact[3]}` }} /></dd>
        </div> : <div key={index}><dd className={presentationStyles.receiptCaveat}>{movement}</dd></div>;
      })}</dl>
    </section>;
  }
  return (
    <section className={variant === 'details' ? presentationStyles.receiptDetails : 'mt-4 w-full rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-left'} aria-label={variant === 'details' ? 'Receipt fees and technical details' : 'Verified receipt'}>
      {variant === 'details' && movements.length === 0 && showMovementFallback && <p className="text-[12px] text-mut">No wallet token transfers appear in this receipt. Position changes and native ETH received are not represented by ERC-20 transfer logs.</p>}
      {variant === 'default' && <><p className="text-[13px] font-semibold">Verified receipt</p>
      {movements.map((movement, index) => <p key={`movement-${index}`} className="mt-1.5 text-[13px] first-letter:uppercase">{movement}</p>)}
      {movements.length === 0 && showMovementFallback && <p className="mt-1.5 text-[12px] text-mut">Token movements could not be established from the verified receipt logs.</p>}</>}
      {technicalMovements.length > 0 && <section className="mt-2 text-[12px]" aria-label="Technical movements"><p className="text-mut">Technical movements</p>{technicalMovements.map((movement, index) => <p key={`technical-${index}`} className="mt-1 break-all font-mono text-[11px] text-mut">{movement}</p>)}</section>}
      {receipts.map((receipt, index) => <div key={`fees-${index}`} className="mt-1.5 text-[12px] text-mut">
        {receipt.executionFee && <p>{receipt.feeLabel}: {receipt.executionFee}<AmountUsd amount={receipt.exactFees?.execution ?? ''} symbol="ETH" receipt /></p>}
        {receipt.l1DataFee && <p>Base L1 data fee: {receipt.l1DataFee}<AmountUsd amount={receipt.exactFees?.l1Data ?? ''} symbol="ETH" receipt /></p>}
        {receipt.operatorFee && <p>Base operator fee: {receipt.operatorFee}<AmountUsd amount={receipt.exactFees?.operator ?? ''} symbol="ETH" receipt /></p>}
        {receipt.totalExecutionFee && receipt.totalFeeLabel && <p>{receipt.totalFeeLabel}: {receipt.totalExecutionFee}<AmountUsd amount={receipt.exactFees?.total ?? ''} symbol="ETH" receipt /></p>}
        {receipt.feeCaveat && <p>{receipt.feeCaveat}</p>}
      </div>)}
      {receipts.map((receipt, index) => receipt.nativeValue && !(nativeValueIsMovement && receipt.nativeValueLabel === 'Native value sent')
        && <p key={`native-${index}`} className="mt-1 text-[12px] text-mut">{receipt.nativeValueLabel}: {receipt.nativeValue}{receipt.exactNativeValue && <AmountUsd amount={receipt.exactNativeValue} symbol="ETH" receipt />}</p>)}
    </section>
  );
}

export function TransactionProgressPresentation({
  label,
  status,
  stepResults,
  chainId,
  presentation,
}: {
  label: string;
  status: import('@/lib/fx').PlanStatus;
  stepResults: readonly import('@/lib/fx').TransactionStepResult[];
  chainId: number;
  presentation: { label: string; body: string; className: string; icon: import('react').ReactNode };
}) {
  const submitted = stepResults.filter((step) => Boolean(step.hash));
  if (status !== 'submitted' && status !== 'included' && status !== 'confirming' && status !== 'confirmed' && status !== 'partial' && status !== 'failed' && status !== 'awaiting-user') return null;
  return (
    <section className="flex flex-col gap-2" aria-label={label}>
      <StatusNotice {...presentation} />
      {submitted.map((step) => <TransactionHashLink key={`${step.index}-${step.hash}`} step={step} chainId={chainId} />)}
    </section>
  );
}
