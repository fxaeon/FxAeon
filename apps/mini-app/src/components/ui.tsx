'use client';

/**
 * FxAeon shared UI kit — every screen composes these so the app feels like
 * one product instead of disconnected pages.
 */
import { forwardRef, ReactNode, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type MouseEventHandler } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import type { LucideIcon } from 'lucide-react';
import { haptic } from '@/lib/telegram';
import { useT } from '@/lib/i18n';
import FxLogo from '@/components/FxLogo';
import WalletProfile from '@/components/WalletProfile';
import NetworkSelector from '@/components/NetworkSelector';
import { ValueOrSkeleton } from '@/components/MissingValue';
import { copyText } from '@/lib/clipboard';
import { usePrivyWallet, useWalletReadyTimeout } from '@/lib/wallet';
import { useOverlayDialog } from '@/lib/useOverlayDialog';
import headerWalletControl from '@/components/HeaderWalletControl.module.css';
import navigation from '@/components/ShellNavigation.module.css';
import { routeScrollMemory } from '@/lib/routeScroll';
import { consumeHistoryFocus, rememberHistoryOrigin } from '@/lib/historyReturn';
import { DesktopSidebar } from '@/components/DesktopSidebar';
import { canPrefetch, DestinationLink, isTabActive, MORE_TAB, TABS } from '@/components/WorkspaceNavigation';
import { WorkspaceSearch } from '@/components/WorkspaceSearch';
import WorkspaceDirectory from '@/components/WorkspaceDirectory';

/* ------------------------------------------------------------------ shell */

const PAGE_TITLES: Record<string, string> = {
  '/': 'Portfolio',
  '/portfolio': 'Portfolio',
  '/trade': 'Trade',
  '/positions': 'Positions',
  '/earn': 'Earn',
  '/borrow': 'Borrow',
  '/move': 'Move',
  '/qr': 'Receive',
  '/more': 'More',
  '/settings': 'Settings',
  '/history': 'History',
  '/docs': 'Docs',
  '/login': 'Sign in',
};

