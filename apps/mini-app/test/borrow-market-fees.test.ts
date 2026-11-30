import assert from 'node:assert/strict';
import test from 'node:test';
import { readBorrowMarketFees } from '../src/app/borrow/borrowMarketFees';
import { FX_MINT_ROUTER_ADDRESS, positionPoolAddress } from '../src/lib/fx/policy';
import type { FxPublicClient } from '../src/lib/fx/types';

const configuration = '0x16b334f2644cc00b85DB1A1efF0C2C395e00C28d';
type Call = { address: string; functionName: string; args?: readonly string[] };
function reader(readContract: (call: Call) => Promise<unknown>, chainId = 1) {
  return { getChainId: async () => chainId, readContract } as unknown as FxPublicClient;
}

test('Borrow fee tuples use the selected long pool and fxMINT recipient in contract order', async () => {
  for (const market of ['ETH', 'BTC'] as const) {
    const pool = positionPoolAddress(market, 'long');
    const calls: Call[] = [];
    const client = reader(async call => {
      calls.push(call);
      return call.functionName === 'configuration' ? configuration : [0n, 1000n, 5000000n, 2000000n];
    });
    const { readAt, ...fees } = await readBorrowMarketFees(market, client);
    assert.ok(readAt > 0 && readAt <= Date.now());
    assert.deepEqual(fees, { market, supply: 0n, withdraw: 1000n, borrow: 5000000n, repay: 2000000n });
    assert.deepEqual(calls.map(({ address, functionName, args }) => [address, functionName, args]), [
      [pool, 'configuration', undefined], [configuration, 'getPoolFeeRatio', [pool, FX_MINT_ROUTER_ADDRESS]],
    ]);
  }
});

test('Borrow rejects wrong-chain or malformed fee reads before publishing a rate', async () => {
  await assert.rejects(readBorrowMarketFees('ETH', reader(async () => assert.fail('Unexpected read'), 8453)), /expected 1/);
  for (const ratios of [null, [], [0n, 0n, '0', 0n], [0n, 0n, -1n, 0n], [0n, 0n, 1000000001n, 0n]]) {
    await assert.rejects(readBorrowMarketFees('BTC', reader(async call => call.functionName === 'configuration' ? configuration : ratios)), /Invalid fxMINT fee schedule/);
  }
});
