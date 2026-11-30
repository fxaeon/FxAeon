'use client';

import { ArrowLeftRight, CandlestickChart, CircleDollarSign, Home, PiggyBank, type LucideIcon } from 'lucide-react';

export const TABS: { href: string; labelKey: string; icon: LucideIcon; sprite: string; also?: string[] }[] = [
  { href: '/', labelKey: 'nav.home', sprite: 'Home', icon: Home, also: ['/portfolio'] },
  { href: '/trade', labelKey: 'nav.trade', sprite: 'CandlestickChart', icon: CandlestickChart, also: ['/positions'] },
  { href: '/earn', labelKey: 'nav.earn', sprite: 'PiggyBank', icon: PiggyBank },
  { href: '/borrow', labelKey: 'nav.borrow', sprite: 'CircleDollarSign', icon: CircleDollarSign },
  { href: '/move', labelKey: 'nav.move', sprite: 'ArrowLeftRight', icon: ArrowLeftRight },
];
export const MORE_TAB = { href: '/more', labelKey: 'nav.more', sprite: 'MoreHorizontal', also: ['/settings', '/history', '/qr', '/send', '/docs'] };

export function isTabActive(pathname: string | null, href: string, also?: string[]) {
  const matches = (route: string) => pathname === route || (route !== '/' && Boolean(pathname?.startsWith(route + '/')));
  return matches(href) || Boolean(also?.some(matches));
}
