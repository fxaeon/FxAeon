'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { BookOpen, ChevronRight, Clock3, Home, Search, SlidersHorizontal, Wallet, X, type LucideIcon } from 'lucide-react';
import TokenIcon from './TokenIcon';
import { useOverlayDialog } from '@/lib/useOverlayDialog';
import styles from './WorkspaceSearch.module.css';

type Destination = { href: string; label: string; detail: string; terms: string } & (
  { token: string; icon?: never } | { icon: LucideIcon; token?: never }
);

const destinations: Destination[] = [
  { href: '/earn', label: 'Earn', detail: 'fxSAVE vault', terms: 'deposit withdraw savings yield', token: 'fxSAVE' },
  { href: '/trade?market=ETH', label: 'Trade ETH', detail: 'Leveraged market', terms: 'ethereum long short leverage', token: 'ETH' },
  { href: '/trade?market=BTC', label: 'Trade BTC', detail: 'Leveraged market', terms: 'bitcoin long short leverage', token: 'WBTC' },
  ...['ETH', 'wstETH', 'WBTC'].map(token => ({
    href: `/borrow?collateral=${token}`, label: 'Borrow fxUSD', detail: `${token} collateral`,
    terms: `loan debt repay mint ${token === 'WBTC' ? 'bitcoin' : 'ethereum'}`, token,
  })),
  ...['fxUSD', 'fxSAVE'].map(token => ({
    href: `/move?token=${token}`, label: `Bridge ${token}`, detail: 'Ethereum ↔ Base', terms: 'move transfer networks', token,
  })),
  { href: '/settings', label: 'Wallet & account', detail: 'Wallet preferences', terms: 'profile settings', icon: Wallet },
  { href: '/', label: 'Portfolio', detail: 'Token balances', terms: 'wallet assets holdings positions', icon: Home },
  { href: '/history', label: 'Activity', detail: 'Wallet history', terms: 'transactions receipts', icon: Clock3 },
  { href: '/more#transaction-settings', label: 'Transaction settings', detail: 'Maximum slippage', terms: 'trade preferences fees', icon: SlidersHorizontal },
  { href: '/docs', label: 'FxAeon docs', detail: 'Guides and protocol resources', terms: 'documentation audits help', icon: BookOpen },
];

export function WorkspaceSearch({ fromMenu = false, onNavigate }: { fromMenu?: boolean; onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useOverlayDialog<HTMLDivElement>({ open, onClose: () => setOpen(false), triggerRef: trigger, initialFocusRef: input });
  function show() {
    setQuery('');
    setOpen(true);
  }
  useEffect(() => {
    if (fromMenu) return;
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey ||
          !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      if (!trigger.current?.getClientRects().length || document.querySelector('[aria-modal="true"], dialog[open]')) return;
      event.preventDefault();
      show();
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [fromMenu]);
  useEffect(() => {
    if (!open || fromMenu) return;
    const desktop = window.matchMedia('(min-width: 840px)');
    function onResize() {
      if (desktop.matches) return;
      setOpen(false);
      requestAnimationFrame(() => document.getElementById('main-content')?.focus({ preventScroll: true }));
    }
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, [open, fromMenu]);
  const words = query.toLowerCase().trim().split(/\s+/);
  const results = destinations.filter(({ label, detail, terms }) =>
    words.every(word => `${label} ${detail} ${terms}`.toLowerCase().includes(word)));

  return <>
    <button type="button" ref={trigger} className={fromMenu ? styles.menuTrigger : 'desktop-utility'} aria-label="Search workspace" aria-haspopup="dialog"
      aria-keyshortcuts="Control+k Meta+k" title="Search workspace" onClick={show}><Search size={20} aria-hidden="true" />{fromMenu && <><strong>Search workspace</strong><ChevronRight size={16} aria-hidden="true" /></>}</button>
    {open && createPortal(<div className={styles.backdrop} onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <div ref={panel} className={styles.panel} role="dialog" aria-modal="true" aria-label="Search workspace" onKeyDown={event => {
        const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>('a[href]'));
        const current = links.indexOf(document.activeElement as HTMLAnchorElement);
        if (event.target === input.current && event.key === 'Enter' && links.length) {
          event.preventDefault();
          links[0].click();
        } else if (links.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault();
          if (event.key === 'ArrowDown') links[(current + 1) % links.length].focus();
          else if (current === 0) input.current?.focus();
          else links[current < 0 ? links.length - 1 : current - 1].focus();
        }
      }}>
        <header className={styles.heading}><h2>Search workspace</h2>
          <button type="button" aria-label="Close search" onClick={() => setOpen(false)}><X size={18} aria-hidden="true" /></button>
        </header>
        <div className={styles.entry}>
          <Search size={19} aria-hidden="true" />
          <input ref={input} aria-label="Search workspace" placeholder="Asset, market or action" autoComplete="off" spellCheck={false}
            value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        <div className={styles.results}>
          {results.map(({ href, label, detail, token, icon: Icon }) => <Link key={href} href={href} prefetch={false}
            onClick={event => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { setOpen(false); onNavigate?.(); } }}>
            <span className={styles.mark} aria-hidden="true">{Icon ? <Icon size={21} /> : <TokenIcon symbol={token} size={30} />}</span>
            <span className={styles.description}><strong>{label}</strong><small>{detail}</small></span>
          </Link>)}
          {!results.length && <p>No results. Try an asset or product name.</p>}
          <span role="status" className="sr-only">{results.length} {results.length === 1 ? 'destination' : 'destinations'}</span>
        </div>
      </div>
    </div>, document.body)}
  </>;
}
