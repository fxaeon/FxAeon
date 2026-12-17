'use client';

import { ArrowLeftRight, CandlestickChart, CircleDollarSign, Home, PiggyBank, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, type ComponentProps, type PointerEvent } from 'react';

export function canPrefetch() {
  const network = (globalThis.navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  } | undefined)?.connection;
  return !network?.saveData && !['slow-2g', '2g', '3g'].includes(network?.effectiveType ?? '');
}

// Touch browsers can defer :active until tap recognition. Mirror the primary
// contact on the link without capturing it or interfering with scrolling.
function touchPress(event: PointerEvent<HTMLAnchorElement>) {
  if (event.pointerType === 'touch' && event.isPrimary) {
    event.currentTarget.toggleAttribute('data-touch-pressed', event.type === 'pointerdown');
  }
}

// Allow the dock to opt in at idle. Other destinations warm on intent.
export function DestinationLink({ prefetch, idle = false, ...props }: ComponentProps<typeof Link> & { idle?: boolean }) {
  const router = useRouter();
  const warmed = useRef<string | null>(null);
  function warm() {
    const { href } = props;
    if (idle || prefetch === false || typeof href !== 'string' || warmed.current === href || !canPrefetch()) return;
    // A finger can lift before Link's visibility observer gets its first turn.
    // Start the read on intent, once per destination while Next has it cached.
    warmed.current = href;
    router.prefetch(href, {
      onInvalidate() {
        if (warmed.current === href) warmed.current = null;
      },
    });
  }

  return <Link {...props} prefetch={idle ? prefetch : false}
    onPointerEnter={event => { if (event.pointerType === 'mouse') warm(); }}
    onFocus={event => { if (event.currentTarget.matches(':focus-visible')) warm(); }}
    onPointerDown={event => {
      touchPress(event);
      if (event.isPrimary && event.button === 0) warm();
    }}
    onPointerUp={touchPress} onPointerCancel={touchPress}
    onPointerLeave={touchPress} onLostPointerCapture={touchPress} />;
}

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
