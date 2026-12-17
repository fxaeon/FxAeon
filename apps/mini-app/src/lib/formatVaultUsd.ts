const compactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact',
  minimumFractionDigits: 0, maximumFractionDigits: 2,
});

export function formatVaultUsd(value: number): string {
  return compactUsd.format(value);
}
