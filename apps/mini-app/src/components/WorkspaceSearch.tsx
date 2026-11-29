'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useOverlayDialog } from '@/lib/useOverlayDialog';
import { TABS } from './WorkspaceNavigation';
import styles from './WorkspaceSearch.module.css';

const topics: Record<string, string> = {
  '/': 'balances assets holdings positions',
  '/trade': 'long short leverage ETH BTC wstETH WBTC',
  '/earn': 'savings yield deposit withdraw fxSAVE',
  '/borrow': 'collateral repay mint debt fxUSD',
  '/move': 'bridge fxUSD Ethereum Base',
};
const utilityPages = [
  { href: '/history', label: 'History', terms: 'activity transactions receipts' },
  { href: '/settings', label: 'Wallet & account', terms: 'settings preferences' },
  { href: '/docs', label: 'FxAeon docs', terms: 'documentation guides help' },
];

export function WorkspaceSearch({ fromMenu = false }: { fromMenu?: boolean }) {
  const t = useT();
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
  const results = [...TABS.map(({ href, labelKey }) => ({ href, label: t(labelKey), terms: topics[href] })), ...utilityPages]
    .filter(({ label, terms }) => words.every(word => (label + ' ' + terms).toLowerCase().includes(word)));

  return <>
    <button type="button" ref={trigger} className={fromMenu ? styles.menuTrigger : 'desktop-utility'} aria-label="Search workspace" aria-haspopup="dialog"
      aria-keyshortcuts="Control+k Meta+k" title="Search workspace" onClick={show}><Search size={20} aria-hidden="true" />{fromMenu && <strong>Search workspace</strong>}</button>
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
        <div className={styles.entry}>
          <Search size={19} aria-hidden="true" />
          <input ref={input} aria-label="Search workspace" placeholder="Asset, market or action" autoComplete="off" spellCheck={false}
            value={query} onChange={event => setQuery(event.target.value)} />
          <button type="button" aria-label="Close search" onClick={() => setOpen(false)}><X size={18} aria-hidden="true" /></button>
        </div>
        <div className={styles.results}>
          {results.map(({ href, label }) => <Link key={href} href={href} prefetch={false}>{label}<ArrowUpRight size={16} aria-hidden="true" /></Link>)}
          {!results.length && <p role="status">No matching pages</p>}
        </div>
      </div>
    </div>, document.body)}
  </>;
}
