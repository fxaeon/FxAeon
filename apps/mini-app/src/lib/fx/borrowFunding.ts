import type { Address } from 'viem';
import { getEthereumClient } from './clients';
import { publicBorrowPoolSnapshot, readBorrowPoolSnapshot, readPoolConfigurationAtBlock } from './borrowPoolConfiguration';
import { positionPoolAddress } from './policy';
import { FX_READ_DEADLINE_MS, withReadDeadline } from './readFacade';
import type { FxSdkMarket } from './tokens';
import type { FxPublicClient } from './types';

export const BORROW_FUNDING_MAX_AGE_MS = 60_000;
/** fxMINT Advanced and its historical chart quote funding per eight hours. */
export const BORROW_FUNDING_PERIODS_PER_YEAR = 365n * 3n;

// Minimal view ABIs verified against @aladdindao/fx-sdk 1.0.5's long-pool
// configuration() and PoolConfiguration.getLongPoolFundingRatio(address).
// The effective ratio is annual, 1e18-scaled, and applies to collateral:
// https://github.com/AladdinDAO/fx-protocol-contracts/blob/main/contracts/core/PoolConfiguration.sol#L272-L305
// https://github.com/AladdinDAO/fx-protocol-contracts/blob/main/contracts/core/pool/AaveFundingPool.sol#L96-L118
const FUNDING_ABI = [{ type: 'function', name: 'getLongPoolFundingRatio', stateMutability: 'view', inputs: [{ name: 'pool', type: 'address' }], outputs: [{ name: 'fundingRatio', type: 'uint256' }] }] as const;
const SHORT_FUNDING_ABI = [{ type: 'function', name: 'getShortPoolFundingRatio', stateMutability: 'view', inputs: [{ name: 'pool', type: 'address' }], outputs: [{ name: 'fundingRatio', type: 'uint256' }] }] as const;

export type BorrowFundingRate = {
  market: FxSdkMarket;
  pool: Address;
  ratio: bigint;
  /** Official Advanced uses net funding after short-pool earnings. A verified
   * zero short funding proves no offset without inventing an exchange price.
   * Otherwise leave net unknown; `ratio` remains the actual gross charge. */
  netRatio?: bigint;
  /** Read start, so transport time never extends the freshness window. */
  readAt: number;
};

/** A chain-bound public read, not a debt APR, quote guarantee or signing term. */
export async function readBorrowFundingRate(market: FxSdkMarket, client?: FxPublicClient): Promise<BorrowFundingRate> {
  return readFundingRate(market, client ?? getEthereumClient(), readBorrowPoolSnapshot);
}

export async function readPublicBorrowFundingRate(market: FxSdkMarket, client?: FxPublicClient): Promise<BorrowFundingRate> {
  return readFundingRate(market, client ?? getEthereumClient(), publicBorrowPoolSnapshot);
}

async function readShortRatio(market: FxSdkMarket, reader: FxPublicClient, blockNumber: bigint) {
  const pool = positionPoolAddress(market, 'short');
  const address = await readPoolConfigurationAtBlock(reader, pool, blockNumber);
  return reader.readContract({ address, abi: SHORT_FUNDING_ABI, functionName: 'getShortPoolFundingRatio', args: [pool], blockNumber });
}

async function readFundingRate(market: FxSdkMarket, reader: FxPublicClient, snapshotFor: typeof readBorrowPoolSnapshot): Promise<BorrowFundingRate> {
  const pool = positionPoolAddress(market, 'long');
  const { ratio, offset, readAt } = await withReadDeadline((async () => {
    const { address, blockNumber, readAt } = await snapshotFor(market, reader);
    const remaining = readAt + FX_READ_DEADLINE_MS - Date.now();
    if (remaining <= 0) throw new Error('Borrow funding read expired');
    const gross = reader.readContract({ address, abi: FUNDING_ABI, functionName: 'getLongPoolFundingRatio', args: [pool], blockNumber });
    // An unpinned zero cannot prove the offset at the time of the gross read.
    const offset = blockNumber !== undefined && remaining > 1
      ? withReadDeadline(readShortRatio(market, reader, blockNumber), Math.min(4_000, remaining - 1)).catch(() => undefined)
      : undefined;
    return { ratio: await gross, offset, readAt };
  })());
  if (typeof ratio !== 'bigint' || ratio < 0n || ratio >= 2n ** 256n) throw new Error('Borrow funding ratio unavailable');
  const shortRatio = await offset;
  const rate = { market, pool, ratio, ...(shortRatio === 0n ? { netRatio: ratio } : {}), readAt };
  if (!borrowFundingIsFresh(rate, market)) throw new Error('Borrow funding read expired');
  return rate;
}

