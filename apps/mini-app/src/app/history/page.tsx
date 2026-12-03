'use client';

import { useLayoutEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { enterHistory } from '@/lib/historyReturn';
import { History } from 'lucide-react';
import { AppShell } from '@/components/ui';
import WalletActivity, { HistoryFeedSkeleton } from '@/components/WalletActivity';
import WalletConnectCTA from '@/components/WalletConnectCTA';
import ConnectWalletButton from '@/components/ConnectWalletButton';
import { PageHeading } from '@/components/ProductUI';
import { providerFallbackOnScreen } from '@/components/ProviderLoadingState';
import { usePrivyWallet } from '@/lib/wallet';
import type { Address } from 'viem';
import styles from '@/app/AccountWorkspace.module.css';
import presentation from './History.module.css';

/** Canonical wallet-scoped journal route. While the wallet starts, the feed's
 * own skeleton holds the filters and rows the loaded history fills. */
export default function HistoryPage() {
  const wallet = usePrivyWallet();
  const ready = wallet.ready && !wallet.restoring;
  const router = useRouter();
  const [origin, setOrigin] = useState<ReturnType<typeof enterHistory>>(null);
  useLayoutEffect(() => { setOrigin(enterHistory()); }, []);
  // When the first-paint outline already drew this feed, take its place without fading in again.
  const [continued] = useState(providerFallbackOnScreen);
  return (
    <AppShell>
      <div className={presentation.workspace}>
      <PageHeading title="History" backHref={origin?.path ?? '/more'} backLabel={origin ? 'Go back' : 'More'}
        onBack={origin ? () => router.back() : undefined} visible />
      <div className={`${styles.workspace} ${styles.activitySection} ${styles.activityCompactWorkspace}`} data-history-route-content data-continued={continued || undefined}>
        {ready && !wallet.authenticated ? <section className={presentation.connectState}>
          <div>
            <h2><History size={20} aria-hidden="true" />Wallet activity</h2>
            <p>Connect your wallet to see your trades, transfers and vault activity.</p>
          </div>
          <div><ConnectWalletButton className="button button-primary">Connect wallet</ConnectWalletButton></div>
        </section> : !ready || !wallet.address ? (
          <WalletConnectCTA compact ready={ready} authenticated={wallet.authenticated} body="Choose a wallet to see its activity." placeholder={<HistoryFeedSkeleton />} />
        ) : (
          <WalletActivity walletAddress={wallet.address as Address} />
        )}
      </div>
      </div>
    </AppShell>
  );
}
