import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { PageHeading } from '@/components/ProductUI';
import styles from './WalletTransferEntry.module.css';

export default function WalletTransferWorkspace({ mode, children }: { mode: 'send' | 'receive'; children: ReactNode }) {
  const sending = mode === 'send';
  return <div className={styles.workspace} data-transfer-workspace={mode}>
    <PageHeading title={sending ? 'Send' : 'Receive'} backHref="/more" visible action={
      <Link href={sending ? '/qr' : '/send'} className={styles.otherTransfer}>
        {sending ? <ArrowDownLeft size={16} aria-hidden="true" /> : <ArrowUpRight size={16} aria-hidden="true" />}
        {sending ? 'Receive' : 'Send'}
      </Link>
    } />
    {children}
  </div>;
}
