'use client';

import { ArrowLeftRight, CandlestickChart, CircleDollarSign, Home, PiggyBank, type LucideIcon } from 'lucide-react';
import type { PointerEvent } from 'react';

// Touch browsers can defer :active until tap recognition. Mirror the primary
// contact on the link without capturing it or interfering with scrolling.
function touchPress(event: PointerEvent<HTMLAnchorElement>) {
  if (event.pointerType === 'touch' && event.isPrimary) {
    event.currentTarget.toggleAttribute('data-touch-pressed', event.type === 'pointerdown');
  }
}

export const destinationTouchFeedback = {
  onPointerDown: touchPress, onPointerUp: touchPress, onPointerCancel: touchPress,
  onPointerLeave: touchPress, onLostPointerCapture: touchPress,
};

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
