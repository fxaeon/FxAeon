import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UiPosition } from '../src/app/trade/fxUi';
import { positionShareCard, positionShareFilename } from '../src/lib/positionShare';

const position: UiPosition = { market: 'ETH', side: 'long', info: {
  positionId: 789123, rawColls: 12345n, rawCollsDecimals: 3, rawCollsToken: 'ETH',
  rawDebts: 99n, rawDebtsDecimals: 18, rawDebtsToken: 'fxUSD', currentLeverage: 2, lsdLeverage: 1.5,
} };
const options = { date: new Date('2026-05-02T19:31:27Z'), borrow: false, stale: false, includeCollateral: false,
  pnlBps: 0n, ltv: '≈ 41.2%', brake: null };

test('public image data omits position identity and size, including its filename', () => {
  const card = positionShareCard(position, options);
  assert.deepEqual(card.primary, { label: 'Estimated PnL', value: '0.00%' });
  assert.equal(card.collateral, null);
  assert.doesNotMatch(JSON.stringify(card), /789123|12345|12\.345/);
  assert.equal(positionShareFilename(card), 'fxaeon-eth-long-2026-05-02-pepe.png');
  assert.equal(positionShareCard(position, { ...options, includeCollateral: true }).collateral?.value, '12.345 stETH');
});

test('trade artwork follows signed PnL on both sides and distinguishes flat, missing and stale reads', () => {
  for (const side of ['long', 'short'] as const) {
    for (const [pnlBps, artwork] of [
      [-1_001n, 'this-is-fine'], [-1_000n, 'this-is-fine'], [-999n, 'wojak'], [-1n, 'wojak'],
      [0n, 'pepe'], [1n, 'doge'], [999n, 'doge'], [1_000n, 'gigachad'], [1_001n, 'gigachad'],
      [null, 'keyboard-cat'],
    ] as const) {
      const card = positionShareCard({ ...position, side }, { ...options, pnlBps });
      assert.equal(card.meme, artwork);
      assert.equal(positionShareFilename(card), `fxaeon-eth-${side}-2026-05-02-${artwork}.png`);
    }
  }
  assert.equal(positionShareCard(position, { ...options, stale: true, pnlBps: 2000n }).meme, 'keyboard-cat');
});

test('borrow always uses the branded card for clear, reached, unavailable and debt-free states', () => {
  const borrow = { ...options, borrow: true, pnlBps: 2000n };
  const brake = { state: 'clear' as const, fill: .5, rebalanceAt: .8, liquidateAt: .9, rebalanceMovePercent: null, liquidateMovePercent: null,
    rebalancePrice: null, liquidatePrice: null, rebalancePoolPrice: null, liquidatePoolPrice: null };
  for (const state of ['clear', 'rebalance', 'liquidation'] as const) {
    const card = positionShareCard(position, { ...borrow, brake: { ...brake, state } });
    assert.equal(card.meme, null);
    assert.equal(positionShareFilename(card), 'fxaeon-eth-borrow-2026-05-02-classic.png');
  }
  assert.equal(positionShareCard(position, borrow).meme, null);
  assert.equal(positionShareCard(position, { ...borrow, brake, stale: true }).meme, null);
  const noDebt = { ...position, info: { ...position.info, rawDebts: 0n } };
  assert.equal(positionShareCard(noDebt, borrow).meme, null);
});

test('missing short PnL yields to the actual short leverage, and stale reads never supply figures', () => {
  const short = { ...position, side: 'short' as const };
  const card = positionShareCard(short, { ...options, pnlBps: null });
  assert.deepEqual(card.primary, { label: 'Current leverage', value: '1.50×' });
  assert.deepEqual(card.facts[0], { label: 'Estimated PnL', value: 'Unavailable' });
  const stale = positionShareCard(position, { ...options, stale: true, includeCollateral: true });
  assert.ok([stale.primary, ...stale.facts, stale.collateral].every(fact => fact?.value === 'Unavailable'));
});

test('borrow export keeps threshold price basis distinct from the market and rejects unknown token labels', () => {
  const brake = { state: 'clear' as const, fill: .5, rebalanceAt: .8, liquidateAt: .9, rebalanceMovePercent: null, liquidateMovePercent: null,
    rebalancePrice: null, liquidatePrice: null, rebalancePoolPrice: 1500, liquidatePoolPrice: null };
  const card = positionShareCard(position, { ...options, borrow: true, brake });
  assert.equal(card.primary.value, options.ltv);
  assert.match(card.facts[1].value, /\$1,500 \/ stETH$/);
  assert.match(positionShareCard(position, { ...options, brake: { ...brake, rebalancePrice: 1520 } }).facts[1].value, /\$1,520 \/ ETH$/);
  const unknown = { ...position, market: 'BTC' as const, info: { ...position.info, rawCollsToken: '0xPrivate' } };
  assert.doesNotMatch(JSON.stringify(positionShareCard(unknown, { ...options, borrow: true, includeCollateral: true })), /0xPrivate|12\.345/);
});
