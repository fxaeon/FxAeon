import { erc20Abi, formatUnits, zeroAddress } from 'viem';
import { getVaultActivityLogClient } from '@/lib/fx/clients';
import { isLocalForkMode } from './fx/config';
import { FX_SAVE_TOKEN_ADDRESS } from './fxSaveApy';
import { ACTIVITY_DEPLOYMENT_BLOCK, type VaultTransaction } from './fxSaveActivityCache';
import { readFxSaveFinalizedHead } from './fxSaveFinalizedHead';

const transfer = erc20Abi.find(event => event.type === 'event' && event.name === 'Transfer')!;
const scanBlocks = 2_000n;
const startupLifetimeMs = 12_000;

export function activityRangeStart(end: bigint) {
  const start = end - scanBlocks + 1n;
  return start > ACTIVITY_DEPLOYMENT_BLOCK ? start : ACTIVITY_DEPLOYMENT_BLOCK;
}

// The startup observer can disappear, or its head can expire, while the RPC
// is still running. A fresh head may nevertheless identify the same interval.
const pendingRanges = new WeakMap<object, Map<string, Promise<VaultTransaction[]>>>();

export function readShareRange(fromBlock: bigint, toBlock: bigint) {
  const client = getVaultActivityLogClient(fromBlock, toBlock);
  let ranges = pendingRanges.get(client);
  if (!ranges) {
    ranges = new Map();
    pendingRanges.set(client, ranges);
  }
  const key = `${fromBlock}:${toBlock}`;
  const active = ranges.get(key);
  if (active) return active;
  const result = fetchShareRange(client, fromBlock, toBlock).finally(() => ranges.delete(key));
  ranges.set(key, result);
  return result;
}

async function fetchShareRange(client: ReturnType<typeof getVaultActivityLogClient>, fromBlock: bigint, toBlock: bigint) {
  const logs = await client.getLogs({
    address: FX_SAVE_TOKEN_ADDRESS, event: transfer, strict: true, fromBlock, toBlock,
  });
  const transactions = new Map<string, VaultTransaction>();
  for (const log of logs.filter(log => !log.removed).sort((a, b) =>
    a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1
  )) {
    const hash = log.transactionHash;
    const transaction: VaultTransaction = transactions.get(hash) ?? { hash, block: log.blockNumber, blockHash: log.blockHash, events: [] };
    transaction.events.push({
      index: log.logIndex, from: log.args.from, to: log.args.to,
      kind: log.args.from === zeroAddress ? 'Mint' : log.args.to === zeroAddress ? 'Burn' : 'Transfer',
      amount: formatUnits(log.args.value, 18),
    });
    transactions.set(hash, transaction);
  }
  return Array.from(transactions.values()).reverse();
}

type Startup = {
  signal: AbortSignal;
  readAt: number;
  head: Promise<bigint>;
  firstRange: Promise<VaultTransaction[] | undefined>;
};
let startup: Startup | undefined;
let observerStarted = false;

// Only the first finalized interval runs ahead of the query. The mounted
// observer owns pagination, timestamp lookups and any storage writes.
export function warmEarnActivity(signal: AbortSignal) {
  if (observerStarted || signal.aborted || startup || isLocalForkMode() || document.visibilityState !== 'visible' || !navigator.onLine) return;
  const readAt = Date.now();
  const head = readFxSaveFinalizedHead();
  const firstRange = head.then(end => {
    if (signal.aborted || Date.now() - readAt >= startupLifetimeMs || end < ACTIVITY_DEPLOYMENT_BLOCK
      || document.visibilityState !== 'visible' || !navigator.onLine) return;
    return readShareRange(activityRangeStart(end), end);
  });
  const request = { signal, readAt, head, firstRange };
  startup = request;
  const release = () => { if (startup === request) startup = undefined; };
  signal.addEventListener('abort', release, { once: true });
  void firstRange.catch(release);
  return head;
}

export function takeActivityStartup() {
  // React Query owns freshness on every visit after the first live request.
  observerStarted = true;
  const request = startup;
  if (!request || request.signal.aborted || isLocalForkMode()) return;
  const age = Date.now() - request.readAt;
  if (age < 0 || age >= startupLifetimeMs) {
    startup = undefined;
    return;
  }
  // A remount can join the same head until the first interval settles.
  const release = () => { if (startup === request) startup = undefined; };
  void request.firstRange.then(release, release);
  return request;
}