export function AppShell({
  title,
  subtitle,
  children,
  tabs = true,
}: {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  tabs?: boolean;
}) {
  const pathname = usePathname();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const mobileMoreTriggerRef = useRef<HTMLButtonElement>(null);
  const menuOpener = useRef<HTMLElement | null>(null);
  const menuClose = useRef<HTMLButtonElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const closeMenu = () => {
    // The layout can cross the dock/sidebar breakpoint while the sheet is open.
    if (!menuOpener.current?.getClientRects().length) {
      menuOpener.current = mobileMoreTriggerRef.current?.getClientRects().length
        ? mobileMoreTriggerRef.current
        : shellRef.current?.querySelector<HTMLAnchorElement>('[data-desktop-sidebar] a[aria-haspopup="dialog"]') ?? null;
    }
    setMobileMoreOpen(false);
  };
  const menuPanel = useOverlayDialog<HTMLElement>({
    open: mobileMoreOpen, onClose: closeMenu, triggerRef: menuOpener, initialFocusRef: menuClose,
  });
  const openMenu = (opener: HTMLElement | null) => {
    menuOpener.current = opener;
    haptic('selection');
    setMobileMoreOpen(true);
  };

  // The shell owns an inner scroller, so browser window restoration cannot
  // recover it after a route unmount. Keep only its display coordinates.
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content || !pathname) return;
    // Explicit links own their starting context and any linked-position focus.
    const explicitContext = Boolean(window.location.search);
    const position = explicitContext ? { top: 0, left: 0 } : routeScrollMemory.read(pathname);
    const originalAnchor = content.style.overflowAnchor;
    // Restored fields and asynchronous reads can change height above the view.
    // Browser anchoring must not shift an explicitly restored coordinate.
    // A first visit has no offset to recover. Do not fight in-page focus or
    // chart navigation by repeatedly pinning a new page to its initial top.
    let restoring = !explicitContext && (position.top > 0 || position.left > 0);
    if (restoring) content.style.overflowAnchor = 'none';
    let frame = 0;
    let timer = 0;
    const apply = () => {
      frame = 0;
      if (content.hidden) return;
      content.scrollTop = position.top;
      content.scrollLeft = position.left;
    };
    const schedule = () => {
      if (restoring && !frame) frame = window.requestAnimationFrame(apply);
    };
    const shell = shellRef.current;
    const save = () => {
      if (content.hidden) return;
      const top = content.scrollTop;
      const scrolled = top > 4 ? 'true' : 'false';
      if (shell && shell.dataset.scrolled !== scrolled) shell.dataset.scrolled = scrolled;
      routeScrollMemory.save(pathname, restoring ? position : { top, left: content.scrollLeft });
    };
    const inputs = restoring ? new AbortController() : null;
    const mutations = restoring ? new MutationObserver(schedule) : null;
    const resize = restoring && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    const release = () => {
      inputs?.abort();
      mutations?.disconnect();
      resize?.disconnect();
      window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
      content.style.overflowAnchor = originalAnchor;
    };
    const stop = () => {
      restoring = false;
      release();
      save();
    };
    apply();
    if (inputs) {
      mutations?.observe(content, { childList: true, subtree: true });
      Array.from(content.children).forEach(child => resize?.observe(child));
      schedule();
      // A gesture takes over from restoration once. Ordinary taps and scrolls
      // should never restart this work or synchronously remeasure the page.
      const options = { passive: true, signal: inputs.signal };
      content.addEventListener('pointerdown', stop, options);
      content.addEventListener('touchstart', stop, options);
      content.addEventListener('wheel', stop, options);
      content.addEventListener('keydown', event => {
        if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Tab', ' '].includes(event.key)) stop();
      }, options);
      timer = window.setTimeout(stop, 2000);
    }
    content.addEventListener('scroll', save, { passive: true });
    window.addEventListener('pagehide', save);
    return () => {
      save();
      release();
      content.removeEventListener('scroll', save);
      window.removeEventListener('pagehide', save);
    };
  }, [pathname]);

  // Keep browser/tab titles correct for routes that own their heading inside
  // the workspace (Portfolio and Trade). The visual shell heading remains
  // opt-in via `title`, so action pages do not get a second large title.
  const documentTitle = title ?? PAGE_TITLES[pathname ?? '/'];

  useEffect(() => {
    const target = consumeHistoryFocus(pathname) ?? headingRef.current ?? contentRef.current;
    target?.focus({ preventScroll: true });
  }, [pathname]);

  useEffect(() => {
    if (documentTitle) document.title = `${documentTitle} · FxAeon`;
  }, [documentTitle]);

  return (
    <>
    <div
      ref={shellRef}
      onClickCapture={event => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
        const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href="/history"]');
        if (link && (!link.target || link.target === '_self')) rememberHistoryOrigin('/history', link);
      }}
      inert={mobileMoreOpen}
      aria-hidden={mobileMoreOpen || undefined}
      data-product-ui="v2"
      data-shell-tabs={tabs ? 'true' : 'false'}
      className={`app-shell mx-auto w-full ${tabs ? 'app-shell-tabs' : 'app-shell-no-tabs pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]'}`}
    >
      <a href="#main-content" className="skip-link">Skip to main content</a>
      {tabs && <DesktopSidebar pathname={pathname} onOpenMore={openMenu} />}
      <div className="app-workspace" data-route={pathname ?? ''}>
        {tabs && (
          <header className="app-topbar">
            <Link href="/" prefetch={false} aria-label="FxAeon portfolio" className="mobile-brand flex items-center gap-2.5">
              <FxLogo size={32} />
              <span className="brand-wordmark">FxAeon</span>
            </Link>
            <span className="app-topbar-actions">
              <WorkspaceSearch />
              <HeaderWalletControl />
              <MobileMoreToggle ref={mobileMoreTriggerRef} open={mobileMoreOpen} onToggle={() => openMenu(mobileMoreTriggerRef.current)} />
            </span>
          </header>
        )}
        <main
          ref={contentRef}
          id="main-content"
          data-shell-content="true"
          tabIndex={-1}
          className={`app-content ${tabs ? 'app-content-tabs' : ''} flex-1 outline-none ${['/more', '/settings', '/history', '/qr', '/send'].includes(pathname) ? 'utility-content' : ''}`}
        >
          {title && (
            <>
              <h1 ref={headingRef} tabIndex={-1} className="sr-only">{title}</h1>
              {subtitle && <p className="sr-only">{subtitle}</p>}
            </>
          )}
          {children}
        </main>

      </div>
      {tabs && <TabBar />}
    </div>
    {mobileMoreOpen && createPortal(<div className={navigation.menuBackdrop} onClick={event => {
      if (event.target === event.currentTarget) closeMenu();
    }}>
      <section ref={menuPanel} id="mobile-more-menu" className={navigation.mobileMenu} role="dialog" aria-modal="true" aria-label="More menu">
        <header className={navigation.menuHeader}>
          <WorkspaceSearch fromMenu onNavigate={closeMenu} />
          <button ref={menuClose} type="button" className={navigation.closeMenu} onClick={closeMenu} aria-label="Close menu">
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <WorkspaceDirectory />
      </section>
    </div>, document.body)}
    </>
  );
}

