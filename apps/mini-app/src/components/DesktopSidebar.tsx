'use client';

import { useId, useLayoutEffect, useState } from 'react';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { destinationTouchFeedback, isTabActive, MORE_TAB, TABS } from './WorkspaceNavigation';
import styles from './DesktopSidebar.module.css';

const preferenceKey = 'fxaeon:sidebar-expanded';
const destinations = [...TABS, MORE_TAB];

/** Desktop navigation only. The provider fallback uses the same geometry. */
export function DesktopSidebar({ pathname, loading = false, onOpenMore }: {
  pathname: string | null; loading?: boolean; onOpenMore?: (opener: HTMLElement) => void;
}) {
  const t = useT();
  const navigationId = useId();
  const [wide, setWide] = useState(false);
  const [choice, setChoice] = useState<boolean | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const media = window.matchMedia('(min-width: 1200px)');
    const update = () => setWide(media.matches);
    update();
    try {
      const stored = window.sessionStorage.getItem(preferenceKey);
      if (stored === 'true' || stored === 'false') setChoice(stored === 'true');
    } catch { /* A blocked preference store must not prevent navigation. */ }
    setReady(true);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const expanded = choice ?? wide;
  const toggle = () => {
    setChoice(!expanded);
    try { window.sessionStorage.setItem(preferenceKey, String(!expanded)); } catch { /* Optional preference only. */ }
  };
  return <aside className={styles.sidebar} data-desktop-sidebar data-sidebar-expanded={ready ? String(expanded) : undefined} aria-hidden={loading || undefined} inert={loading || undefined}>
    <div className={styles.brandRow}>
      <Link href="/" prefetch={loading ? false : undefined} aria-label="FxAeon portfolio" className={styles.brand}><svg width="30" height="30" viewBox="0 0 64 64" fill="none" aria-hidden="true"><use href="/brand/navigation.svg#FxAeon" /></svg><span>FxAeon</span></Link>
      <button className={styles.toggle} type="button" onClick={toggle} aria-expanded={expanded} aria-controls={navigationId} aria-label={expanded ? 'Collapse navigation' : 'Expand navigation'} title={expanded ? 'Collapse navigation' : 'Expand navigation'}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><use href={`/brand/navigation.svg#${expanded ? 'PanelLeftClose' : 'PanelLeftOpen'}`} /></svg>
      </button>
    </div>
    <nav id={navigationId} className={`desktop-navigation ${styles.links}`} aria-label="Primary navigation">
      {destinations.map(({ href, labelKey, sprite, also }) => {
        const active = isTabActive(pathname, href, also);
        const opensMenu = href === MORE_TAB.href && onOpenMore;
        return <Link key={href} href={href} {...destinationTouchFeedback} prefetch={loading ? false : undefined} aria-label={t(labelKey)} title={expanded ? undefined : t(labelKey)} aria-current={active ? 'page' : undefined} className={href === MORE_TAB.href ? styles.utility : undefined}
          data-history-opener={opensMenu ? 'menu' : undefined} aria-haspopup={opensMenu ? 'dialog' : undefined} onClick={opensMenu ? event => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            opensMenu(event.currentTarget);
          } : undefined}>
          {/* One cacheable sprite avoids repeating six path sets in every exported route. */}
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><use href={`/brand/navigation.svg#${sprite}`} /></svg><span>{t(labelKey)}</span>
        </Link>;
      })}
    </nav>
  </aside>;
}
