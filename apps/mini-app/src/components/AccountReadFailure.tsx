import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import styles from './AccountReadFailure.module.css';

/** Reuse the pending row geometry when a read settles without data. */
export function AccountReadFailure({ label, children, onRetry, retrying, retryLabel = 'Retry' }: {
  label: string; children: ReactNode; onRetry?: () => void; retrying?: boolean; retryLabel?: string;
}) {
  return <div className={styles.frame}>
    <div role="status" aria-label={label} className={styles.placeholder}>
      <div aria-hidden="true">{children}</div>
    </div>
    {onRetry && <button type="button" className={styles.retry} onClick={onRetry} disabled={retrying} aria-busy={retrying || undefined}>
      <RefreshCw size={15} aria-hidden="true" />
      {retryLabel}
    </button>}
  </div>;
}
