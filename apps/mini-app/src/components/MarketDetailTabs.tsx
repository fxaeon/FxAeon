'use client';

import { useId, useState, type ReactNode } from 'react';
import styles from './MarketDetailTabs.module.css';

/** Section navigation is independent of the transaction editor and its draft. */
export function MarketDetailTabs({ label, sections }: {
  label: string;
  sections: ReadonlyArray<{ label: string; content: ReactNode }>;
}) {
  const id = useId();
  const [active, setActive] = useState(0);
  return <>
    <div className={styles.tabs} role="group" aria-label={label}>
      {sections.map((section, index) => <button key={section.label} type="button"
        aria-pressed={active === index} aria-controls={id} onClick={() => setActive(index)}>
        {section.label}
      </button>)}
    </div>
    <div className={styles.panel} id={id}>
      {sections.map((section, index) => (
        <div key={section.label} hidden={active !== index}>
          {(index === 0 || active === index) && section.content}
        </div>
      ))}
    </div>
  </>;
}
