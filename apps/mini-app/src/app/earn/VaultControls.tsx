'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, Copy, ExternalLink, X } from 'lucide-react';
import { copyText } from '@/lib/clipboard';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import { useOverlayDialog } from '@/lib/useOverlayDialog';
import product from '@/components/ProductUI.module.css';
import styles from '@/components/SavingsWorkspace.module.css';

export function VaultAddress() {
  const [result, setResult] = useState('');
  const Icon = result === 'Copied' ? Check : result === 'Copy failed' ? X : Copy;
  return <>
    <button type="button" className={styles.addressChip} title={FX_SAVE_TOKEN_ADDRESS} aria-label="Copy fxSAVE vault contract address"
      onClick={async () => setResult(await copyText(FX_SAVE_TOKEN_ADDRESS) ? 'Copied' : 'Copy failed')}>
      <span className={styles.addressText}>0x<span className={styles.addressPrefix}>{FX_SAVE_TOKEN_ADDRESS.slice(2, 6)}</span>…{FX_SAVE_TOKEN_ADDRESS.slice(-4).toLowerCase()}</span>
      <Icon size={12} aria-hidden="true" />
    </button>
    <span className="sr-only" role="status">{result}</span>
  </>;
}

export function VaultSheet({ label, title, children }: { label: ReactNode; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const heading = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const dialog = useOverlayDialog<HTMLElement>({ open, onClose: () => setOpen(false), triggerRef: trigger, initialFocusRef: close });
  return <>
    <button type="button" className={styles.sheetTrigger} ref={trigger} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {label}<ChevronRight size={14} aria-hidden="true" />
    </button>
    {open && createPortal(<div className={styles.backdrop} onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false); }}>
      <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby={heading} className={styles.sheet}>
        <header><h2 id={heading}>{title}</h2><button ref={close} type="button" aria-label={`Close ${title}`} onClick={() => setOpen(false)}><X size={18} /></button></header>
        {children}
      </section>
    </div>, document.body)}
  </>;
}

export function VaultRiskNotice() {
  return <nav className={product.resourceActions} aria-label="Protocol risk and audit resources">
    <VaultSheet label="Risk disclosures" title="Protocol risks">
      <div className={styles.disclosureBody}>
        <dl className={styles.riskNotes}>
          <div>
            <dt>Stability Pool exposure</dt>
            <dd>fxSAVE holds Stability Pool shares. Yield varies, and pool losses can reduce the value of your deposit.</dd>
          </div>
          <div>
            <dt>Queued withdrawals</dt>
            <dd>Claim in a separate transaction after the cooldown. You may receive both fxUSD and USDC.</dd>
          </div>
        </dl>
        <a href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/stability-pool" target="_blank" rel="noopener noreferrer">Stability Pool guide <ExternalLink size={14} aria-hidden="true" /></a>
      </div>
    </VaultSheet>
    <VaultSheet label="Security audits" title="Protocol audits & docs">
      <div className={styles.disclosureBody}>
        <h3>Protocol documentation</h3><p>Read the published reports for the contracts and versions they cover.</p>
        <a href="https://fxprotocol.gitbook.io/fx-docs/risk-management/audit-reports" target="_blank" rel="noopener noreferrer">Open protocol audits <ExternalLink size={13} /></a>
      </div>
    </VaultSheet>
  </nav>;
}
