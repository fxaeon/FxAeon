'use client';

import { useId } from 'react';
import { BookOpen, History, MessageCircleQuestionMark, Wallet } from 'lucide-react';
import { ActionRow, PageHeading } from '@/components/ProductUI';
import { AccountWorkspace } from '@/components/ProductLayout';
import { TransactionSettings } from '@/components/TransactionSettings';
import styles from '@/app/more/More.module.css';
import { WorkspaceSearch } from './WorkspaceSearch';

export default function WorkspaceDirectory({ standalone = false, openSettings = false, onNavigate }: {
  standalone?: boolean; openSettings?: boolean; onNavigate?: () => void;
} = {}) {
  const id = useId();
  return <AccountWorkspace className={styles.workspace} data-standalone={standalone || undefined}>
    <div className={styles.directory} data-utility-directory>
      <div className={styles.tools}>
        {standalone && <PageHeading title="More" visible />}
        <WorkspaceSearch fromMenu onNavigate={onNavigate} />
      </div>
      <section className={styles.group} aria-labelledby={`${id}-account`}>
        <h2 id={`${id}-account`}>Account</h2>
        <div className={styles.links}>
          <ActionRow icon={Wallet} title="Wallet & account" href="/settings" />
          <ActionRow icon={History} title="History" href="/history" />
          <TransactionSettings slippage presentation="row" requested={openSettings} />
        </div>
      </section>
      <section className={styles.group} aria-labelledby={`${id}-resources`}>
        <h2 id={`${id}-resources`}>Resources</h2>
        <div className={styles.links}>
          <ActionRow icon={BookOpen} title="FxAeon docs" href="/docs" />
          <ActionRow icon={BookOpen} title="Protocol docs" href="https://fxprotocol.gitbook.io/fx-docs" external />
          <ActionRow icon={MessageCircleQuestionMark} title="Feedback & reports" href="mailto:support@fxaeon.com" />
        </div>
      </section>
    </div>
  </AccountWorkspace>;
}
