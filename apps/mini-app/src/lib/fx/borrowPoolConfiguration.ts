import { isAddress, parseAbi, zeroAddress, type Address } from 'viem';
import { assertPublicClientChain } from '@/lib/fx/clients';
import { positionPoolAddress } from '@/lib/fx/policy';
import { withReadDeadline } from '@/lib/fx/readFacade';
import type { FxSdkMarket } from './tokens';
import type { FxPublicClient } from './types';

const abi = parseAbi(['function configuration() view returns (address)']);

export async function readPoolConfigurationAtBlock(client: FxPublicClient, pool: Address, blockNumber: bigint | undefined): Promise<Address> {
  const address = await client.readContract({ address: pool, abi, functionName: 'configuration', blockNumber });
  if (typeof address !== 'string' || !isAddress(address, { strict: false }) || address.toLowerCase() === zeroAddress) {
    throw new Error('Borrow pool configuration unavailable');
  }
  return address;
}

async function fundingBlock(client: FxPublicClient): Promise<bigint | undefined> {
  // Older readers can still supply fees and a gross charge. Keep time for
  // those reads when the provider cannot supply a block number.
  if (typeof client.getBlockNumber !== 'function') return undefined;
  try {
    const blockNumber = await withReadDeadline(client.getBlockNumber({ cacheTime: 0 }), 2_000);
    return typeof blockNumber === 'bigint' && blockNumber > 0n && blockNumber < 2n ** 256n ? blockNumber : undefined;
  } catch {
    return undefined;
  }
}

export async function readBorrowPoolSnapshot(market: FxSdkMarket, client: FxPublicClient) {
  const readAt = Date.now();
  await assertPublicClientChain(client, 1);
  const blockNumber = await fundingBlock(client);
  const address = await readPoolConfigurationAtBlock(client, positionPoolAddress(market, 'long'), blockNumber);
  return { address, blockNumber, readAt };
}

// Fees and displayed funding need the same discovery. Only concurrent display
// reads join it. A planner always performs its own chain and pool checks.
type PendingSnapshots = Map<FxSdkMarket, ReturnType<typeof readBorrowPoolSnapshot>>;
const pending = new WeakMap<FxPublicClient, PendingSnapshots>();
export function publicBorrowPoolSnapshot(market: FxSdkMarket, client: FxPublicClient) {
  const reads: PendingSnapshots = pending.get(client) ?? new Map();
  const existing = reads.get(market);
  if (existing) return existing;
  const request = withReadDeadline(readBorrowPoolSnapshot(market, client)).finally(() => reads.delete(market));
  reads.set(market, request);
  pending.set(client, reads);
  return request;
}
