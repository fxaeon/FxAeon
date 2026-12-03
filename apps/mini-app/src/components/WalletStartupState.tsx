'use client';

import FxLogo from '@/components/FxLogo';
import styles from './WalletStartupState.module.css';

/** Identity-independent content shared by the first paint and unresolved wallet. */
export function WalletStartupState({ timedOut = false, label = 'Loading wallet' }: { timedOut?: boolean; label?: string }) {
  return <div className={styles.stage} data-wallet-startup aria-busy="true">
    <div className={styles.status}>
      <p role="status" aria-label={label}>
        <span className={styles.mark} aria-hidden="true"><FxLogo size={48} /></span>
        <span>{label}…</span>
      </p>
      {timedOut && <button type="button" onClick={() => window.location.reload()}>Reload page</button>}
    </div>
  </div>;
}
