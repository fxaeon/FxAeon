'use client';

import type { ReactNode } from 'react';
import { WalletCards } from 'lucide-react';
import ConnectWalletButton from '@/components/ConnectWalletButton';
import { WalletStartupState } from './WalletStartupState';
import { Card } from '@/components/ui';
import { useWalletReadyTimeout } from '@/lib/wallet';

/**
 * Shared no-wallet state for protocol screens.
 *
 * Authentication and wallet selection are separate Privy states: an
 * authenticated account may still need to create or connect a wallet. Keep
 * that distinction visible so users always know which action is next.
 */
export default function WalletConnectCTA({
  ready,
  authenticated,
  body,
  compact = false,
  placeholder,
}: {
  ready: boolean;
  authenticated: boolean;
  body: string;
  compact?: boolean;
  /** The screen's own loading layout while the wallet provider starts; the
   * longer waits include an optional reload action. */
  placeholder?: ReactNode;
}) {
  const timedOut = useWalletReadyTimeout(ready);

  if (!ready) {
    if (timedOut) return <WalletStartupState timedOut />;
    if (placeholder) return <>{placeholder}</>;
    return (
      <div role="status" aria-live="polite">
        <Card className={`${compact ? 'h-16' : 'h-24'} animate-pulse`}>
          <span className="sr-only">Loading wallet state</span>
        </Card>
      </div>
    );
  }

  // A disconnected account only needs the next action. Keep this entry
  // lightweight so routes with their own action rail do not gain a second
  // explanatory card.
  if (!authenticated) {
    return (
      <ConnectWalletButton
        aria-label="Connect wallet"
        className="button button-primary glass-press flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-2.5 text-[13px] font-semibold"
      >
        Connect wallet
      </ConnectWalletButton>
    );
  }

  const title = 'Choose a wallet';
  const action = 'Choose wallet';

  if (compact) {
    return (
      <Card className="wallet-connect-cta wallet-connect-cta-compact flex items-center gap-2.5 rounded-2xl p-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--mint-dim)] text-mint">
          <WalletCards className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold">{title}</p>
          <p className="mt-0.5 truncate text-[11px] text-mut">{body}</p>
        </div>
        <ConnectWalletButton
          aria-label={action}
          className="button button-primary glass-press flex min-h-11 shrink-0 items-center justify-center rounded-xl px-3 text-[11px] font-semibold"
        >
          {action}
        </ConnectWalletButton>
      </Card>
    );
  }

  return (
    <Card className="wallet-connect-cta p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--mint-dim)] text-mint">
          <WalletCards className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">{title}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-mut">{body}</p>
          <ConnectWalletButton
            aria-label={action}
            className="button button-primary glass-press mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold"
          >
            {action}
          </ConnectWalletButton>
        </div>
      </div>
    </Card>
  );
}
