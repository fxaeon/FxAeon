'use client';

import type { ReactNode } from 'react';

/** The enclosing workspace positions the action with CSS. Trade also uses
 * the trailing spacer to align the action with the bottom of the ticket. */
export function StickyAction({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <>
    <div className={`sticky-action ${className}`.trim()}>{children}</div>
    <span className="sticky-action-sentinel" aria-hidden="true" />
  </>;
}
