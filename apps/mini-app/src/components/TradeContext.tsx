'use client';

import Link from 'next/link';
import { ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react';
import { useUsdPrices } from './PriceProvider';
import { ChainIcon } from './TokenIcon';
import { MissingValue } from './MissingValue';
import { MetricLabel } from './InfoHelp';
import { useTradeFundingRate } from '@/lib/fx/useTradeFundingRate';
import { poolCapacityUnits } from '@/lib/fx/poolCapacity';
import { usePoolCapacity } from '@/lib/fx/usePoolCapacity';
import { useOracleObservation } from '@/lib/fx/useOracleObservation';
import { useOracleMarketDifference } from '@/lib/fx/useOracleMarketDifference';
import { formatUnits } from 'viem';
import { formatBalanceDecimal } from '@/lib/amount';
import { tradeFundingDisplay } from '@/lib/fx/tradeFunding';
import { formatUsdPrice, USD_PRICE_MAX_AGE_MS } from '@/lib/prices';
import styles from './TradeContext.module.css';

/** Display-only, truncated capacity; the original units remain in the title. */
export function formatCapacityDisplay(amount: bigint, decimals: number): string {
  const scale = amount >= 10n ** BigInt(decimals + 9) ? 9 : amount >= 10n ** BigInt(decimals + 6) ? 6 : amount >= 10n ** BigInt(decimals + 3) ? 3 : 0;
  const exact = formatUnits(amount, decimals + scale);
  const shown = formatBalanceDecimal(exact, scale || amount >= 10n ** BigInt(decimals) ? 2 : 4);
  const approximate = !shown.startsWith('<') && shown.replaceAll(',', '') !== exact;
  return `${approximate ? '≈ ' : ''}${shown}${scale === 9 ? 'B' : scale === 6 ? 'M' : scale === 3 ? 'K' : ''}`;
}

export function formatOracleDifference(percent: number): string {
  const rounded = percent.toFixed(2);
  return `${rounded === '-0.00' ? '0.00' : percent > 0 && rounded !== '0.00' ? `+${rounded}` : rounded}%`;
}

export function TradeContext({ market, side, openPositions, positionsStatus }: {
  market: 'ETH' | 'BTC'; side: 'long' | 'short'; openPositions: number | null;
  positionsStatus: 'disconnected' | 'loading' | 'unavailable' | 'ready';
}) {
  const prices = useUsdPrices();
  const funding = useTradeFundingRate(market, side);
  const capacity = usePoolCapacity(market, side);
  const capacityUnits = poolCapacityUnits(market, side);
  const oracle = useOracleObservation(market, side);
  const oracleDifference = useOracleMarketDifference(oracle.value, prices);
  const fundingDisplay = funding.rate ? tradeFundingDisplay(funding.rate) : null;
  const fundingState = funding.rate && (funding.rate.ratio === 0n ? 'Off' : 'On');
  const observed = prices.updatedAts?.fxUSD ?? prices.updatedAt;
  const fxUSD = prices.status !== 'stale' && prices.status !== 'unavailable' && observed && Date.now() >= observed && Date.now() - observed < USD_PRICE_MAX_AGE_MS && typeof prices.prices.fxUSD === 'number' && Number.isFinite(prices.prices.fxUSD) && prices.prices.fxUSD > 0 ? prices.prices.fxUSD : undefined;
  return <div className={styles.context}>
    <section className={styles.surface} aria-labelledby="trade-conditions-title">
      <header className={styles.heading}><h2 id="trade-conditions-title">Market conditions</h2><span className={styles.caption}><ChainIcon chainId={1} size={14} />Ethereum</span></header>
      <dl className={styles.conditions}>
        <div>
          <dt><MetricLabel minimalHelp label="Funding Rate" help={fundingDisplay?.title ?? `Current gross ${side}-pool collateral charge per eight hours. The earnings offset is unverified. Variable; separate from protocol and network fees.`} /></dt>
          <dd className={styles.funding} data-funding-state={fundingState ?? 'unknown'} title={fundingDisplay?.title}>
            {fundingDisplay ? <><span>{fundingState}</span><span aria-hidden="true"> · </span>{fundingDisplay.value}</> :
              <MissingValue announce={false} width="lg" status={funding.status === 'loading' ? 'loading' : 'unavailable'} label={`${side === 'long' ? 'Long' : 'Short'} pool gross funding charge ${funding.status}`} />}
          </dd>
        </div>
        <div><dt><MetricLabel minimalHelp label="fxUSD" help="Market price of fxUSD from the app’s price feed. The protocol uses a separate oracle." /></dt><dd>{fxUSD !== undefined ? formatUsdPrice(fxUSD) : <MissingValue announce={false} width="md" status={prices.status === 'loading' ? 'loading' : 'unavailable'} label="fxUSD reference price" />}</dd></div>
        <div><dt><MetricLabel minimalHelp label="Pool capacity" help="Remaining collateral and debt capacity from the selected pool manager. These are separate protocol ceilings, not a maximum trade amount. K, M and B mean thousand, million and billion; approximate values are rounded down. Short debt room uses normalized 18-decimal accounting units; ETH shorts are shown in stETH equivalent. Review checks the route, balances and current limits." /></dt><dd title={capacity.value ? `${formatUnits(capacity.value.collateralRemaining, capacityUnits.collateralDecimals)} ${capacityUnits.collateralSymbol}` : undefined}>{capacity.value ? <>{formatCapacityDisplay(capacity.value.collateralRemaining, capacityUnits.collateralDecimals)} {capacityUnits.collateralSymbol}</> : <MissingValue announce={false} width="lg" status={capacity.status === 'loading' ? 'loading' : 'unavailable'} label="Remaining pool collateral capacity" />}</dd></div>
        <div><dt>{side === 'long' ? 'Mintable debt room' : 'Remaining debt room'}</dt><dd title={capacity.value ? `${formatUnits(capacity.value.debtRemaining, capacityUnits.debtDecimals)} ${capacityUnits.debtSymbol}` : undefined}>
          {capacity.value ? <>{formatCapacityDisplay(capacity.value.debtRemaining, capacityUnits.debtDecimals)} {capacityUnits.debtSymbol}</> : <MissingValue announce={false} width="lg" status={capacity.status === 'loading' ? 'loading' : 'unavailable'} label="Remaining pool debt capacity" />}</dd></div>
        <div><dt><MetricLabel minimalHelp label="Oracle difference" help="The selected pool's anchor oracle price relative to the market USD quote for the same token: (oracle ÷ market − 1) × 100. ETH long compares stETH; ETH short inverts its oracle to USD/wstETH. BTC compares WBTC. Oracle reads expire after 60 seconds; market quotes and observation times must be within five minutes. This comparison is separate from the pool's liquidation price." /></dt><dd>{oracleDifference ? formatOracleDifference(oracleDifference.percent) : <MissingValue announce={false} width="md" status={oracle.status === 'loading' || prices.status === 'loading' ? 'loading' : 'unavailable'} label="Oracle and token market price difference" />}</dd></div>
      </dl>
    </section>
    <details className={styles.protection}><summary><ShieldCheck size={19} />How protection works<ChevronDown size={17} /></summary><div className={styles.protectionBody}><p className={styles.note}>When a position reaches its rebalance threshold, f(x) can reduce its leverage. Even after rebalancing, losses and liquidation remain possible.</p><Link href="/docs/guide/trade">How rebalancing works <ChevronRight size={15} /></Link></div></details>
    {positionsStatus !== 'disconnected' && <section className={`${styles.surface} ${styles.exposure}`} aria-labelledby="trade-exposure-title"><header className={styles.heading}><h2 id="trade-exposure-title">Your existing exposure</h2>{!(positionsStatus === 'ready' && openPositions === 0) && <Link href="/positions">View positions <ChevronRight size={15} /></Link>}</header><p className={styles.note}>{positionsStatus === 'ready' && openPositions !== null ? openPositions === 0 ? `No open ${market} positions.` : `${openPositions} open ${market} position${openPositions === 1 ? '' : 's'}, across long and short. Review your positions before adding exposure.` : <MissingValue announce={false} width="xl" status={positionsStatus === 'loading' ? 'loading' : 'unavailable'} label={positionsStatus === 'loading' ? 'Loading existing exposure' : 'Existing exposure unavailable'} />}</p></section>}

  </div>;
}
