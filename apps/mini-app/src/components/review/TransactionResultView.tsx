'use client';

import type { ReactNode, Ref } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import type { TransactionExecutionResult, TransactionStepResult } from '@/lib/fx';
import type { ReceiptPresentation } from '@/lib/receiptPresentation';
import type { ReviewFact } from '@/lib/fx/reviewFormatting';
import type { transactionCardIdentity } from './transactionCardIdentity';
import { compactTransactionOutcomeModel } from './compactTransactionReceipt';
import { ReviewFactValue } from './ReviewFactValue';
import { InlineAmount } from './AmountUsd';
import { TransactionHero } from './TransactionHero';
import { ReviewTermRow } from './ReviewTermRow';
import { plainAmountLabel, tokenAmountParts } from './transactionAmountPresentation';
import { MissingValue } from '@/components/MissingValue';
import { useTransactionEvidence } from './TransactionEvidenceContext';
import { CompactTransactionFooter, hasCompactConfirmedTransaction } from './CompactTransactionFooter';
import { ReviewViewport } from './ReviewViewport';
import { hasTransactionHash, transactionExplorerUrl, transactionStepProgress } from '@/lib/transactionProgress';
import { Button } from '@/components/ui';
import { readbackMatchesResult, type ConfirmedPositionReadback } from './positionReview';
import { chainName, TransactionHashLink } from '@/components/review/ReviewProgress';
import styles from './ActionReviewPresentation.module.css';
import receiptStyles from './TransactionReceipt.module.css';
import flowStyles from '../FlowWorkspace.module.css';
import { compactResultWarning, resultPresentation as executionResultPresentation } from '@/components/review/executionResult';

type ResultPresentation = ReturnType<typeof executionResultPresentation>;

/** A position the confirmed transaction just opened, from its receipt and its review. */
export type NewPositionView = {
  /** "ETH:long:42", the key its row and page use. */
  key: string;
  market: 'ETH' | 'BTC';
  side: 'long' | 'short';
  positionId: number;
  /** The reviewed target leverage, whose split the ticket showed. */
  targetLeverage: number;
};

/** Readable receipt amounts stay static; the original value remains in the receipt model. */
function ResultAmount({ amount, symbol }: { amount: string; symbol: string }) {
  return <InlineAmount amount={amount} symbol={symbol} token={<ReviewFactValue fact={{ label: 'Receipt amount', value: `${amount} ${symbol}` }} />} />;
}