/* Until the wallet provider is ready, hold a compact entry placeholder.
   It stops shimmering once the provider has timed out;
   the page itself names the problem and offers a retry. */
function HeaderWalletControl() {
  const wallet = usePrivyWallet();
  const connected = Boolean(wallet.ready && wallet.authenticated && wallet.address);
  return (
    <span className={headerWalletControl.control} data-header-wallet-control="true" data-connected={connected || undefined} role="group" aria-label="Wallet and network controls">
      {connected && <NetworkSelector />}
      <HeaderWallet />
    </span>
  );
}

function HeaderWallet() {
  const wallet = usePrivyWallet();
  const ready = wallet.ready && !wallet.restoring;
  const timedOut = useWalletReadyTimeout(ready);
  if (ready) return <WalletProfile />;
  return (
    <span role="status" className={headerWalletControl.identityPlaceholder} data-settled={timedOut || undefined}>
      <span className={`skeleton ${headerWalletControl.placeholderName}`} data-state={timedOut ? 'unavailable' : 'loading'} aria-hidden="true" />
      <span className="sr-only">{timedOut ? 'Wallet unavailable' : 'Loading wallet'}</span>
    </span>
  );
}

const MobileMoreToggle = forwardRef<HTMLButtonElement, { open: boolean; onToggle: () => void }>(function MobileMoreToggle({ open, onToggle }, ref) {
  const pathname = usePathname();
  return <button ref={ref} type="button" data-mobile-more data-history-opener="menu"
    aria-label={open ? 'Close menu' : 'Open menu'} title={open ? 'Close menu' : 'Open menu'}
    aria-expanded={open} aria-controls={open ? 'mobile-more-menu' : undefined} aria-haspopup="dialog"
    data-active={isTabActive(pathname, MORE_TAB.href, MORE_TAB.also) || open || undefined}
    className={navigation.mobileMore} onClick={onToggle}>
    <svg className={navigation.menuIcon} width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h16" />
    </svg>
  </button>;
});

/* Routes remount the shell, so the dock remembers where its highlight was and
   travels from there instead of reappearing in place. */
let lastActiveTabIndex: number | null = null;