export function borrowFundingIsFresh(rate: BorrowFundingRate | null | undefined, market: FxSdkMarket, now = Date.now()): rate is BorrowFundingRate {
  return Boolean(rate && rate.market === market && typeof rate.pool === 'string' && rate.pool.toLowerCase() === positionPoolAddress(market, 'long').toLowerCase()
    && typeof rate.ratio === 'bigint' && rate.ratio >= 0n && rate.ratio < 2n ** 256n
    && (rate.netRatio === undefined || (typeof rate.netRatio === 'bigint' && rate.netRatio >= 0n && rate.netRatio <= rate.ratio))
    && Number.isSafeInteger(rate.readAt) && rate.readAt > 0 && now >= rate.readAt && now - rate.readAt < BORROW_FUNDING_MAX_AGE_MS);
}

/** Only call a figure the official net rate when its offset was verified. */
export function borrowFundingDisplay(rate: BorrowFundingRate) {
  const net = rate.netRatio !== undefined;
  const ratio = rate.netRatio ?? rate.ratio;
  return { label: net ? 'Funding rate' : 'Gross funding charge', value: `${formatBorrowFundingEightHour(ratio)} / 8h`,
    status: ratio > 0n ? 'On' : 'Off',
    title: `${net ? 'Net funding matches f(x) Advanced: the short-pool funding offset is verified as zero.' : 'Gross collateral charge. The short-pool earnings offset could not be verified, so the net f(x) Advanced rate is unavailable.'} Eight-hour period, matching f(x). Gross annualized charge: ${formatBorrowFundingApr(rate.ratio)} of all collateral. A variable borrowing cost; separate from opening, repayment and network fees.` };
}

/** Exact ratio-to-percent conversion; a tiny positive APR never reads as zero. */
export function formatBorrowFundingApr(ratio: bigint): string {
  if (ratio < 0n) throw new RangeError('Funding ratio must be nonnegative');
  if (ratio === 0n) return '0%';
  const percentScale = 10n ** 16n;
  const shown = ratio / 10n ** 12n; // four decimal places of percent, rounded down
  if (shown === 0n) return '<0.0001%';
  const fraction = (ratio % percentScale / 10n ** 12n).toString().padStart(4, '0').replace(/0+$/, '');
  return `${shown * 10n ** 12n === ratio ? '' : '≈ '}${ratio / percentScale}${fraction ? `.${fraction}` : ''}%`;
}

/** Same eight-hour period as the official fxMINT Advanced funding chart.
 * Keep positive subprecision charges visible rather than calling them off. */
export function formatBorrowFundingEightHour(ratio: bigint): string {
  if (ratio < 0n) throw new RangeError('Funding ratio must be nonnegative');
  if (ratio === 0n) return '0%';
  const unit = BORROW_FUNDING_PERIODS_PER_YEAR * 10n ** 12n;
  const shown = ratio / unit;
  if (shown === 0n) return '<0.0001%';
  const fraction = (shown % 10_000n).toString().padStart(4, '0').replace(/0+$/, '');
  return `${shown * unit === ratio ? '' : '≈ '}${shown / 10_000n}${fraction ? `.${fraction}` : ''}%`;
}

/** Round the overview headline in integer hundredths of a percent. */
export function formatBorrowOverviewApr(ratio: bigint): string {
  const hundredth = 10n ** 14n;
  if (ratio > 0n && ratio < hundredth) return formatBorrowFundingApr(ratio);
  const rounded = (ratio + hundredth / 2n) / hundredth;
  const prefix = rounded * hundredth === ratio ? '' : '≈ ';
  return `${prefix}${rounded / 100n}.${String(rounded % 100n).padStart(2, '0')}%`;
}
