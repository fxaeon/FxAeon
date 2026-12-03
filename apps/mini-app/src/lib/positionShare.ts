import type { UiPosition } from '@/app/trade/fxUi';
import { positionLeveragePresentation, positionTokenPresentation } from './positionPresentation';
import { positionCollateralSymbol } from './positionUnits';
import { brakeThresholdText, type BrakeView } from './positionBrake';
import { formatPnlPercent } from './positionCostBasis';
import type { ExportMeme } from './exportMeme';

type Fact = { label: string; value: string };
export const POSITION_SHARE_SIZE = 1080;
const STRONG_PNL_BPS = 1_000n; // 10% estimated position PnL in either direction.

function performanceArtwork(pnlBps: bigint | null): ExportMeme {
  if (pnlBps === null) return 'keyboard-cat';
  if (pnlBps >= STRONG_PNL_BPS) return 'gigachad';
  if (pnlBps <= -STRONG_PNL_BPS) return 'this-is-fine';
  if (pnlBps > 0n) return 'doge';
  if (pnlBps < 0n) return 'wojak';
  return 'pepe';
}

export interface PositionShareCard {
  market: UiPosition['market'];
  kind: 'Long' | 'Short' | 'Borrow';
  day: string;
  meme: ExportMeme | null;
  primary: Fact;
  facts: [Fact, Fact];
  collateral: Fact | null;
}

/** Only these display fields cross into the image, its text alternative and filename. */
export function positionShareCard(position: UiPosition, options: {
  borrow: boolean; stale: boolean; includeCollateral: boolean; date: Date;
  pnlBps: bigint | null; ltv: string | null; brake: BrakeView | null;
}): PositionShareCard {
  const { borrow, stale, includeCollateral, date, pnlBps, ltv, brake } = options;
  const missing = 'Unavailable';
  const symbol = positionCollateralSymbol(position);
  const collateralUnit = ['fxUSD', 'stETH', 'wstETH', 'WBTC', 'ETH', 'WETH', 'BTC'].includes(symbol) ? symbol : null;
  let rebalance = missing;
  if (!stale) {
    if (position.info.rawDebts === 0n) rebalance = 'No debt';
    else if (brake && brake.state !== 'clear') rebalance = 'Reached';
    else if (brake) {
      const threshold = brakeThresholdText(brake, 'rebalance', position.market);
      if (threshold) rebalance = brake.rebalancePrice !== null ? threshold + ' / ' + position.market : threshold;
    }
  }
  const leverage = positionLeveragePresentation(position);
  const leverageFact = { label: 'Current leverage', value: stale || leverage.state === 'unavailable' ? missing : leverage.text };
  const pnl = { label: 'Estimated PnL', value: !stale && pnlBps !== null ? formatPnlPercent(pnlBps) : missing };
  const leadWithLeverage = pnl.value === missing && leverageFact.value !== missing;
  const amount = includeCollateral && !stale && collateralUnit
    ? positionTokenPresentation(position.info.rawColls, position.info.rawCollsDecimals, true) : null;
  return {
    market: position.market, kind: borrow ? 'Borrow' : position.side === 'long' ? 'Long' : 'Short',
    day: date.toISOString().slice(0, 10),
    meme: borrow ? null : performanceArtwork(stale ? null : pnlBps),
    primary: borrow
      ? { label: 'Loan-to-value', value: !stale && ltv !== null ? ltv : missing }
      : leadWithLeverage ? leverageFact : pnl,
    facts: [
      borrow ? { label: 'Collateral asset', value: collateralUnit ?? missing }
        : leadWithLeverage ? pnl : leverageFact,
      { label: 'Est. rebalance price', value: rebalance },
    ],
    collateral: includeCollateral ? { label: 'Collateral amount', value: amount?.exact != null ? amount.text + ' ' + collateralUnit : missing } : null,
  };
}

export function positionShareFilename(card: PositionShareCard) {
  return `fxaeon-${card.market.toLowerCase()}-${card.kind.toLowerCase()}-${card.day}-${card.meme ?? 'classic'}.png`;
}
