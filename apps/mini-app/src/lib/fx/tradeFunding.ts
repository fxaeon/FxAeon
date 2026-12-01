import { isAddress, zeroAddress, type Address } from 'viem';
import { assertPublicClientChain, getEthereumClient } from './clients';
import { positionPoolAddress } from './policy';
import { withReadDeadline } from './readFacade';
import { formatBorrowFundingEightHour } from './borrowFunding';
import type { FxSdkMarket } from './tokens';
import type { FxPublicClient } from './types';

export const TRADE_FUNDING_MAX_AGE_MS = 60_000;
export type TradeFundingSide = 'long' | 'short';
export type TradeFundingOffset = { oppositeRatio: bigint; longCollateral: bigint; shortCollateral: bigint; shortDebt: bigint; blockNumber: bigint };
export type TradeFundingRate = { market: FxSdkMarket; side: TradeFundingSide; pool: Address; ratio: bigint; readAt: number; offset?: TradeFundingOffset };
const CONFIGURATION_ABI = [{ type: 'function', name: 'configuration', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] }] as const;
const LONG_ABI = [{ type: 'function', name: 'getLongPoolFundingRatio', stateMutability: 'view', inputs: [{ name: 'pool', type: 'address' }], outputs: [{ type: 'uint256' }] }] as const;
const SHORT_ABI = [{ type: 'function', name: 'getShortPoolFundingRatio', stateMutability: 'view', inputs: [{ name: 'pool', type: 'address' }], outputs: [{ type: 'uint256' }] }] as const;
const COLLATERAL_ABI = [{ type: 'function', name: 'getTotalRawCollaterals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }] as const;
const DEBT_ABI = [{ type: 'function', name: 'getTotalRawDebts', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }] as const;
const uint = (value: unknown): value is bigint => typeof value === 'bigint' && value >= 0n && value < 2n ** 256n;
const validConfiguration = (value: unknown): value is Address => typeof value === 'string' && isAddress(value, { strict: false }) && value.toLowerCase() !== zeroAddress;

type FundingScope = 'gross' | 'with-offset';
const FUNDING_DEADLINE_MS = 4_000;

async function readRatio(client: FxPublicClient, blockNumber: bigint, pool: Address, side: TradeFundingSide) {
  const configuration = await client.readContract({ address: pool, abi: CONFIGURATION_ABI, functionName: 'configuration', blockNumber });
  if (!validConfiguration(configuration)) throw new Error('Trade funding configuration unavailable');
  const ratio = side === 'long'
    ? await client.readContract({ address: configuration, abi: LONG_ABI, functionName: 'getLongPoolFundingRatio', args: [pool], blockNumber })
    : await client.readContract({ address: configuration, abi: SHORT_ABI, functionName: 'getShortPoolFundingRatio', args: [pool], blockNumber });
  if (!uint(ratio)) throw new Error('Trade funding ratio unavailable');
  return ratio;
}

async function readOffset(client: FxPublicClient, market: FxSdkMarket, side: TradeFundingSide, blockNumber: bigint): Promise<TradeFundingOffset | undefined> {
  const opposite = side === 'long' ? 'short' : 'long';
  const longPool = positionPoolAddress(market, 'long');
  const shortPool = positionPoolAddress(market, 'short');
  const [oppositeRatio, longCollateral, shortCollateral, shortDebt] = await Promise.all([
    readRatio(client, blockNumber, positionPoolAddress(market, opposite), opposite),
    client.readContract({ address: longPool, abi: COLLATERAL_ABI, functionName: 'getTotalRawCollaterals', blockNumber }),
    client.readContract({ address: shortPool, abi: COLLATERAL_ABI, functionName: 'getTotalRawCollaterals', blockNumber }),
    client.readContract({ address: shortPool, abi: DEBT_ABI, functionName: 'getTotalRawDebts', blockNumber }),
  ]);
  if (!uint(longCollateral) || !uint(shortCollateral) || !uint(shortDebt)) return undefined;
  return { oppositeRatio, longCollateral, shortCollateral, shortDebt, blockNumber };
}

/** The market row needs only its own pool. A reviewed route also needs the
 * opposite pool at the same block to calculate net funding. */
async function readRate(market: FxSdkMarket, side: TradeFundingSide, client: FxPublicClient, scope: FundingScope): Promise<TradeFundingRate> {
  const readAt = Date.now();
  const pool = positionPoolAddress(market, side);
  const { ratio, offset } = await withReadDeadline((async () => {
    await assertPublicClientChain(client, 1);
    const blockNumber = await client.getBlockNumber();
    if (!uint(blockNumber)) throw new Error('Trade funding block unavailable');
    const remaining = FUNDING_DEADLINE_MS - (Date.now() - readAt);
    if (remaining <= 0) throw new Error('Trade funding read expired');
    const gross = readRatio(client, blockNumber, pool, side);
    const offset = scope === 'with-offset'
      ? withReadDeadline(readOffset(client, market, side, blockNumber), Math.min(1_500, remaining)).catch(() => undefined)
      : undefined;
    return { ratio: await gross, offset };
  })(), FUNDING_DEADLINE_MS);
  return { market, side, pool, ratio, readAt, offset: await offset };
}

/** Only the canonical chain-verified reader is shared. Errors are never cached;
 * transport time and cache hits never renew the original freshness timestamp. */
export function createTradeFundingCache(read: (market: FxSdkMarket, side: TradeFundingSide) => Promise<TradeFundingRate>, scope: FundingScope = 'with-offset') {
  const values = new Map<string, TradeFundingRate>();
  const pending = new Map<string, Promise<TradeFundingRate>>();
  return (market: FxSdkMarket, side: TradeFundingSide): Promise<TradeFundingRate> => {
    const key = `1:${market}:${side}:${positionPoolAddress(market, side).toLowerCase()}`;
    const prior = values.get(key);
    if (tradeFundingIsFresh(prior, market, side)) return Promise.resolve(prior);
    if (pending.has(key)) return pending.get(key)!;
    const request = Promise.resolve().then(() => read(market, side)).then(rate => {
      const { offset } = rate;
      const completeOffset = offset && [offset.oppositeRatio, offset.longCollateral, offset.shortCollateral, offset.shortDebt, offset.blockNumber].every(uint);
      if (tradeFundingIsFresh(rate, market, side) && (scope === 'gross' || completeOffset)) {
        values.set(key, Object.freeze({ ...rate, offset: offset && Object.freeze({ ...offset }) }));
      }
      return rate;
    }).finally(() => { if (pending.get(key) === request) pending.delete(key); });
    pending.set(key, request);
    return request;
  };
}
const sharedRead = createTradeFundingCache((market, side) => readRate(market, side, getEthereumClient(), 'with-offset'));
export function readTradeFundingRate(market: FxSdkMarket, side: TradeFundingSide, client?: FxPublicClient): Promise<TradeFundingRate> {
  return client ? readRate(market, side, client, 'with-offset') : sharedRead(market, side);
}

const sharedGrossRead = createTradeFundingCache((market, side) => readRate(market, side, getEthereumClient(), 'gross'), 'gross');
export function readGrossTradeFundingRate(market: FxSdkMarket, side: TradeFundingSide, client?: FxPublicClient): Promise<TradeFundingRate> {
  return client ? readRate(market, side, client, 'gross') : sharedGrossRead(market, side);
}

export function tradeFundingIsFresh(rate: TradeFundingRate | null | undefined, market: FxSdkMarket, side: TradeFundingSide, now = Date.now()): rate is TradeFundingRate {
  return Boolean(rate && rate.market === market && rate.side === side && typeof rate.pool === 'string' && rate.pool.toLowerCase() === positionPoolAddress(market, side).toLowerCase()
    && uint(rate.ratio) && Number.isSafeInteger(rate.readAt) && rate.readAt > 0 && now >= rate.readAt && now - rate.readAt < TRADE_FUNDING_MAX_AGE_MS);
}

/** Algebraically equivalent to official poolConfig net charge. priceWad is the
 * SDK's native two-sided execution-price sample in fxUSD per stETH/WBTC, 1e18;
 * rateRes converts ETH short debt from wstETH to stETH (BTC uses 1e18).
 * Keep the rational offset until final division; never silently clamp earnings. */
export function tradeFundingNetRatio(rate: TradeFundingRate, priceWad?: bigint, rateRes?: bigint): bigint | undefined {
  const o = rate.offset;
  if (!o || !Object.values(o).every(uint)) return undefined;
  if (o.oppositeRatio === 0n || (rate.side === 'long' ? o.shortCollateral === 0n : o.shortDebt === 0n)) return rate.ratio;
  if (!priceWad || !rateRes || !uint(priceWad) || !uint(rateRes)) return undefined;
  const wad = 10n ** 18n;
  if (o.longCollateral === 0n) return undefined;
  if (rate.side === 'long') {
    return rate.ratio - o.shortCollateral * o.oppositeRatio * wad / (o.longCollateral * priceWad);
  }
  if (o.shortCollateral === 0n) return undefined;
  return rate.ratio - o.oppositeRatio * o.shortDebt * rateRes * priceWad / (wad * wad * o.shortCollateral);
}

export function tradeFundingDisplay(rate: TradeFundingRate, netRatio?: bigint) {
  const ratio = netRatio ?? rate.ratio;
  const formatted = formatBorrowFundingEightHour(ratio < 0n ? -ratio : ratio);
  const value = ratio < 0n ? formatted.startsWith('≈ ') ? formatted.replace('≈ ', '≈ -') : formatted.startsWith('<') ? '(-'+formatted.slice(1)+', 0%)' : '-'+formatted : formatted;
  return { label: netRatio === undefined ? 'Gross funding charge' : 'Funding rate', value: `${value} / 8h`,
    title: netRatio === undefined ? 'Gross charge on all pool collateral per eight hours. The earnings offset is unverified. Variable; separate from protocol and network fees.' : 'Net collateral funding per eight hours after the opposite-pool earnings offset, using this reviewed route’s price sample. Negative values represent net earnings. Variable; separate from protocol and network fees.' };
}
