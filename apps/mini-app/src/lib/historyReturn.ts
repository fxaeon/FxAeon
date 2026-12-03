type Opener = 'menu' | 'search' | 'directory-search' | 'wallet' | 'history-link' | 'main';
type HistoryOrigin = { path: string; opener: Opener };

const entryKey = '__fxHistoryOrigin';
const selectors: Record<Opener, string> = {
  menu: '[data-mobile-more], [data-desktop-sidebar] a[aria-haspopup="dialog"]',
  search: '[data-history-opener="search"]',
  'directory-search': '[data-history-opener="directory-search"]',
  wallet: '[data-history-opener="wallet"]',
  'history-link': 'a[href="/history"]',
  main: '#main-content',
};
let pending: HistoryOrigin | null = null;
let returning: HistoryOrigin | null = null;

/** Only an in-app push can establish a return destination. Keep wallet inputs out of history metadata. */
export function rememberHistoryOrigin(destination: string, trigger?: HTMLElement | null) {
  if (destination !== '/history' || window.location.pathname === '/history') return;
  const opener = trigger?.dataset.historyOpener;
  pending = {
    path: window.location.pathname,
    opener: opener && Object.hasOwn(selectors, opener) ? opener as Opener
      : trigger?.matches('a[href="/history"]') ? 'history-link' : 'main',
  };
}

export function enterHistory(): HistoryOrigin | null {
  const stored = window.history.state?.[entryKey];
  const origin: HistoryOrigin | null = pending ?? (
    stored && typeof stored.path === 'string' && /^\/(?:[\w-]+\/)*[\w-]*$/.test(stored.path)
      && Object.hasOwn(selectors, stored.opener) ? stored : null);
  if (pending) window.history.replaceState({ ...window.history.state, [entryKey]: pending }, '');
  pending = null;
  returning = origin;
  return origin;
}

/** The route shell remounts its controls. Resolve the visible replacement after returning. */
export function consumeHistoryFocus(path: string): HTMLElement | null {
  if (path === '/history') return null;
  pending = null;
  const origin = returning;
  returning = null;
  if (origin?.path !== path) return null;
  return Array.from(document.querySelectorAll<HTMLElement>(selectors[origin.opener]))
    .find(element => element.getClientRects().length > 0 && !element.closest('[inert]')) ?? null;
}