export function TabBar() {
  const pathname = usePathname();
  const t = useT();
  const barRef = useRef<HTMLDivElement>(null);
  const activeIndex = TABS.findIndex(({ href, also }) => isTabActive(pathname, href, also));

  // A touch screen has no hover lead time. Keep first paint clear, then let
  // Next prepare the visible product links while the browser is idle.
  const [warmDock, setWarmDock] = useState(false);
  useEffect(() => {
    if (activeIndex < 0 || !window.matchMedia('(pointer: coarse)').matches || !canPrefetch()) return;
    const warm = () => {
      if (document.visibilityState === 'visible' && barRef.current?.offsetWidth && canPrefetch()) setWarmDock(true);
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warm);
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(warm, 800);
    return () => window.clearTimeout(timer);
  }, [activeIndex]);

  useLayoutEffect(() => {
    const bar = barRef.current;
    const shell = bar?.closest<HTMLElement>('.app-shell');
    if (!bar || !shell) return;

    // Measuring the panel also commits the highlight's starting position.
    const from = lastActiveTabIndex;
    lastActiveTabIndex = activeIndex;
    const travel = from !== null && from >= 0 && activeIndex >= 0 && from !== activeIndex;
    if (travel) bar.style.setProperty('--tab-index', String(from));
    const reserve = (height: number) => {
      // CSS already reserves the standard panel and safe area. Only override
      // it for taller labels, avoiding a shell-wide style change on each tap.
      if (height > parseFloat(getComputedStyle(bar).minHeight)) {
        shell.style.setProperty('--tabbar-reserve', `calc(${height + 8}px + var(--tabbar-edge-gap))`);
      } else {
        shell.style.removeProperty('--tabbar-reserve');
      }
    };
    const measure = () => reserve(bar.getBoundingClientRect().height);
    measure();
    if (travel) bar.style.setProperty('--tab-index', String(activeIndex));

    // Text zoom can grow the dock without resizing the viewport.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([entry]) => {
      reserve(entry.borderBoxSize?.[0]?.blockSize ?? bar.getBoundingClientRect().height);
    });
    if (observer) observer.observe(bar, { box: 'border-box' });
    else window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      shell.style.removeProperty('--tabbar-reserve');
    };
  }, [activeIndex]);
  const links = TABS.map(({ href, labelKey, icon: Icon, also }) => {
    const active = isTabActive(pathname, href, also);
    return (
      <DestinationLink
        key={href}
        href={href}
        prefetch={pathname === href ? false : undefined}
        idle={warmDock && activeIndex >= 0}
        onClick={() => haptic('selection')}
        aria-current={active ? 'page' : undefined}
        className={`nav-item nav-item-mobile ${
          active ? 'nav-item-active text-mint' : 'text-mut'
        }`}
      >
        <span className="nav-icon">
          <Icon aria-hidden="true" className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
        </span>
        <span className="nav-label">{t(labelKey)}</span>
      </DestinationLink>
    );
  });

  return (
    <>
      <nav data-fixed-navigation="true" className="mobile-tabbar pointer-events-none fixed inset-x-0 bottom-0 z-40" aria-label="Primary navigation">
        <div className="tabbar-safe mx-auto w-full max-w-[520px]">
          <div
            ref={barRef}
            className="tabbar pointer-events-auto"
            data-active-tab={activeIndex < 0 ? 'none' : String(activeIndex)}
            style={{ '--tab-index': Math.max(activeIndex, 0), '--tab-count': TABS.length } as CSSProperties}
          >{links}</div>
        </div>
      </nav>
    </>
  );
}

/* ------------------------------------------------------------------ atoms */

export function Card({ children, className = '', glow = false, elevation = 1, ...props }: HTMLAttributes<HTMLDivElement> & { glow?: boolean; elevation?: 1 | 2 | 3 }) {
  const elevationClass = elevation === 2 || elevation === 3 ? 'astryx-card-elevated' : 'astryx-card';
  return <div {...props} className={`ui-card ${elevationClass} p-5 ${glow ? 'card-glow' : ''} ${className}`}>{children}</div>;
}

