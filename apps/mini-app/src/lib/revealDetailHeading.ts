/** Keep a newly selected phone panel readable inside the header/dock scrollport. */
export function revealDetailHeading(button: HTMLButtonElement) {
  if (window.matchMedia('(min-width: 840px)').matches) return;
  requestAnimationFrame(() => {
    const scrollport = button.closest<HTMLElement>('.app-content-tabs');
    const panelId = button.getAttribute('aria-controls');
    if (!scrollport || !panelId || button.getAttribute('aria-pressed') !== 'true') return;

    const panel = document.getElementById(panelId);
    const heading = Array.from(panel?.querySelectorAll<HTMLElement>('h2, h3, h4') ?? [])
      .find(element => element.getClientRects().length > 0);
    if (!heading) return;

    const viewport = scrollport.getBoundingClientRect();
    const title = heading.getBoundingClientRect();
    const nav = button.closest('[role="group"]');
    const section = nav?.parentElement;
    if (!nav || !section) return;
    const visibleTop = Math.max(viewport.top, nav.getBoundingClientRect().bottom);
    if (title.bottom > viewport.bottom || title.top < visibleTop) {
      // The nav can be pinned. Its section still marks the original scroll position.
      scrollport.scrollTop += section.getBoundingClientRect().top - viewport.top;
    }
  });
}
