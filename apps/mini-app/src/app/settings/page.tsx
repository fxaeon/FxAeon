'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { History, SlidersHorizontal } from 'lucide-react';
import { AppShell } from '@/components/ui';
import { WalletOptionsSkeleton } from '@/components/WalletOptionsSkeleton';
import { AccountSummary, SessionControl } from '@/components/AccountControls';
import { ActionRow, Disclosure, PageHeading } from '@/components/ProductUI';
import { usePrivyWallet } from '@/lib/wallet';
import styles from '@/components/SettingsWorkspace.module.css';
import { AccountWorkspace } from '@/components/ProductLayout';

const WalletSection = dynamic(() => import('@/components/WalletSection'), { ssr: false, loading: () => <WalletOptionsSkeleton /> });

/** Wallet management lives here; transaction preferences open directly from each action form and More. */
export default function SettingsPage() {
  const wallet = usePrivyWallet();
  const [walletChoicesExpanded, setWalletChoicesExpanded] = useState(Boolean(wallet.selectionRequired));
  useEffect(() => { if (wallet.selectionRequired) setWalletChoicesExpanded(true); }, [wallet.selectionRequired]);

  return <AppShell>
    <AccountWorkspace className={styles.workspace + ' ' + styles.settingsWorkspace}>
      <PageHeading title="Wallet & account" backHref="/more" visible />
      <section className={styles.section} aria-label="Wallet">
        <AccountSummary />
        {(!wallet.ready || wallet.restoring || wallet.authenticated) && <div className={styles.walletManagement}>
          <Disclosure title={wallet.selectionRequired ? 'Choose wallet' : 'Change wallet'} defaultOpen={walletChoicesExpanded}>
            <WalletSection />
          </Disclosure>
        </div>}
        <nav className={styles.accountLinks} aria-label="Account navigation">
          <ActionRow icon={History} title="History" href="/history" />
          <ActionRow icon={SlidersHorizontal} title="Transaction settings" href="/more?panel=transaction" />
        </nav>
      </section>
      <div className={styles.disconnect}><SessionControl /></div>
    </AccountWorkspace>
  </AppShell>;
}
