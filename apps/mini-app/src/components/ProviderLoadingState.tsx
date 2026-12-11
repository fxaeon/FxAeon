'use client';

import { useEffect, useLayoutEffect, type CSSProperties, type ReactElement } from 'react';
import { usePathname } from 'next/navigation';
import {
  ChevronDown,
  Menu,
  RefreshCw,
  Search,
} from 'lucide-react';
import FxLogo from '@/components/FxLogo';
import { PageHeading } from '@/components/ProductUI';
import { useT } from '@/lib/i18n';
import styles from './ProviderLoadingState.module.css';
import control from './HeaderWalletControl.module.css';
import navigation from './ShellNavigation.module.css';
import { WalletStartupState } from './WalletStartupState';
import {
  BorrowSilhouette, EarnSilhouette, MoreSilhouette, MoveSilhouette, PositionsSilhouette,
  SettingsSilhouette, StandaloneSilhouette, TradeSilhouette, TransferSilhouette,
} from './ProviderRouteSilhouettes';
import activity from './WalletActivity.module.css';
import account from '@/app/AccountWorkspace.module.css';
import history from '@/app/history/History.module.css';
import filter from './FilterSelect.module.css';
import { DesktopSidebar } from './DesktopSidebar';
import { isTabActive, MORE_TAB, TABS } from './WorkspaceNavigation';

/*
 * The first paint, before the wallet providers load. It draws the app shell
 * and the route's initial workspace while the account is unknown. Only the
 * outer loading status is announced; the live page takes over interaction.
 *
 * The shell paints independently of wallet and data modules. Once mounted,
 * the Borrow shell can warm the public funding index while providers load.
 */
const utilities = new Map<string, ReactElement>([
  ['/more', <MoreSilhouette />], ['/settings', <SettingsSilhouette />], ['/history', <HistorySilhouette />],
  ['/qr', <TransferSilhouette receive />], ['/send', <TransferSilhouette receive={false} />],
]);
const products = new Map<string, ReactElement>([
  ['/', <WalletStartupState />], ['/portfolio', <WalletStartupState />], ['/trade', <TradeSilhouette />],
  ['/earn', <EarnSilhouette />], ['/borrow', <BorrowSilhouette />],
  ['/move', <MoveSilhouette />], ['/positions', <PositionsSilhouette />],
]);

let fallbackOnScreen = false;
/**
 * True while this fallback is on screen, including during the render of the
 * page that replaces it (its cleanup runs after that render). That page has
 * already been drawn here, so it can continue instead of fading in again.
 */
export function providerFallbackOnScreen(): boolean {
  return fallbackOnScreen;
}

export function ProviderLoadingState() {
  const route = (usePathname() ?? '/').replace(/(.)\/$/, '$1');
  const pathname = route === '/activity' ? '/history' : route;
  const portfolioRoute = pathname === '/' || pathname === '/portfolio';
  useEffect(() => {
    if (pathname !== '/borrow') return;
    let active = true;
    void import('@/lib/fx/borrowFundingHistory').then(({ warmBorrowFundingHistory }) => {
      if (active) warmBorrowFundingHistory(window.location.search);
    }).catch(() => { /* The mounted chart can start its own read. */ });
    return () => { active = false; };
  }, [pathname]);
  useLayoutEffect(() => {
    fallbackOnScreen = true;
    return () => { fallbackOnScreen = false; };
  }, []);
  const utility = utilities.get(pathname);
  const silhouette = utility ?? products.get(pathname);
  if (!silhouette) return <StandaloneSilhouette pathname={pathname} />;
  return <div data-product-ui="v2" data-portfolio-state={portfolioRoute ? 'unknown' : undefined} className="app-shell app-shell-tabs" role="status" aria-label="Loading FxAeon" aria-busy="true">
    <span className="sr-only">Loading FxAeon</span>
    <DesktopSidebar pathname={pathname} loading />
    <div className="app-workspace" data-route={pathname} aria-hidden="true" inert>
      <ShellTopBar pathname={pathname} />
      <div className={`app-content ${styles.content} ${utility ? 'utility-content' : ''}`}>{silhouette}</div>
    </div>
    <ShellDock pathname={pathname} />
  </div>;
}

