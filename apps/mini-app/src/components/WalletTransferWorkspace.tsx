import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { PageHeading } from '@/components/ProductUI';
import styles from './WalletTransferEntry.module.css';

export default function WalletTransferWorkspace({ mode, tools, children }: {
  mode: 'send' | 'receive';
  tools?: ReactNode;
  children: ReactNode;
}) {
  const sending = mode === 'send';
  return <div className={styles.workspace} data-transfer-workspace={mode}>
    <PageHeading title={sending ? 'Send' : 'Receive'} backHref="/more" visible action={
      <div className={styles.actions}>
        {tools}
        <Link href={sending ? '/qr' : '/send'} className={styles.otherTransfer}>
          {sending ? <ArrowDownLeft size={16} aria-hidden="true" /> : <ArrowUpRight size={16} aria-hidden="true" />}
          <span>{sending ? 'Receive' : 'Send'}</span>
        </Link>
      </div>
    } />
    {children}
  </div>;
}
