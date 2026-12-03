'use client';

import { useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { chartFilename, type ChartExportData } from '@/lib/chartExport';
import { saveDownload } from '@/lib/downloadFile';
import styles from './ChartExport.module.css';

export function ChartExport({ getData, above = false }: { getData: (() => ChartExportData) | null; above?: boolean }) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function download(button: HTMLButtonElement) {
    if (!getData || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const snapshot = getData();
      const { chartPng } = await import('@/lib/chartExportPng');
      const image = await chartPng(snapshot, button);
      await saveDownload(image, chartFilename(snapshot));
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <div className={styles.control} data-above={above || undefined}>
    <button type="button" className={styles.trigger} aria-label="Download chart" title="Download PNG"
      disabled={!getData} aria-busy={busy} aria-disabled={busy || !getData}
      onClick={event => void download(event.currentTarget)}>
      <Download size={16} aria-hidden="true" />
    </button>
    {failed && getData && <small role="alert" className={styles.error}>Download failed. Try again.</small>}
  </div>;
}
