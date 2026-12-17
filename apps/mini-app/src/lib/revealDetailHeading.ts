/** Keep a newly selected phone panel readable inside the header/dock scrollport. */
export function revealDetailHeading(button: HTMLButtonElement) {
  if (window.matchMedia('(min-width: 840px)').matches) return;
  requestAnimationFrame(() => {
    const scrollport = button.closest<HTMLElement>('.app-content-tabs');
    const panelId = button.getAttribute('aria-controls');
    if (!scrollport || !panelId || button.getAttribute('aria-pressed') !== 'true') return;

    const section = button.closest('[role="group"]')?.parentElement;
    if (!section || !section.contains(document.getElementById(panelId))) return;
    // A sticky tab can already be visible while the selected rows sit below the dock.
    // Align the section in the app's own scrollport, clamped by its remaining height.
    scrollport.scrollTop += section.getBoundingClientRect().top - scrollport.getBoundingClientRect().top;
  });
}
