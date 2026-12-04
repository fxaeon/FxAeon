'use client';
import type { PairedPositionFact } from './actionReviewModel';
import type { ReviewFact } from '@/lib/fx/reviewFormatting';
import { ReviewFactValue } from './ReviewFactValue';
import styles from './ActionReviewPresentation.module.css';

/** Position consequences are not wallet transfers. Show the reviewed target, never invented cash legs. */
export function LeverageChangeSummary({ facts, changes = [], receipt = false }: {
  facts: readonly ReviewFact[];
  changes?: readonly PairedPositionFact[];
  receipt?: boolean;
}) {
  const target = facts.find(fact => fact.label === 'Target leverage');
  if (!target && !changes.length) return null;
  return <section className={styles.leverageSummary} aria-label="Reviewed leverage change">
    {target && <><span className={styles.flowLabel}>{receipt ? 'Reviewed target leverage' : 'Target leverage'}</span><strong className={styles.leverageTarget}><ReviewFactValue fact={target} /></strong></>}
    {changes.length > 0 && <><p className={styles.flowLabel}>Current → estimated</p><dl>{changes.map(change => <div key={change.label}><dt>{change.label}</dt><dd className={styles.leveragePair}><ReviewFactValue fact={{ label: change.label, value: change.before }} /><span aria-hidden="true">→</span><ReviewFactValue fact={{ label: change.label, value: change.after }} /></dd></div>)}</dl></>}

  </section>;
}
