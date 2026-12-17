import { formatUnits } from 'viem';
import { amountBlocker, type BlockerBalance } from '@/lib/formBlockers';
import { validateReviewedAction } from '@/lib/fx/actionValidation';
import type { DebtRatioRange } from '@/lib/fx/leverage';
import type { PlannedRoute, RouteDetails } from '@/lib/fx/types';
import { WSTETH_RATE_PRECISION } from '@/lib/fx/wstEthRate';

const WAD = 10n ** 18n;
const FEE_PRECISION = 1_000_000_000n;
// fx-sdk 1.0.5 Position.repayAndWithdraw adds this to deltaDebt only on close.
const CLOSE_BUFFER = 1_000_000_000n;
/** The router floors payment / (1 + fee), so exact principal requires a
 * ceiling. For a close the SDK rounds the buffered input to nearest wei. */
export function repaymentInput(principal: bigint, closing: boolean, feeRatio: bigint): bigint {
  if (principal === 0n) return 0n;
  const target = closing ? principal + CLOSE_BUFFER : principal;
  const rounding = closing ? FEE_PRECISION / 2n : FEE_PRECISION - 1n;
  return target + (target * feeRatio + rounding) / FEE_PRECISION;
}

/** Pool positions hold stETH or WBTC in accounting units. The SDK accepts
 * stETH-sized amounts for ETH, WETH and stETH zap-outs, and native units
 * for direct withdrawals. Match the router's floor on direct withdrawals. */
export function fullWithdrawal(
  collateral: bigint, decimals: number, token: string, stEthPerWstEth?: bigint,
): bigint | null {
  const scale = 10n ** BigInt(decimals);
  if (token === 'WBTC') return collateral * 10n ** 8n / scale;
  if (token === 'wstETH') {
    if (!stEthPerWstEth || stEthPerWstEth <= 0n) return null;
    return collateral * WAD * WSTETH_RATE_PRECISION / (scale * stEthPerWstEth);
  }
  return collateral * WAD / scale;
}

/** A management action may end exactly on the pool boundary. The form's
 * additional buffer is for borrowing capacity and withdrawals. */
export function managementLimit(
  debt: bigint, collateralUsd: bigint | null, range: DebtRatioRange | null,
): 'low' | 'high' | null {
  if (collateralUsd === null || !range || range.source !== 'live') return null;
  if (debt * WAD < collateralUsd * range.min) return 'low';
  if (debt * WAD > collateralUsd * range.max) return 'high';
  return null;
}

export class RepaymentQuoteError extends Error {}

/** Recheck the actual SDK amount even when fxUSD approval already exists.
 * The public fee preview can be unavailable or change during planning. */
export function checkRepaymentQuote(
  route: PlannedRoute, principal: bigint, closing: boolean, balance: BlockerBalance,
): PlannedRoute {
  const intent = route.policy?.reviewedAction;
  const action = route.transactions.find(transaction => transaction.kind === 'action');
  if (!action || intent?.kind !== 'repay-and-withdraw' || intent.minimumRepayAmount !== principal) {
    throw new RepaymentQuoteError('Refresh your position and check the repayment again.');
  }
  const binding = validateReviewedAction(action, intent);
  const payment = binding.actionBoundTokenApprovalAmount;
  const minimum = binding.economicLimits?.find(limit => limit.label === 'repay conversion minimum output')?.value;
  const quote = route.details?.protocolFeeQuote;
  const fee = quote && quote.poolAddress.toLowerCase() === intent.poolAddress.toLowerCase()
    && quote.routerAddress.toLowerCase() === action.to.toLowerCase() ? BigInt(quote.ratios[3]) : undefined;
  const details = checkedRepaymentDetails(route.details, { principal, closing, balance, payment, minimum, fee });
  return details === route.details ? route : { ...route, details };
}

export function checkedRepaymentDetails(details: RouteDetails | undefined, {
  principal, closing, balance, payment, minimum, fee,
}: {
  principal: bigint;
  closing: boolean;
  balance: BlockerBalance;
  payment?: bigint;
  minimum?: bigint;
  fee?: bigint;
}): RouteDetails | undefined {
  const expected = closing ? principal + CLOSE_BUFFER : principal;
  if (payment === undefined || minimum !== expected || payment < expected) {
    throw new RepaymentQuoteError('The quoted repayment changed. Refresh your position and try again.');
  }
  // Only the debt itself must be covered after the router floors the division.
  if (fee !== undefined && payment < repaymentInput(principal, false, fee)) {
    throw new RepaymentQuoteError('The payment falls short after fees. Adjust the repayment amount.');
  }
  if (amountBlocker(formatUnits(payment, 18), 18, 'fxUSD', balance)) {
    throw new RepaymentQuoteError(`Repayment requires ${formatUnits(payment, 18)} fxUSD including fees and any close buffer.`);
  }
  if (!closing) return details;
  // Only correct the pinned SDK's exact close sentinel after verifying the input.
  if (details?.colls !== '0' || details.debts !== String(-CLOSE_BUFFER)) {
    throw new RepaymentQuoteError('The position changed. Refresh and check the full withdrawal.');
  }
  return { ...details, debts: '0' };
}
