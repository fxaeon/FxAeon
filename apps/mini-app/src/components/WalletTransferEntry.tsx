import { Wallet } from 'lucide-react';
import { MissingValue } from './MissingValue';
import { useWalletReadyTimeout } from '@/lib/wallet/useWalletReadyTimeout';
import { ChainIcon } from '@/components/TokenIcon';
import WalletConnectCTA from '@/components/WalletConnectCTA';
import styles from './WalletTransferEntry.module.css';

export default function WalletTransferEntry({ mode, ready, authenticated }: {
  mode: 'send' | 'receive';
  ready: boolean;
  authenticated: boolean;
}) {
  const sending = mode === 'send';
  const timedOut = useWalletReadyTimeout(ready);
  const action = <WalletConnectCTA compact ready={ready} authenticated={authenticated}
    body={sending ? 'Choose the wallet to send from.' : 'Choose a wallet to show its receive address.'} />;
  if (ready && authenticated) return action;

  return <div className={styles.entry} data-transfer-entry={mode}>
    <p className={styles.description}>{sending
      ? 'Choose an asset, amount, and recipient.'
      : 'Use your wallet address or QR code to receive assets.'}</p>
    <div className={styles.panel}>
      {sending ? <div className={styles.source}>
        <Wallet size={20} aria-hidden="true" />
        <div><p>Sending wallet</p><strong>{ready ? 'No wallet connected' : <MissingValue width="lg"
          loading={!timedOut} label={timedOut ? 'Sending wallet unavailable' : 'Loading sending wallet'} />}</strong></div>
      </div> : <div className={styles.networks}>
        <p>Supported networks</p>
        <ul>{(['Ethereum', 'Base'] as const).map(network => <li key={network}>
          <span aria-hidden="true"><ChainIcon chainId={network === 'Ethereum' ? 1 : 8453} size={20} /></span>{network}
        </li>)}</ul>
      </div>}
      <div className={styles.action}>{ready ? action : <button type="button" className="button button-primary" disabled={!timedOut}
        onClick={() => window.location.reload()}>{timedOut ? 'Reload page' : <MissingValue width="md" label="Loading wallet action" />}</button>}</div>
    </div>
  </div>;
}
