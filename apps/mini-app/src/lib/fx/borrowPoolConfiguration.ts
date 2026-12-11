import { isAddress, parseAbi, zeroAddress, type Address } from 'viem';
import { assertPublicClientChain } from '@/lib/fx/clients';
import { positionPoolAddress } from '@/lib/fx/policy';
import { withReadDeadline } from '@/lib/fx/readFacade';
import type { FxSdkMarket } from './tokens';
import type { FxPublicClient } from './types';

const abi = parseAbi(['function configuration() view returns (address)']);

export async function readBorrowPoolConfiguration(market: FxSdkMarket, client: FxPublicClient): Promise<Address> {
  await assertPublicClientChain(client, 1);
  const address = await client.readContract({ address: positionPoolAddress(market, 'long'), abi, functionName: 'configuration' });
  if (typeof address !== 'string' || !isAddress(address, { strict: false }) || address.toLowerCase() === zeroAddress) {
    throw new Error('Borrow pool configuration unavailable');
  }
  return address;
}

// Fees and displayed funding need the same discovery. Only concurrent display
// reads join it. A planner always performs its own chain and pool checks.
const pending = new WeakMap<FxPublicClient, Map<FxSdkMarket, Promise<Address>>>();
export function publicBorrowPoolConfiguration(market: FxSdkMarket, client: FxPublicClient) {
  const reads = pending.get(client) ?? new Map<FxSdkMarket, Promise<Address>>();
  const existing = reads.get(market);
  if (existing) return existing;
  const request = withReadDeadline(readBorrowPoolConfiguration(market, client)).finally(() => reads.delete(market));
  reads.set(market, request);
  pending.set(client, reads);
  return request;
}
