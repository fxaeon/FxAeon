import { strict as assert } from 'node:assert';
import test from 'node:test';
import { formatUnits } from 'viem';
import {
  checkedRepaymentDetails,
  fullWithdrawal,
  managementLimit,
  repaymentInput,
  RepaymentQuoteError,
} from '../src/app/borrow/borrowManagement';

const wad = 10n ** 18n;
const buffer = 10n ** 9n;
const fee = 2_000_000n;
const range = { min: 25_600_000_000_000_000n, max: 855_000_000_000_000_000n, source: 'live' } as const;

test('repayment accounts for the router floor, zero fees, and the close buffer before fees', () => {
  assert.equal(repaymentInput(0n, false, fee), 0n);
  assert.equal(repaymentInput(40n * wad, false, fee), 4008n * wad / 100n);
  assert.equal(repaymentInput(100n * wad, true, 0n), 100n * wad + buffer);
  assert.equal(repaymentInput(100n * wad, true, fee), 100200000001002000000n);
  const principal = wad + 1n;
  const payment = repaymentInput(principal, false, fee);
  assert.equal(payment * buffer / (buffer + fee), principal);
  assert.equal((payment - 1n) * buffer / (buffer + fee), principal - 1n);
});

test('settled wallet balance covers the actual payment even without a preview or new approval', () => {
  const principal = 50n * wad;
  const payment = principal + wad;
  const terms = { principal, payment, closing: false, minimum: principal, balance: { status: 'ready', amount: '51' } };
  const details = { debts: principal.toString() };
  assert.equal(checkedRepaymentDetails(details, terms), details);
  assert.throws(() => checkedRepaymentDetails(details, {
    ...terms, balance: { status: 'ready', amount: formatUnits(payment - 1n, 18) },
  }), /requires 51 fxUSD/);
  assert.equal(checkedRepaymentDetails(details, { ...terms, balance: { status: 'loading' } }), details);
  assert.throws(() => checkedRepaymentDetails(details, { ...terms, minimum: principal + buffer }), RepaymentQuoteError);
  assert.throws(() => checkedRepaymentDetails(details, { ...terms, payment: undefined }), RepaymentQuoteError);
});

test('one wei less than principal after fees is caught, but a rounded close that covers debt works', () => {
  const principal = wad + 1n;
  const terms = { principal, minimum: principal, fee, closing: false, balance: undefined,
    payment: repaymentInput(principal, false, fee) - 1n };
  assert.throws(() => checkedRepaymentDetails({}, terms), /falls short/);
  const close = { ...terms, closing: true, minimum: principal + buffer, payment: repaymentInput(principal, true, fee) };
  const details = { colls: '0', debts: '-1000000000' };
  assert.deepEqual(checkedRepaymentDetails(details, close), { colls: '0', debts: '0' });
  assert.equal(details.debts, '-1000000000');
  assert.throws(() => checkedRepaymentDetails(details, { ...close, minimum: principal }), /changed/);
  assert.throws(() => checkedRepaymentDetails({ ...details, colls: '1' }, close), /position changed/);
  assert.throws(() => checkedRepaymentDetails({ ...details, debts: '-1' }, close), /position changed/);
});

test('full withdrawal uses the selected token units, including accounting dust and missing rates', () => {
  for (const token of ['ETH', 'WETH', 'stETH']) assert.equal(fullWithdrawal(2n * wad, 18, token), 2n * wad);
  assert.equal(fullWithdrawal(2n * wad, 18, 'wstETH'), null);
  assert.equal(fullWithdrawal(2n * wad + 1n, 18, 'wstETH', 125n * wad / 100n), 16n * wad / 10n);
  assert.equal(fullWithdrawal(wad + 9_999_999_999n, 18, 'WBTC'), 100_000_000n);
  assert.equal(fullWithdrawal(12345678n, 8, 'WBTC'), 12345678n);
});

test('existing loans may land exactly on either live LTV boundary or close to zero', () => {
  const collateral = 2500n * wad;
  const min = 64n * wad;
  const max = 21375n * wad / 10n;
  assert.equal(managementLimit(min, collateral, range), null);
  assert.equal(managementLimit(min - 1n, collateral, range), 'low');
  assert.equal(managementLimit(max, collateral, range), null);
  assert.equal(managementLimit(max + 1n, collateral, range), 'high');
  assert.equal(managementLimit(0n, 0n, range), null);
  assert.equal(managementLimit(min, null, range), null);
  assert.equal(managementLimit(min, collateral, null), null);
  assert.equal(managementLimit(1n, collateral, { ...range, source: 'fallback' }), null);
});
