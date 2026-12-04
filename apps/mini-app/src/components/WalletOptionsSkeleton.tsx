import { Wallet } from 'lucide-react';
import { MissingValue } from './MissingValue';
import styles from './WalletSection.module.css';

export function WalletOptionsSkeleton({ stalled = false }: { stalled?: boolean }) {
  const status = stalled ? 'unavailable' : 'loading';
  return <div className={styles.panel} data-wallet-options role="status"
    aria-label={stalled ? 'Wallet options unavailable' : 'Loading wallet options'}>
    <div className={styles.actionRow} aria-hidden="true">
      <span className={styles.icon}><Wallet size={18} /></span>
      <span className={styles.copy}><strong><MissingValue width="xl" status={status} /></strong></span>
      <span className={`${styles.actionButton} ${styles.pendingButton}`}><MissingValue width="md" status={status} /></span>
    </div>
  </div>;
}
