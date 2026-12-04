'use client';

import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertTriangle, Check, Copy, RefreshCw } from 'lucide-react';
import { AppShell, Button, Card, copyText } from '@/components/ui';
import { GroupedAddress } from '@/components/GroupedAddress';
import { MissingValue } from '@/components/MissingValue';
import { ChainIcon } from '@/components/TokenIcon';
import { WalletAvatar } from '@/components/WalletAvatar';
import { haptic } from '@/lib/telegram';
import { usePrivyWallet, useWalletReadyTimeout } from '@/lib/wallet';
import styles from '@/components/UtilitySurfaces.module.css';
import WalletTransferEntry from '@/components/WalletTransferEntry';
import { StickyAction } from '@/components/StickyAction';
import WalletTransferWorkspace from '@/components/WalletTransferWorkspace';

/**
 * Receive screen. The address is read from the selected Privy wallet only;
 * query strings, Telegram user IDs, and server responses never get to choose
 * a deposit destination.
 */
export default function QRPage() {
  return (
    <AppShell>
      <WalletTransferWorkspace mode="receive"><WalletQr /></WalletTransferWorkspace>
    </AppShell>
  );
}

function WalletQr() {
  const walletState = usePrivyWallet();
  const { authenticated } = walletState;
  const ready = walletState.ready && !walletState.restoring;
  const timedOut = useWalletReadyTimeout(ready);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const address = ready && authenticated ? walletState.selectedWallet?.address : undefined;
  const placeholderStatus = timedOut ? 'unavailable' : 'loading';

  if (ready && !address) {
    return <WalletTransferEntry mode="receive" ready={ready} authenticated={authenticated} />;
  }

  const copy = async () => {
    if (!address) return;
    setCopyFailed(false);
    if (await copyText(address)) {
      haptic('success');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      haptic('error');
      setCopyFailed(true);
    }
  };

  return (
    <div className={`${styles.utilityWorkspace} ${styles.qrWorkspace}`}>
      <Card className={styles.receiveCard}>
        <div className={styles.receiveIdentity}>
          {address ? <WalletAvatar address={address} size={36} /> : <span className={`${styles.avatarPlaceholder} skeleton`} data-state={placeholderStatus} aria-hidden="true" />}
          <div className="min-w-0">
            <p className={styles.receiveTitle}>Your wallet address</p>
            <p className={styles.receiveNetworks}>Ethereum and Base</p>
          </div>
          <span className={styles.networkStack} aria-hidden="true">
            <ChainIcon chainId={1} size={24} />
            <ChainIcon chainId={8453} size={24} />
          </span>
        </div>
        <div className={styles.qrTile} data-pending={!address || undefined}>
          {address ? <QRCodeSVG value={address} size={208} level="M" marginSize={4} title="Your wallet address for Ethereum or Base" />
            : <span className={`${styles.qrPlaceholder} skeleton`} data-state={placeholderStatus} role="status"
                aria-label={timedOut ? 'Wallet QR code unavailable' : 'Loading wallet QR code'} />}
        </div>
        <p className={styles.addressValue} title={address ? 'Select this address to copy it manually' : undefined}>
          {address ? <GroupedAddress address={address} align="center" /> : <MissingValue width="xl" status={placeholderStatus}
            label={timedOut ? 'Wallet address unavailable' : 'Loading wallet address'} />}
        </p>
        <StickyAction className={styles.copyDock}><Button disabled={!address && !timedOut} onClick={timedOut && !address ? () => window.location.reload() : copy} className={styles.copyAction} data-copied={copied || undefined}>
          {!address && timedOut ? <RefreshCw aria-hidden="true" /> : copied && address ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span>{!address && timedOut ? 'Reload page' : copied && address ? 'Copied' : 'Copy address'}</span>
        </Button></StickyAction>
        <p className={copyFailed ? styles.copyStatus : 'sr-only'} aria-live="polite">
          {copyFailed ? 'Copy was blocked. Press and hold the address to copy it.' : copied ? 'Address copied to clipboard.' : ''}
        </p>
      </Card>

      <div className={styles.receiveNotice} role="note">
        <AlertTriangle aria-hidden="true" />
        <p><strong>Check the network before sending.</strong> Use Ethereum or Base, then confirm the token is supported on that network.</p>
      </div>
    </div>
  );
}
