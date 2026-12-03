'use client';

import { useRef, useState } from 'react';
import { Share2 } from 'lucide-react';
import type { UiPosition } from '@/app/trade/fxUi';
import { PositionSharePreview } from './PositionSharePreview';
import styles from './PositionShare.module.css';

export type PositionShareProps = {
  position: UiPosition;
  stale: boolean;
} & ({ borrow: true; ltv: string | null } | { borrow?: false; ltv?: never });

export function PositionShare(props: PositionShareProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = `Share ${props.position.market} ${props.borrow ? 'borrow' : props.position.side} position`;
  return <>
    <button ref={trigger} type="button" className={styles.trigger} aria-label={label} title={label}
      aria-haspopup="dialog" onClick={() => setOpen(true)}><Share2 size={17} aria-hidden="true" /></button>
    {open && <PositionSharePreview {...props} trigger={trigger} close={() => setOpen(false)} />}
  </>;
}
