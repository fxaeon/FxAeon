'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import { usePositionCostBasis } from '@/components/PositionCostBasisContext';
import { usePositionBrake } from '@/components/PositionBrakeContext';
import { useLiveMarketQuote } from '@/components/PriceProvider';
import { positionBrakeView } from '@/lib/positionBrake';
import { POSITION_SHARE_SIZE, positionShareCard, positionShareFilename, type PositionShareCard } from '@/lib/positionShare';
import { useOverlayDialog } from '@/lib/useOverlayDialog';
import { saveDownload } from '@/lib/downloadFile';
import { loadExportFont } from '@/lib/exportBrand';
import { exportMemeNames, loadExportMeme } from '@/lib/exportMeme';
import type { PositionShareProps } from './PositionShare';
import styles from './PositionShare.module.css';

type PreviewProps = PositionShareProps & {
  trigger: RefObject<HTMLButtonElement | null>; close: () => void;
};

export function PositionSharePreview(props: PreviewProps) {
  return props.borrow ? <ShareSheet {...props} pnlBps={null} /> : <TradeShareSheet {...props} />;
}

function TradeShareSheet(props: PreviewProps) {
  const basis = usePositionCostBasis(props.position);
  const pnlBps = basis.status === 'ready' && basis.pnlStatus === 'ready' ? basis.pnl?.percentBps ?? null : null;
  return <ShareSheet {...props} pnlBps={pnlBps} />;
}

function ShareSheet({ position, stale, borrow = false, ltv = null, pnlBps, trigger, close }: PreviewProps & { pnlBps: bigint | null }) {
  const heading = useId();
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useOverlayDialog({ open: true, onClose: close, triggerRef: trigger, initialFocusRef: closeButton });
  const canvas = useRef<HTMLCanvasElement>(null);
  const [date] = useState(() => new Date());
  const [includeCollateral, setIncludeCollateral] = useState(false);
  const [png, setPng] = useState<{ payload: string; card: PositionShareCard; blob: Blob; frame: HTMLCanvasElement } | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const brake = usePositionBrake(position);
  const reading = brake.status === 'ready' ? brake.reading : null;
  const { quote, isFresh } = useLiveMarketQuote(position.market);
  const marketPrice = isFresh && quote ? quote.price : null;
  const card = useMemo(() => positionShareCard(position, { date, borrow, stale, includeCollateral, pnlBps, ltv,
    brake: reading ? positionBrakeView(reading, marketPrice) : null,
  }), [position, date, borrow, stale, includeCollateral, pnlBps, ltv, reading, marketPrice]);
  const payload = JSON.stringify(card);
  // Chain refreshes can replace the entire source object without changing a single exported pixel.
  useEffect(() => {
    let active = true;
    async function render() {
      const request: PositionShareCard = JSON.parse(payload);
      const [{ drawPositionShare }, , sticker] = await Promise.all([
        import('@/lib/renderPositionShare'), loadExportFont(),
        request.meme ? loadExportMeme(request.meme).catch(() => undefined) : undefined,
      ]);
      if (!active) return;
      const rendered = request.meme && !sticker ? { ...request, meme: null } : request;
      const frame = document.createElement('canvas');
      frame.width = frame.height = POSITION_SHARE_SIZE;
      drawPositionShare(frame, rendered, sticker);
      const blob = await new Promise<Blob | null>(resolve => frame.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG unavailable');
      if (active) { setPng({ payload, card: rendered, blob, frame }); setRenderFailed(false); }
    }
    void render().catch(() => { if (active) setRenderFailed(true); });
    return () => { active = false; };
  }, [payload, retry]);

  const ready = png?.payload === payload;
  // Publish the encoded frame and its download together, even across quick privacy toggles.
  useLayoutEffect(() => {
    if (ready && png) canvas.current?.getContext('2d')?.drawImage(png.frame, 0, 0);
  }, [png, ready]);
  async function download() {
    if (!png || !ready || saving) return;
    setSaving(true);
    setSaveFailed(false);
    try { await saveDownload(png.blob, positionShareFilename(png.card)); }
    catch { setSaveFailed(true); }
    finally { setSaving(false); }
  }
  const description = [card.primary, ...card.facts, ...(card.collateral ? [card.collateral] : [])]
    .map(fact => fact.label + ' ' + fact.value).join('. ');
  const artwork = ready && png ? png.card.meme : card.meme;
  return createPortal(<div className={styles.backdrop} onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby={heading} className={styles.sheet} tabIndex={-1}>
      <header><h2 id={heading}>Share position</h2><button type="button" ref={closeButton} onClick={close} aria-label="Close share preview"><X size={20} /></button></header>
      <div className={styles.art}>
        <canvas ref={canvas} width={POSITION_SHARE_SIZE} height={POSITION_SHARE_SIZE} role="img" data-ready={ready}
          aria-label={`FxAeon · ${card.market} ${card.kind}. ${artwork ? exportMemeNames[artwork] + ' artwork. ' : ''}${description}`} />
        {!ready && <div role="status" className={styles.placeholder}>{renderFailed
          ? <button type="button" onClick={() => { setRenderFailed(false); setRetry(n => n + 1); }}>Retry image preview</button>
          : 'Preparing preview…'}</div>}
      </div>
      {ready && card.meme && !artwork && <small role="status">{exportMemeNames[card.meme]} artwork unavailable. Showing the branded card.</small>}
      <label className={styles.privacy}><input type="checkbox" checked={includeCollateral}
        onChange={event => setIncludeCollateral(event.target.checked)} />Include collateral amount</label>
      <button type="button" className={styles.save} disabled={!ready || saving} onClick={download}><Download size={17} aria-hidden="true" />Download PNG</button>
      {saveFailed && <p role="alert">Couldn’t save the PNG. Try downloading again.</p>}
    </section>
  </div>, document.body);
}
