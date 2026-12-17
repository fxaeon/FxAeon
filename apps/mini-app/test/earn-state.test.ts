import assert from 'node:assert/strict';
import test from 'node:test';
import { claimAvailability, confirmEarnCooldown, cooldownRefreshDelayMs, createEarnReadGuard, earnCheckFailure, earnSlippageBlocker } from '../src/lib/earnState';

const pending = {
  hasPendingRedeem: true,
  pendingSharesWei: 2n,
  isCooldownComplete: false,
  redeemableAt: 2_000,
};

test('Earn read guard drops stale wallet reads and prevents automatic overlap', () => {
  const guard = createEarnReadGuard();
  const first = guard.begin();
  assert.ok(first !== null);
  assert.equal(guard.begin(), null);
  guard.invalidate();
  guard.activate();
  const second = guard.begin();
  assert.ok(second !== null);
  assert.equal(guard.isCurrent(first!), false);
  assert.equal(guard.isCurrent(second!), true);
  guard.finish(first!);
  assert.equal(guard.begin(), null, 'an old completion must not release the current read');
  guard.finish(second!);
  assert.ok(guard.begin() !== null);
});

test('a forced foreground refresh supersedes an older request', () => {
  const guard = createEarnReadGuard();
  const first = guard.begin();
  const forced = guard.begin(true);
  assert.ok(first !== null && forced !== null);
  assert.equal(guard.isCurrent(first!), false);
  assert.equal(guard.isCurrent(forced!), true);
});

test('claim requires both a positive pending amount and authoritative cooldown completion', () => {
  assert.equal(claimAvailability(undefined).status, 'unavailable');
  assert.equal(claimAvailability({ ...pending, hasPendingRedeem: false }).status, 'empty');
  assert.equal(claimAvailability({ ...pending, pendingSharesWei: 0n }).status, 'empty');
  assert.equal(claimAvailability(pending).canReview, false);
  assert.equal(claimAvailability({ ...pending, isCooldownComplete: true }).canReview, true);
});

test('a fast device clock cannot advance the SDK claim past Ethereum time', async t => {
  t.mock.method(Date, 'now', () => 1_001_000);
  const claim = { ...pending, redeemableAt: 1000, isCooldownComplete: true };
  assert.equal(await confirmEarnCooldown(claim, async () => 999n), false);
  assert.equal(await confirmEarnCooldown(claim, async () => 1000n), true);
  assert.equal(await confirmEarnCooldown(claim, async () => 1001n), true);
  await assert.rejects(confirmEarnCooldown(claim, async () => { throw new Error('timeout'); }), /timeout/);
  await assert.rejects(confirmEarnCooldown(claim, async () => 0n), /block time unavailable/);
  for (const redeemableAt of [null, NaN, 0, -1, 1.5]) {
    await assert.rejects(confirmEarnCooldown({ ...claim, redeemableAt }, async () => 1001n), /unlock time unavailable/);
  }
});

test('empty or SDK-locked requests never need another block read', async () => {
  const unexpected = async () => assert.fail('unexpected block read');
  assert.equal(await confirmEarnCooldown(pending, unexpected), false);
  assert.equal(await confirmEarnCooldown({ ...pending, isCooldownComplete: true, hasPendingRedeem: false }, unexpected), false);
  assert.equal(await confirmEarnCooldown({ ...pending, isCooldownComplete: true, pendingSharesWei: 0n }, unexpected), false);
});

test('cooldown polling is bounded and retries promptly once unlock is due', () => {
  assert.equal(cooldownRefreshDelayMs(null, 0), null);
  assert.equal(cooldownRefreshDelayMs(100, 0), 15_000);
  assert.equal(cooldownRefreshDelayMs(1, 2_000), 1_000);
  assert.equal(cooldownRefreshDelayMs(100, 99_900), 1_000);
});

test('unsigned Earn checks retain actionable and unknown safe reasons, and redact provider diagnostics', () => {
  assert.equal(earnCheckFailure('fxSAVE deposit preview must be positive'), 'No transaction was sent. The deposit preview returned zero fxSP. Check the deposit amount.');
  assert.match(earnCheckFailure(new Error('insufficient balance')), /available balance.*Check the amount/);
  assert.match(earnCheckFailure({ cause: { name: 'InsufficientFundsError' } }), /Not enough ETH/);
  assert.match(earnCheckFailure(new Error('Failed to fetch')), /No transaction was sent.*reach the network/);
  assert.match(earnCheckFailure('Transaction recipient differs from the reviewed route.'), /No transaction was sent.*recipient differs/);
  assert.equal(earnCheckFailure('https://private.invalid/key'), 'No transaction was sent. The vault check could not finish.');
});

test('invalid slippage tells the user what to change before checking the route', () => {
  assert.match(earnSlippageBlocker(2.01, false, 2)!, /at most 2%/);
  assert.match(earnSlippageBlocker(0.0000001, true, 2)!, /six decimals/);
  assert.equal(earnSlippageBlocker(0.000001, true, 2), null);
});
