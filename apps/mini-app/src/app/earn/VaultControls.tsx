'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Copy, ExternalLink, X } from 'lucide-react';
import { copyText } from '@/lib/clipboard';
import { FX_SAVE_TOKEN_ADDRESS } from '@/lib/fxSaveApy';
import { useOverlayDialog } from '@/lib/useOverlayDialog';
import { EarnSections } from '@/components/ProductSections';
import styles from '@/components/SavingsWorkspace.module.css';

export function VaultAddress() {
  const [result, setResult] = useState('');
  return <button type="button" className={styles.addressChip} title={FX_SAVE_TOKEN_ADDRESS} aria-label="Copy vault contract address"
    onClick={async () => setResult(await copyText(FX_SAVE_TOKEN_ADDRESS) ? 'Copied' : 'Copy failed')}>
    <span>{FX_SAVE_TOKEN_ADDRESS.slice(0, 6)}…{FX_SAVE_TOKEN_ADDRESS.slice(-4).toLowerCase()}</span><Copy size={12} aria-hidden="true" /><span role="status">{result}</span>
  </button>;
}

export function VaultSheet({ label, title, children }: { label: string; title: string; children: ReactNode }) {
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
  return <nav className={styles.resources} aria-label="Protocol risk and audit resources">
    <VaultSheet label="Risk disclosures" title="Protocol risks">
      <h3>Stability Pool exposure</h3><p>Each fxSAVE share represents a claim on the vault’s fxSP holdings. Its value can fall as the underlying pool loses value.</p>
      <h3>Redemption cooldown</h3><p>Queued withdrawals require a separate claim and may return both fxUSD and USDC. Check current withdrawal terms and fees before review.</p>
      <a href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/stability-pool" target="_blank" rel="noopener noreferrer">Stability Pool documentation <ExternalLink size={13} /></a>
      <EarnSections cooldown={null} instantFee={null} vaultStatus="unavailable" showWithdrawalTerms={false} />
    </VaultSheet>
    <VaultSheet label="Security audits" title="Protocol audits & docs">
      <h3>Protocol documentation</h3><p>Read the published reports for the contracts and versions they cover.</p>
      <a href="https://fxprotocol.gitbook.io/fx-docs/risk-management/audit-reports" target="_blank" rel="noopener noreferrer">Open protocol audits <ExternalLink size={13} /></a>
    </VaultSheet>
  </nav>;
}
