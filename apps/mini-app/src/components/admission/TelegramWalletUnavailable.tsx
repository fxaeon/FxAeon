'use client';

import { ArrowUpRight } from 'lucide-react';
import FxLogo from '@/components/FxLogo';
import { openExternalLink } from '@/lib/telegram';
import styles from '@/app/login/Login.module.css';

/** Disabled Telegram configuration never falls through to another signer. */
export default function TelegramWalletUnavailable() {
  const href = 'https://fxaeon.com/';
  return <main className={`${styles.screen} utility-stage`}>
    <header className={styles.header}>
      <FxLogo size={32} />
      <h1>Open FxAeon in your browser</h1>
    </header>
    <p className={styles.lead}>Telegram wallet access is unavailable. Connect a wallet in your browser to continue.</p>
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="button button-primary glass-press flex min-h-[52px] w-full items-center justify-center gap-2 px-4 py-3 font-semibold"
      onClick={event => {
        if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && openExternalLink(href)) event.preventDefault();
      }}>Continue in browser <ArrowUpRight aria-hidden="true" /></a>
  </main>;
}
