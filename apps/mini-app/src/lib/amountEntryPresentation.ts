import { decimalInputError, formatSignificantDecimal, groupDigits } from './amount';

/** Display copy only: never replaces the exact input or transaction amount. */
export function compactAmountEntry(value: string, maxDecimals: number): string | null {
  const point = value.indexOf('.');
  if (point < 0 || value.length - point <= 3) return null;
  if (decimalInputError(value, maxDecimals, { allowZero: true })) return null;
  const decimal = value.startsWith('.') ? '0' + value : value;
  const preview = formatSignificantDecimal(decimal);
  return preview.length < groupDigits(decimal).length ? preview : null;
}

/** Group the resting figure without rounding the amount that opens in the editor. */
export function formatRestingAmount(value: string): string | null {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return groupDigits(whole) + '.' + fraction.padEnd(2, '0');
}