function buttonClasses(variant: 'primary' | 'ghost' | 'danger' | 'outline' | 'glass', className = ''): string {
  const styles =
    variant === 'primary'
      ? 'button-primary font-semibold'
      : variant === 'danger'
        ? 'button-danger text-danger'
        : variant === 'outline'
          ? 'border border-[var(--astryx-border-default)] bg-[rgba(255,255,255,0.03)] text-[var(--text)] hover:border-[var(--astryx-border-strong)]'
          : variant === 'glass'
            ? 'astryx-card text-[var(--text)] hover:border-[var(--astryx-border-strong)]'
            : 'button-ghost text-[var(--text)]';
  // `.button` sets the body size and the disabled look (globals.css). No
  // disabled: utility here: Tailwind appends variants after every custom rule,
  // so one would override that look, and fading a label breaks its contrast.
  return `button glass-press astryx-interactive flex min-h-12 w-full items-center justify-center gap-2 px-5 py-3 ${styles} ${className}`;
}

export const Button = forwardRef<HTMLButtonElement, Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'onClick' | 'disabled' | 'className'> & {
  children: ReactNode;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  variant?: 'primary' | 'ghost' | 'danger' | 'outline' | 'glass';
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}>(function Button({
  children,
  onClick,
  variant = 'primary',
  disabled = false,
  loading = false,
  className = '',
  type = 'button',
  ...nativeProps
}, ref) {
  return (
    <button
      ref={ref}
      {...nativeProps}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={(event) => {
        haptic('medium');
        onClick?.(event);
      }}
      className={buttonClasses(variant, className)}
    >
      {loading && (
        <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
      )}
      {children}
    </button>
  );
});

export function Stat({
  label,
  value,
  sub,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div className="stat-card glass flex flex-col gap-1.5 p-4">
      <span className="micro-label">{label}</span>
      <span
        className={`text-display text-[length:var(--fs-heading)] font-semibold leading-none ${accent ? 'text-mint' : ''}`}
      >
        <ValueOrSkeleton value={value} width="md" />
      </span>
      {sub && <span className="text-[length:var(--fs-micro)] text-mut">{sub}</span>}
    </div>
  );
}

export { copyText };
export { AddressChip } from './AddressChip';

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state glass anim-scale-in flex flex-col items-center gap-2 px-6 py-9 text-center">
      <span className="empty-icon flex h-14 w-14 items-center justify-center rounded-lg bg-[var(--mint-dim)]">
        <Icon aria-hidden="true" className="h-6 w-6 text-mint" strokeWidth={1.8} />
      </span>
      <p className="mt-1 text-[length:var(--fs-title)] font-semibold tracking-tight">{title}</p>
      {body && <p className="max-w-[340px] text-[length:var(--fs-small)] leading-relaxed text-mut">{body}</p>}
      {action && <div className="mt-3 w-full">{action}</div>}
    </div>
  );
}

export { SectionTitle } from './SectionTitle';

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} />;
}

export function LoadingRegion({
  label,
  children,
  className = '',
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div role="status" aria-live="polite" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function FullScreenSpinner({ asMain = false }: { asMain?: boolean } = {}) {
  const t = useT();
  // Contentful loading state: the brand text paints pre-hydration, so slow
  // cold starts show content instead of a blank screen. A border-only
  // spinner does NOT count as a contentful paint (Lighthouse NO_FCP).
  const Element = asMain ? 'main' : 'div';
  return (
    <Element role="status" aria-live="polite" aria-label={t('common.loading')} className="flex min-h-[var(--tg-viewport-height,var(--tg-viewport-stable-height))] flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="brand-orbit anim-scale-in">
        <FxLogo size={56} />
      </div>
      <div>
        <h1 className="text-display text-[length:var(--fs-heading)] font-semibold">
          Fx<span className="text-gradient">Aeon</span>
        </h1>
        <p className="mt-1.5 text-[length:var(--fs-small)] text-mut">{t('common.loading')}</p>
      </div>
      <span className="loading-line" aria-hidden="true" />
    </Element>
  );
}
