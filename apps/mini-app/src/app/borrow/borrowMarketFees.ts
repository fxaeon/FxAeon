import { isAddress, parseAbi, zeroAddress } from 'viem';
import { assertPublicClientChain, getEthereumClient } from '@/lib/fx/clients';
import { FX_MINT_ROUTER_ADDRESS, positionPoolAddress } from '@/lib/fx/policy';
import { withReadDeadline } from '@/lib/fx/readFacade';
import type { FxSdkMarket } from '@/lib/fx/tokens';

const configurationAbi = parseAbi(['function configuration() view returns (address)']);
const feesAbi = parseAbi([
  'function getPoolFeeRatio(address pool, address recipient) view returns (uint256 supply, uint256 withdraw, uint256 borrow, uint256 repay)',
]);

/** Match the pool and router used by depositAndMint and repayAndWithdraw in the SDK. */
export async function readBorrowMarketFees(market: FxSdkMarket, client = getEthereumClient()) {
  const readAt = Date.now();
  const pool = positionPoolAddress(market, 'long');
  return withReadDeadline((async () => {
    await assertPublicClientChain(client, 1);
    const address = await client.readContract({ address: pool, abi: configurationAbi, functionName: 'configuration' });
    if (!isAddress(address) || address === zeroAddress) throw new Error('Borrow fee configuration unavailable');
    const ratios = await client.readContract({ address, abi: feesAbi, functionName: 'getPoolFeeRatio', args: [pool, FX_MINT_ROUTER_ADDRESS] });
    if (!Array.isArray(ratios) || ratios.length !== 4 || ratios.some(value => typeof value !== 'bigint' || value < 0n || value > 1_000_000_000n)) {
      throw new Error('Invalid fxMINT fee schedule');
    }
    const [supply, withdraw, borrow, repay] = ratios;
    return { market, readAt, supply, withdraw, borrow, repay };
  })());
}
