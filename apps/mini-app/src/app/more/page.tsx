'use client';

import { BookOpen, History, MessageCircleQuestionMark, Wallet } from 'lucide-react';
import { WorkspaceSearch } from '@/components/WorkspaceSearch';
import { AppShell } from '@/components/ui';
import { ActionRow, PageHeading } from '@/components/ProductUI';
import { TransactionSettings } from '@/components/TransactionSettings';
import styles from './More.module.css';
import { AccountWorkspace } from '@/components/ProductLayout';

/** Stable destinations, whether or not a wallet is connected. */
export default function MorePage() {
  return <AppShell>
    <AccountWorkspace className={styles.workspace}>
      <PageHeading title="More" visible />
      <div className={styles.directory} data-utility-directory>
      <WorkspaceSearch fromMenu />
        <section className={styles.group} aria-labelledby="more-account">
          <h2 id="more-account">Account</h2>
          <div className={styles.links}>
            <ActionRow icon={Wallet} title="Wallet & account" href="/settings" />
            <ActionRow icon={History} title="History" href="/history" />
            <div id="transaction-settings"><TransactionSettings slippage presentation="row" /></div>
          </div>
        </section>
        <section className={styles.group} aria-labelledby="more-resources">
          <h2 id="more-resources">Resources</h2>
          <div className={styles.links}>
            <ActionRow icon={BookOpen} title="FxAeon docs" href="/docs" />
            <ActionRow icon={BookOpen} title="Protocol docs" href="https://fxprotocol.gitbook.io/fx-docs" external />
            <ActionRow icon={MessageCircleQuestionMark} title="Feedback & reports" href="mailto:support@fxaeon.com" />
          </div>
        </section>
      </div>
    </AccountWorkspace>
  </AppShell>;
}
