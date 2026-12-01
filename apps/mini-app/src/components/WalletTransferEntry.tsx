import WalletConnectCTA from '@/components/WalletConnectCTA';
import styles from './WalletTransferEntry.module.css';

const entries = {
  send: {
    description: 'Choose an asset, amount, and recipient.',
    choiceHint: 'Choose the wallet to send from.',
  },
  receive: {
    description: <><span>Use your address or QR code</span>{' '}<span>on Ethereum and Base.</span></>,
    choiceHint: 'Choose a wallet to show its receive address.',
  },
};

export default function WalletTransferEntry({ mode, ready, authenticated }: {
  mode: keyof typeof entries;
  ready: boolean;
  authenticated: boolean;
}) {
  const { description, choiceHint } = entries[mode];
  const action = <WalletConnectCTA compact ready={ready} authenticated={authenticated} body={choiceHint} />;
  if (!ready || authenticated) return action;

  return <div className={styles.entry} data-transfer-entry={mode}>
    <svg className={styles.mark} viewBox="0 0 128 96" aria-hidden="true" focusable="false">
      {mode === 'send' ? <>
        <path className={styles.trail} d="M16 72 34 64M25 82l15-9" />
        <path fill="var(--mint-bright)" d="m17 44 96-32-65 43z" />
        <path fill="var(--fold)" d="m48 55 65-43-51 48-14 15z" />
        <path fill="var(--mint-bright)" d="m48 75 14-15 7 6z" />
        <path fill="var(--mint)" d="m62 60 51-48-27 69z" />
      </> : <>
        <path fill="var(--mint-bright)" d="M23 43q0-5 6-7l60-15q6-1 7 5l3 19-69 12z" />
        <path fill="var(--fold)" d="m24 43 67-17 9 19-67 12z" />
        <path fill="var(--mint)" d="M23 42q2 3 8 3h67q6 0 6 6v23q0 7-7 7H31q-8 0-8-8z" />
        <path fill="var(--fold)" d="M90 54h16v15H90a7.5 7.5 0 0 1 0-15z" />
        <circle fill="var(--mint-bright)" cx="91" cy="61.5" r="2.5" />
        <path fill="var(--mint-bright)" stroke="var(--bg)" strokeWidth="4" paintOrder="stroke" d="M55 4h10v18h11L60 39 44 22h11z" />
      </>}
    </svg>
    <p>{description}</p>
    <div className={styles.action}>{action}</div>
  </div>;
}