export function TransactionResultView({
  result,
  presentation,
  refreshing,
  positionAction,
  positionClosed = false,
  positionLabel,
  newPosition,
  receipts,
  reviewedFacts = [],
  confirmedPosition,
  reviewIdentity,
  bridgeTracker,
  nextLabel,
  onNext,
  headingRef,
}: {
  result: TransactionExecutionResult;
  presentation: ResultPresentation;
  refreshing: boolean;
  positionAction: boolean;
  positionClosed?: boolean;
  positionLabel?: string;
  /** Identity verified from the new position's confirmed receipt. */
  newPosition?: NewPositionView;
  receipts: readonly ReceiptPresentation[];
  reviewedFacts?: readonly ReviewFact[];
  reviewedPositionChanges?: readonly { label: string; before: string; after: string }[];
  confirmedPosition?: ConfirmedPositionReadback | null;
  reviewIdentity?: ReturnType<typeof transactionCardIdentity>;
  bridgeTracker?: (completionContent?: (destinationTxHash: string) => ReactNode) => ReactNode;
  /** Also the accessible name, so speech and sight name the same action. */
  nextLabel: string;
  onNext: () => void;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const evidence = useTransactionEvidence();
  const simulated = evidence === 'simulation';
  const confirmedAction = hasCompactConfirmedTransaction(result);
  // An outer confirmed status cannot upgrade missing, reverted, or approval-only proof.
  const safePresentation = result.status === 'confirmed' && !confirmedAction
    ? executionResultPresentation({ ...result, status: result.steps.some(step => step.status === 'confirmed') ? 'partial' : 'failed' }, result.operation === 'buildBridgeTx')
    : presentation;
  const bridge = result.operation === 'buildBridgeTx';
  const provenSuccess = safePresentation.tone === 'success' && confirmedAction;
  const conciseSuccess = provenSuccess && !bridgeTracker && !bridge;
  const outcome = conciseSuccess ? compactTransactionOutcomeModel(result, receipts, reviewedFacts) : null;
  const receiptedSteps = result.steps.filter(step => hasTransactionHash(step) && step.receipt);
  const verifiedReceipts = receipts.filter((receipt, index) => receiptedSteps.length === receipts.length
    && receipt.transactionKind === receiptedSteps[index]?.transaction.kind && transactionStepProgress(receiptedSteps[index]).state === 'confirmed');
  const exactTokenMovements = verifiedReceipts.flatMap(receipt => receipt.exactMovements ?? []);
  // Never reinterpret compact receipt strings (≈ or <) as exact amounts.
  // A native input and ERC-20 output are distinct observed movements.
  // Include each transaction's native send once, but never a bridge fee.
  const exactMovements = [
    ...verifiedReceipts.flatMap(receipt => receipt.exactNativeValue && receipt.nativeValueLabel === 'Native value sent'
      ? [{ direction: 'sent' as const, amount: receipt.exactNativeValue, symbol: 'ETH' }] : []),
    ...exactTokenMovements,
  ];
  const targetLeverage = reviewedFacts.find(fact => fact.label === 'Target leverage');
  const queuedWithdrawal = outcome?.queuedWithdrawal ?? false;
  const positionReadback = readbackMatchesResult(confirmedPosition, result) ? confirmedPosition : null;
  const actionReceipts = receipts.filter(receipt => receipt.transactionKind === 'action');
  const noTransferAdjustment = confirmedAction && result.operation === 'adjustPositionLeverage' && actionReceipts.length > 0
    && actionReceipts.every(receipt => receipt.movements.length === 0 && receipt.technicalMovements.length === 0 && !receipt.nativeValue);
  const additionalMovementDetails = actionReceipts.flatMap(receipt => receipt.technicalMovements);
  const hasAdditionalMovements = Boolean(outcome?.hasTechnicalMovements || outcome?.hasUnresolvedMovements);
  const outcomeTitle = queuedWithdrawal ? 'Withdrawal queued'
    : newPosition ? `${newPosition.market} ${newPosition.side === 'long' ? 'Long' : 'Short'} opened` : safePresentation.title;
  const simulatedTarget = newPosition ? `${newPosition.targetLeverage}×` : targetLeverage?.value;
  // The operation identifies the outcome; the footer and provenance label
  // identify simulation. A reviewed target never becomes achieved leverage.
  const subtitle = simulated ? `Simulation${simulatedTarget ? ` · Target ${simulatedTarget}` : ''} · ${chainName(result.chainId)}`
    : newPosition ? `Position #${newPosition.positionId} · ${chainName(result.chainId)}`
    : positionLabel ? `${positionLabel} · ${chainName(result.chainId)}`
    : queuedWithdrawal ? `fxSAVE · ${chainName(result.chainId)}` : chainName(result.chainId);
  const submitted = result.steps.filter(hasTransactionHash);
  const lastSubmitted = [...submitted].reverse().find(step => step.transaction.kind === 'action') ?? submitted.at(-1);
  const recoveryExplorer = simulated || !lastSubmitted ? null : transactionExplorerUrl(result.chainId, lastSubmitted.hash);
  const earlierSubmitted = submitted.filter(step => step !== lastSubmitted);
  const transactionLinks = earlierSubmitted.length > 0 && <div className="flex w-full flex-col gap-2 text-left">
    {earlierSubmitted.map((step: TransactionStepResult) => hasTransactionHash(step)
      ? <TransactionHashLink key={`${step.index}-${step.hash}`} step={step} chainId={result.chainId} /> : null)}
  </div>;
  const readbackState = positionReadback ? 'verified' : refreshing ? 'refreshing' : 'unavailable';
  const positionTitle = simulated ? 'Simulated position' : 'Position';
  const readbackFacts = positionReadback?.facts ?? ['Collateral', 'Debt', 'Leverage'].map(label => ({ label, value: refreshing ? '—' : 'Unavailable' }));
  const readbackSection = <section className={receiptStyles.position} aria-label="Latest position read" data-position-readback={readbackState}>
    <h4>{positionReadback ? <span role="status">{positionTitle} #{positionReadback.key.split(':')[2]} · updated</span>
      : refreshing ? <MissingValue width="lg" loading label="Position updating" /> : positionTitle}</h4>
    {readbackState === 'unavailable' && <span className="sr-only" role="status" aria-label="Position values unavailable" />}
    <dl>{readbackFacts.map(fact => {
      const parts = tokenAmountParts(fact);
      const token = <ReviewFactValue fact={fact} />;
      return <div key={fact.label}><dt>{fact.label}</dt><dd>{parts
        ? <InlineAmount beside amount={parts.amount} symbol={parts.symbol} token={token} />
        : token}</dd></div>;
    })}</dl>
  </section>;
  const recoveryWarning = compactResultWarning(safePresentation);
  const receiptLegs = outcome?.rows.map(row => ({ label: row.direction === 'sent' ? 'Sent' : 'Received', value: `${row.amount} ${row.symbol}` })) ?? [];
  return (
    <ReviewViewport phase="result">
      <div data-review-scroll className={styles.reviewScrollBody} role="region" aria-label="Transaction result" tabIndex={0}>
        <div className={`${styles.result} ${conciseSuccess ? styles.resultSuccess : ''}`}>
          {conciseSuccess && outcome && <>
            {/* Only observed amounts are named as receipt amounts; a receipt without readable transfers claims none. */}
            <TransactionHero tone="success" title={outcomeTitle} headingRef={headingRef} headingLabel={simulated ? `Simulated result: ${outcomeTitle}` : undefined}
              legs={receiptLegs} lead={Math.max(0, receiptLegs.findIndex(leg => leg.label === 'Received'))}
              labels={Object.fromEntries(outcome.rows.map(row => [row.direction === 'sent' ? 'Sent' : 'Received', row.label]))}
              tokens={receiptLegs.length ? undefined : reviewIdentity?.symbol ? [{ symbol: reviewIdentity.symbol }] : []} caption={subtitle}
              ariaLabel={receiptLegs.length ? simulated ? 'Simulated token movements' : 'Confirmed transaction amounts' : undefined}
              provenance={receiptLegs.length ? simulated ? 'simulation' : 'receipt' : undefined} />
            <div className={receiptStyles.panel}>
            {queuedWithdrawal && <dl className={styles.resultPositionStatus}><dt>Claim status</dt><dd>Check live status</dd></dl>}
            {!outcome.rows.length && !queuedWithdrawal && <dl className={styles.resultPositionStatus}><dt>{noTransferAdjustment ? 'Token transfers' : 'Token amounts'}</dt><dd>{noTransferAdjustment ? 'None' : <MissingValue width="md" status="unavailable" announce={false} label="Token amounts unavailable" />}</dd></dl>}
            {hasAdditionalMovements && <dl className={styles.resultPositionStatus}><dt>Additional movements</dt><dd>{additionalMovementDetails.length > 0 ? 'See receipt details' : <MissingValue width="md" status="unavailable" label="Additional movement details unavailable" />}</dd></dl>}
            {queuedWithdrawal && <dl className={styles.resultPositionStatus} role="status"><dt>Payout</dt><dd>After cooldown</dd></dl>}
            {refreshing && !positionAction && <span className="sr-only" role="status">Refreshing balances</span>}
            {positionAction && !positionClosed && readbackSection}
            <CompactTransactionFooter result={result} receipts={receipts} embedded />
            </div>
          </>}
          {bridgeTracker?.(provenSuccess ? destinationTxHash => (
            <CompactTransactionFooter result={result} receipts={receipts} embedded={!simulated}
              destinationReceipt={{ chainId: result.chainId === 1 ? 8453 : 1, hash: destinationTxHash }} />
          ) : undefined)}
          {!bridgeTracker && !conciseSuccess && <section className={styles.resultRecovery} aria-label="Transaction status">
            <TransactionHero tone={safePresentation.tone === 'danger' ? 'danger' : safePresentation.tone === 'success' ? 'success' : 'warning'}
              title={safePresentation.title} headingRef={headingRef} caption={reviewIdentity?.name && recoveryWarning ? <><span>{reviewIdentity.name}</span> · <span>{recoveryWarning}</span></> : reviewIdentity?.name ?? recoveryWarning} legs={[]} tokens={reviewIdentity?.symbol ? [{ symbol: reviewIdentity.symbol }] : []} />
            {lastSubmitted && <p className={styles.resultStatusLinks}><span>{simulated ? 'Simulation submitted' : lastSubmitted.transaction.kind === 'approval' ? 'Approval submitted' : 'Transaction submitted'}</span>{recoveryExplorer
              ? <a href={recoveryExplorer} target="_blank" rel="noopener noreferrer">View on explorer <ArrowUpRight size={13} aria-hidden="true" /></a>
              : simulated ? <span>No on-chain link</span> : <MissingValue width="sm" status="unavailable" label="Explorer unavailable" />}</p>}
          </section>}
          {!bridgeTracker && !bridge && !conciseSuccess && <div className={styles.recoveryRows}>
            {exactMovements.length > 0 && <section className={styles.resultStats} aria-label={simulated ? 'Earlier simulated steps' : 'Already confirmed movements'} data-amount-provenance={simulated ? 'simulation' : 'receipt'}>
              <p className={styles.resultStatNote}>{simulated ? 'Earlier simulated steps' : 'Already confirmed · earlier steps only'}</p>
              <dl>{exactMovements.map((movement, index) => <div className={styles.resultStatRow} key={`${movement.direction}-${movement.symbol}-${index}`}><dt>{movement.direction === 'sent' ? 'Already sent' : 'Already received'}</dt><dd><ResultAmount amount={movement.amount} symbol={movement.symbol} /></dd></div>)}</dl>
            </section>}
            {/* The action is named in the caption above; each amount here is labelled by its role, so a borrow's collateral never reads as the borrow. */}
            {reviewIdentity && (reviewIdentity.amount || reviewIdentity.value) && <section aria-label="Transaction summary" data-amount-provenance="review">
              {reviewIdentity.amount ? <ReviewTermRow fact={reviewIdentity.amount} displayLabel={reviewIdentity.amountLabel ?? plainAmountLabel(reviewIdentity.amount.label)} />
                : <div className={styles.recoveryIdentity}><span>{reviewIdentity.amountLabel ?? reviewIdentity.name}</span><strong><ReviewFactValue fact={{ label: reviewIdentity.amountLabel ?? reviewIdentity.name, value: reviewIdentity.value! }} /></strong></div>}
            </section>}
          </div>}
          {!bridgeTracker && !conciseSuccess && transactionLinks && <section className={styles.receiptLinks} aria-label="Transaction receipts">{transactionLinks}</section>}
          {!bridgeTracker && conciseSuccess && additionalMovementDetails.length > 0 && <details className={styles.resultDetails}>
            <summary>Receipt details <ChevronDown aria-hidden="true" className="h-4 w-4 disclosure-chevron" /></summary>
            {additionalMovementDetails.map((movement, index) => <p key={index}>{movement}</p>)}
          </details>}
        </div>
      </div>
      <div data-review-actions className={`${flowStyles.reviewInlineActions} ${styles.actions}`}>
        <Button variant="primary" className={flowStyles.primaryAction} onClick={onNext}>{nextLabel}</Button>
      </div>
    </ReviewViewport>
  );
}
