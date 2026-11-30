'use client';

import Link from 'next/link';
import { ArrowLeftRight, CandlestickChart, CircleDollarSign, Home, Menu, PiggyBank, type LucideIcon } from 'lucide-react';
import { useT } from '@/lib/i18n';

export const TABS: { href: string; labelKey: string; icon: LucideIcon; also?: string[] }[] = [
  { href: '/', labelKey: 'nav.home', icon: Home, also: ['/portfolio'] },
  { href: '/trade', labelKey: 'nav.trade', icon: CandlestickChart, also: ['/positions'] },
  { href: '/earn', labelKey: 'nav.earn', icon: PiggyBank },
  { href: '/borrow', labelKey: 'nav.borrow', icon: CircleDollarSign },
  { href: '/move', labelKey: 'nav.move', icon: ArrowLeftRight },
];
export const MORE_TAB = { href: '/more', labelKey: 'nav.more', also: ['/settings', '/history', '/qr', '/send', '/docs'] };

export function isTabActive(pathname: string | null, href: string, also?: string[]) {
  return pathname === href || Boolean(also?.some((prefix) => pathname?.startsWith(prefix)));
}

export function DesktopNavigation({ pathname, loading = false }: { pathname: string | null; loading?: boolean }) {
  const t = useT();
  return <nav className="desktop-navigation" aria-label="Primary navigation">
    {TABS.map(({ href, labelKey, also }) => <Link key={href} href={href} prefetch={loading ? false : undefined}
      aria-current={isTabActive(pathname, href, also) ? 'page' : undefined}>{t(labelKey)}</Link>)}
  </nav>;
}

export function DesktopMore({ pathname, loading = false, onOpen }: { pathname: string | null; loading?: boolean; onOpen?: (opener: HTMLElement) => void }) {
  const t = useT();
  return <Link href={MORE_TAB.href} className="desktop-utility" prefetch={loading ? false : undefined}
    aria-current={isTabActive(pathname, MORE_TAB.href, MORE_TAB.also) ? 'page' : undefined}
    aria-haspopup={onOpen ? 'dialog' : undefined} onClick={event => {
      if (!onOpen || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      onOpen(event.currentTarget);
    }} aria-label={t(MORE_TAB.labelKey)} title={t(MORE_TAB.labelKey)}><Menu size={20} aria-hidden="true" /></Link>;
}
