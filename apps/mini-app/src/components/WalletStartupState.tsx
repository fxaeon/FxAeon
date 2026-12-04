'use client';

import FxLogo from '@/components/FxLogo';
import styles from './WalletStartupState.module.css';

/** Identity-independent content shared by the first paint and unresolved wallet. */
export function WalletStartupState({ timedOut = false, label = 'Loading wallet' }: { timedOut?: boolean; label?: string }) {
  const status = timedOut ? 'Wallet unavailable' : label;
  return <div className={styles.stage} data-wallet-startup aria-busy={!timedOut}>
    <div className={styles.status}>
      <p role="status" aria-label={status}>
        <span className={styles.mark} aria-hidden="true"><FxLogo size={48} /></span>
        <span className={styles.caption} aria-hidden="true">
          {timedOut ? <span className={`skeleton ${styles.statusBar}`} data-state="unavailable" /> : 'FxAeon'}
        </span>
        <span className="sr-only">{status}</span>
      </p>
      <div className={styles.recovery}>{timedOut && <button type="button" onClick={() => window.location.reload()}>Reload page</button>}</div>
    </div>
  </div>;
}
