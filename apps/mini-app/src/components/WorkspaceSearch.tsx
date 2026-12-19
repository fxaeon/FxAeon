'use client';

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { ArrowUpRight, BookOpen, ChevronRight, Clock3, Home, Layers2, QrCode, Search, SlidersHorizontal, Wallet, X, type LucideIcon } from 'lucide-react';
import TokenIcon from './TokenIcon';
import { useOverlayDialog } from '@/lib/useOverlayDialog';
import styles from './WorkspaceSearch.module.css';

type Destination = { href: string; label: string; detail: string; terms: string; qualifier?: string } & (
  { token: string; icon?: never } | { icon: LucideIcon; token?: never }
);

const destinations: Destination[] = [
  { href: '/earn', label: 'Earn', detail: 'fxSAVE vault', qualifier: 'fxSAVE', terms: 'deposit withdraw savings yield', token: 'fxSAVE' },
  { href: '/trade?market=ETH', label: 'Trade ETH', detail: 'Leveraged market', terms: 'ethereum long short leverage', token: 'ETH' },
  { href: '/trade?market=BTC', label: 'Trade BTC', detail: 'Leveraged market', terms: 'bitcoin long short leverage', token: 'WBTC' },
  ...['ETH', 'wstETH', 'WBTC'].map(token => ({
    href: `/borrow?collateral=${token}`, label: 'Borrow fxUSD', detail: token === 'ETH' ? 'ETH deposit for wstETH collateral' : `${token} collateral`,
    terms: `loan debt repay mint ${token === 'WBTC' ? 'bitcoin' : 'ethereum'}`, token, qualifier: token,
  })),
  ...['fxUSD', 'fxSAVE'].map(token => ({
    href: `/move?token=${token}`, label: `Bridge ${token}`, detail: 'Ethereum ↔ Base', qualifier: 'Ethereum ↔ Base', terms: 'move transfer networks', token,
  })),
  { href: '/settings', label: 'Wallet & account', detail: 'Wallet connection and account settings', terms: 'profile settings', icon: Wallet },
  { href: '/', label: 'Portfolio', detail: 'Token balances', terms: 'wallet assets holdings', icon: Home },
  { href: '/positions', label: 'Positions', detail: 'Collateral and debt', terms: 'open manage loans', icon: Layers2 },
  { href: '/send', label: 'Send', detail: 'Wallet transfer', terms: 'withdraw tokens recipient payment', icon: ArrowUpRight },
  { href: '/qr', label: 'Receive', detail: 'Wallet address', terms: 'qr code copy deposit', icon: QrCode },
  { href: '/history', label: 'History', detail: 'Wallet activity', terms: 'transactions receipts', icon: Clock3 },
  { href: '/more?panel=transaction', label: 'Transaction settings', detail: 'Maximum slippage', terms: 'trade preferences fees gas speed tolerance', icon: SlidersHorizontal },
  { href: '/docs', label: 'FxAeon docs', detail: 'Guides and protocol resources', terms: 'documentation audits help', icon: BookOpen },
];

const searchIndex = destinations.map(item => ({
  item,
  text: `${item.label} ${item.detail} ${item.terms}`.toLowerCase(),
}));

const SearchOption = memo(function SearchOption({ item, id, selected, onSelect }: {
  item: Destination; id: string; selected: boolean; onSelect: () => void;
}) {
  const { href, label, detail, token, icon: Icon, qualifier } = item;
  return <Link href={href} prefetch={false} id={id} role="option" tabIndex={-1}
    aria-label={`${label} ${detail}`} aria-selected={selected}
    onClick={event => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onSelect(); }}>
    <span className={styles.mark} aria-hidden="true">{Icon ? <Icon size={19} /> : <TokenIcon symbol={token} size={24} />}</span>
    <strong>{label}</strong>
    {qualifier && <small>{qualifier}</small>}
  </Link>;
});

export function WorkspaceSearch({ fromMenu = false, onNavigate }: { fromMenu?: boolean; onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useOverlayDialog<HTMLDivElement>({ open, onClose: () => setOpen(false), triggerRef: trigger, initialFocusRef: input });
  function show() {
    setQuery('');
    setActive(-1);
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
  const results = useMemo(() => {
    if (!open || !query.trim()) return searchIndex;
    const words = query.toLowerCase().trim().split(/\s+/);
    return searchIndex.filter(({ text }) => words.every(word => text.includes(word)));
  }, [open, query]);
  const selectDestination = useCallback(() => {
    setOpen(false);
    onNavigate?.();
  }, [onNavigate]);

  return <>
    <button type="button" ref={trigger} data-history-opener={fromMenu ? 'directory-search' : 'search'} className={fromMenu ? styles.menuTrigger : 'desktop-utility'} aria-label="Search" aria-haspopup="dialog"
      aria-keyshortcuts="Control+k Meta+k" title="Search" onClick={show}><Search size={20} aria-hidden="true" />{fromMenu && <><strong>Search</strong><ChevronRight size={16} aria-hidden="true" /></>}</button>
    {open && createPortal(<div className={styles.backdrop} onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <div ref={panel} className={styles.panel} role="dialog" aria-modal="true" aria-label="Search">
        <header className={styles.entry}>
          <Search size={19} aria-hidden="true" />
          <input ref={input} role="combobox" aria-label="Search" aria-autocomplete="list" aria-expanded="true"
            aria-controls={listId} aria-activedescendant={results[active] ? `${listId}-${active}` : undefined} placeholder="Asset, market or action" autoComplete="off" spellCheck={false}
            value={query} onChange={event => {
              setQuery(event.target.value);
              setActive(event.target.value.trim() ? 0 : -1);
              list.current?.scrollTo({ top: 0 });
            }} onKeyDown={event => {
              if (!results.length || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                const option = list.current?.children[Math.max(0, active)];
                if (option instanceof HTMLAnchorElement) option.click();
                return;
              }
              const last = results.length - 1;
              let next: number;
              if (event.key === 'ArrowDown') next = Math.min(active + 1, last);
              else if (event.key === 'ArrowUp') next = active < 0 ? last : Math.max(0, active - 1);
              else if (!query && event.key === 'Home') next = 0;
              else if (!query && event.key === 'End') next = last;
              else return;
              event.preventDefault();
              setActive(next);
              list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
            }} />
          <button type="button" aria-label="Close search" onClick={() => setOpen(false)}><X size={18} aria-hidden="true" /></button>
        </header>
        <div ref={list} id={listId} role="listbox" aria-label="Destinations" className={styles.results}>
          {results.map(({ item }, index) => <SearchOption key={item.href} item={item} id={`${listId}-${index}`}
            selected={active === index} onSelect={selectDestination} />)}
        </div>
        {!results.length && <div className={styles.empty}>No results
          <button type="button" onClick={() => { show(); input.current?.focus(); }}>Clear search</button>
        </div>}
        <span role="status" className="sr-only">{results.length} {results.length === 1 ? 'destination' : 'destinations'}</span>
      </div>
    </div>, document.body)}
  </>;
}
