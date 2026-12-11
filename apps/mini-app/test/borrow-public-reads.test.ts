import assert from 'node:assert/strict';
import test from 'node:test';
import { readBorrowMarketFees } from '../src/app/borrow/borrowMarketFees';
import { readBorrowFundingRate, readPublicBorrowFundingRate } from '../src/lib/fx/borrowFunding';
import { readLiquidationQuote, readPublicBorrowRebalance } from '../src/lib/fx/liquidationQuote';
import { positionPoolAddress } from '../src/lib/fx/policy';
import type { FxPublicClient } from '../src/lib/fx/types';

const configuration = '0x16b334f2644cc00b85DB1A1efF0C2C395e00C28d';
const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));

test('public funding and fees share only same-market discovery, independent of a live planning read', async () => {
  let chain = 1;
  let chainChecks = 0;
  const discoveries: string[] = [];
  let releaseEth!: (address: string) => void;
  const ethConfiguration = new Promise<string>(resolve => { releaseEth = resolve; });
  const eth = positionPoolAddress('ETH', 'long');
  const btc = positionPoolAddress('BTC', 'long');
  const client = {
    getChainId: async () => { chainChecks++; return chain; },
    readContract: async ({ functionName, address, args }: { functionName: string; address: string; args?: string[] }) => {
      if (functionName === 'configuration') {
        discoveries.push(address);
        return address === eth ? ethConfiguration : configuration;
      }
      if (functionName === 'getLongPoolFundingRatio') return args?.[0] === eth ? 0n : 20n;
      if (functionName === 'getShortPoolFundingRatio') return 0n;
      if (functionName === 'getPoolFeeRatio') throw new Error('Fee schedule offline');
      assert.fail(functionName);
    },
  } as unknown as FxPublicClient;
  const ethFunding = readPublicBorrowFundingRate('ETH', client);
  const ethFees = assert.rejects(readBorrowMarketFees('ETH', client), /Fee schedule offline/);
  const btcFunding = await readPublicBorrowFundingRate('BTC', client);
  assert.equal(btcFunding.pool, btc);
  assert.equal(btcFunding.netRatio, 20n);
  assert.deepEqual(discoveries, [eth, btc]);
  assert.equal(chainChecks, 2);

  chain = 8453;
  await assert.rejects(readBorrowFundingRate('ETH', client), /expected 1/);
  assert.equal(chainChecks, 3);
  releaseEth(configuration);
  await ethFees;
  assert.equal((await ethFunding).netRatio, 0n);
  chain = 1;
  await readBorrowFundingRate('ETH', client);
  assert.deepEqual(discoveries, [eth, btc, eth]);
});

test('displayed rebalance thresholds resolve in parallel and cannot supply ETH accounting to a live quote', async () => {
  const calls: string[] = [];
  let release!: (tuple: bigint[]) => void;
  const liquidation = new Promise<bigint[]>(resolve => { release = resolve; });
  const client = {
    getChainId: async () => 1,
    readContract: async ({ functionName, address }: { functionName: string; address: string }) => {
      calls.push(functionName);
      if (functionName === 'stEthPerToken') throw new Error('Conversion unavailable');
      assert.equal(address, positionPoolAddress('ETH', 'long'));
      return functionName === 'getLiquidateRatios' ? liquidation : [88n, 0n];
    },
  } as unknown as FxPublicClient;
  const risk = readPublicBorrowRebalance('ETH', client);
  await nextTurn();
  assert.deepEqual(calls, ['getLiquidateRatios', 'getRebalanceRatios']);
  release([95n, 0n]);
  assert.equal((await risk).ratio, 88n);
  assert.equal(await readLiquidationQuote({ market: 'ETH', side: 'long', client }), undefined);
  assert.deepEqual(calls.slice(2), ['getLiquidateRatios', 'getRebalanceRatios', 'stEthPerToken']);
});
