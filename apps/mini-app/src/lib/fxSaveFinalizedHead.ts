import type { PublicClient } from 'viem';
import { getEthereumClient } from '@/lib/fx/clients';

const pending = new WeakMap<object, Promise<bigint>>();

/** Share concurrent NAV and activity reads only until this client's RPC settles. */
export function readFxSaveFinalizedHead(): Promise<bigint> {
  const client = getEthereumClient() as unknown as Pick<PublicClient, 'getBlock'>;
  const active = pending.get(client);
  if (active) return active;
  const request = client.getBlock({ blockTag: 'finalized' }).then(block => {
    if (typeof block.number !== 'bigint' || block.number <= 0n) throw new Error('Invalid finalized block');
    return block.number;
  }).finally(() => pending.delete(client));
  pending.set(client, request);
  return request;
}
