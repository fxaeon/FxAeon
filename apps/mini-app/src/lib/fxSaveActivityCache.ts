import { FX_SAVE_TOKEN_ADDRESS } from './fxSaveApy';
import { isLocalForkMode } from './fx/config';

export const ACTIVITY_PAGE_SIZE = 10;
export const ACTIVITY_DEPLOYMENT_BLOCK = 22_067_293n;
export const ACTIVITY_SNAPSHOT_KEY = `fxaeon:1:${FX_SAVE_TOKEN_ADDRESS.toLowerCase()}:finalized-activity:v1`;
const maxAge = 24 * 60 * 60_000;
const maxSize = 64 * 1024;
const maxUint256 = (1n << 256n) - 1n;
const hashPattern = /^0x[0-9a-f]{64}$/i;

export type VaultTransaction = {
  hash: `0x${string}`; block: bigint; blockHash: `0x${string}`;
  events: { index: number; kind: 'Mint' | 'Burn' | 'Transfer'; amount: string; from?: string; to?: string }[];
};
type Snapshot = { head: bigint; readAt: number; transactions: VaultTransaction[] };

function decode(raw: string | null, now: number): Snapshot | undefined {
  if (!raw || raw.length > maxSize) return;
  const value = JSON.parse(raw);
  if (!value || !Number.isSafeInteger(value.readAt) || value.readAt > now || now - value.readAt >= maxAge
    || typeof value.head !== 'string' || !/^\d{1,16}$/.test(value.head)
    || !Array.isArray(value.transactions) || !value.transactions.length || value.transactions.length > ACTIVITY_PAGE_SIZE) return;
  const head = BigInt(value.head);
  let previousBlock = head;
  const hashes = new Set<string>();
  const transactions: VaultTransaction[] = [];
  for (const tx of value.transactions) {
    if (!tx || typeof tx.hash !== 'string' || !hashPattern.test(tx.hash) || hashes.has(tx.hash.toLowerCase())
      || typeof tx.blockHash !== 'string' || !hashPattern.test(tx.blockHash)
      || typeof tx.block !== 'string' || !/^\d{1,16}$/.test(tx.block)
      || !Array.isArray(tx.events) || !tx.events.length || tx.events.length > 256) return;
    const block = BigInt(tx.block);
    if (block > previousBlock || block < ACTIVITY_DEPLOYMENT_BLOCK) return;
    previousBlock = block;
    hashes.add(tx.hash.toLowerCase());
    const events: VaultTransaction['events'] = [];
    let lastIndex = -1;
    for (const event of tx.events) {
      if (!event || !Number.isSafeInteger(event.index) || event.index <= lastIndex
        || !['Mint', 'Burn', 'Transfer'].includes(event.kind)
        || typeof event.amount !== 'string' || !/^(0|[1-9]\d{0,59})(\.\d{1,18})?$/.test(event.amount)) return;
      const [whole, fraction = ''] = event.amount.split('.');
      if (BigInt(whole + fraction.padEnd(18, '0')) > maxUint256) return;
      lastIndex = event.index;
      events.push({ index: event.index, kind: event.kind, amount: event.amount });
    }
    transactions.push({ hash: tx.hash as VaultTransaction['hash'], blockHash: tx.blockHash as VaultTransaction['blockHash'], block, events });
  }
  return { head, readAt: value.readAt, transactions };
}

export function readActivitySnapshot(now = Date.now()): Snapshot | undefined {
  if (typeof window === 'undefined' || isLocalForkMode()) return;
  try { return decode(window.localStorage.getItem(ACTIVITY_SNAPSHOT_KEY), now); }
  catch { /* Storage is optional. */ }
}

// Only splice at a scanned boundary covered by both observations. A gap needs a live read.
export function firstPageWithOlder(confirmed: VaultTransaction[], through: bigint, saved?: Snapshot) {
  if (!saved || saved.head < through) return confirmed.slice(0, ACTIVITY_PAGE_SIZE);
  return confirmed.concat(saved.transactions.filter(tx => tx.block <= through)).slice(0, ACTIVITY_PAGE_SIZE);
}

/** Persist only the unfiltered public first page. Cursors and event participants stay in memory. */
export function saveActivitySnapshot({ head, readAt, transactions }: Snapshot, pendingThrough?: bigint) {
  if (typeof window === 'undefined' || isLocalForkMode()) return;
  try {
    const previous = readActivitySnapshot();
    if (previous && (previous.head > head || (previous.head === head && previous.readAt > readAt))) return;
    const page = pendingThrough === undefined ? transactions.slice(0, ACTIVITY_PAGE_SIZE)
      : firstPageWithOlder(transactions, pendingThrough, previous);
    if (!page.length || page.some(tx => tx.events.length > 256)) {
      window.localStorage.removeItem(ACTIVITY_SNAPSHOT_KEY);
      return;
    }
    const raw = JSON.stringify({ head: head.toString(), readAt, transactions: page.map(tx => ({
      hash: tx.hash, block: tx.block.toString(), blockHash: tx.blockHash,
      events: tx.events.map(({ index, kind, amount }) => ({ index, kind, amount })),
    })) });
    if (decode(raw, Date.now())) window.localStorage.setItem(ACTIVITY_SNAPSHOT_KEY, raw);
    else window.localStorage.removeItem(ACTIVITY_SNAPSHOT_KEY);
  } catch { /* Private mode and storage quotas must never block live activity. */ }
}