/** Waiting history rows in the feed's own list classes. */
function ActivityRows({ count }: { count: number }) {
  return <ul className={activity.list}>{Array.from({ length: count }, (_, row) => <li key={row}><span className={activity.skeletonRow}>
    <span className={`skeleton ${activity.skeletonMark}`} />
    <span className={activity.skeletonLines}><span className="skeleton" /><span className="skeleton" /></span>
    <span className={`${activity.skeletonLines} ${activity.skeletonOutcome}`}><span className="skeleton" /><span className="skeleton" /></span>
  </span></li>)}</ul>;
}

/** History as its feed draws it while the first read is in flight: title, filters, search, a day and rows. */
function HistorySilhouette() {
  return <div className={history.workspace}>
    {/* The live title arrives lit; this one stays plain so the sweep plays once. */}
    <PageHeading title="History" backHref="/more" backLabel="More" visible />
    <div className={`${account.workspace} ${account.activitySection} ${account.activityCompactWorkspace}`}>
      <section className={activity.section} data-full-history>
        <div className={activity.filters}>
          {['All activity', 'All networks'].map(label => <div key={label} className={filter.root}><button type="button" role="combobox" aria-expanded="false" tabIndex={-1} className={filter.trigger}><span>{label}</span><ChevronDown size={16} aria-hidden="true" /></button></div>)}
          <button type="button" tabIndex={-1} className={activity.refresh}><RefreshCw size={16} aria-hidden="true" /></button>
          <label className={activity.search}><Search size={16} aria-hidden="true" /><input tabIndex={-1} placeholder="Search activity" readOnly /></label>
        </div>
        <span className={`skeleton ${activity.skeletonDay}`} />
        <ActivityRows count={5} />
      </section>
    </div>
  </div>;
}

/** The real top bar's geometry: mark, wordmark, and wallet control. */
function ShellTopBar({ pathname }: { pathname: string }) {
  return <div className="app-topbar">
    <a className="mobile-brand flex items-center gap-2.5"><FxLogo size={32} /><span className="brand-wordmark">FxAeon</span></a>
    <span className="app-topbar-actions">
      <span className="desktop-utility"><Search size={20} /></span>
      <span className={control.control}>
        <span className={control.identityPlaceholder}>
          <span className={`skeleton ${control.placeholderName}`} />
        </span>
      </span>
      <button type="button" disabled tabIndex={-1} aria-label="More menu" data-mobile-more className={navigation.mobileMore} aria-current={isTabActive(pathname, MORE_TAB.href, MORE_TAB.also) ? 'page' : undefined}><Menu size={21} aria-hidden="true" /></button>
    </span>
  </div>;
}

/** The phone dock, with its highlight already on the current route. */
function ShellDock({ pathname }: { pathname: string }) {
  const t = useT();
  const activeIndex = TABS.findIndex(({ href, also }) => isTabActive(pathname, href, also));
  return <div className="mobile-tabbar pointer-events-none fixed inset-x-0 bottom-0 z-40" aria-hidden="true" inert>
    <div className="tabbar-safe mx-auto w-full max-w-[520px]">
      <div className="tabbar" data-active-tab={activeIndex < 0 ? 'none' : String(activeIndex)}
        style={{ '--tab-index': Math.max(activeIndex, 0), '--tab-count': TABS.length } as CSSProperties}>
        {TABS.map(({ href, labelKey, icon: Icon }, index) => <span key={href}
          className={`nav-item nav-item-mobile ${index === activeIndex ? 'nav-item-active text-mint' : 'text-mut'}`}>
          <span className="nav-icon"><Icon aria-hidden="true" className="h-5 w-5" strokeWidth={index === activeIndex ? 2.2 : 1.8} /></span>
          <span className="nav-label">{t(labelKey)}</span>
        </span>)}
      </div>
    </div>
  </div>;
}
