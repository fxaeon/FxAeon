export const BORROW_HISTORY_API = '/api/borrow-funding-history';
export const BORROW_HISTORY_PAGES_HOST = /^(?:fxaeon\.com|(?:[a-z0-9-]+\.)?fxaeon\.pages\.dev)$/;

export function borrowEntryCollateral(search: string) {
  const params = new URLSearchParams(search);
  if (params.has('fxDraft') || params.has('position')) return undefined;
  const assets = params.getAll('collateral');
  if (assets.length === 1 && (assets[0] === 'WBTC' || assets[0] === 'wstETH')) return assets[0];
  return 'ETH';
}
