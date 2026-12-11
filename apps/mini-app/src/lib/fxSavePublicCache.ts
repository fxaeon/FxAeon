import type { FxSaveConfig } from './fx/readFacade';
import { isLocalForkMode } from './fx/config';
import { FX_SAVE_APY_ENDPOINT, FX_SAVE_TOKEN_ADDRESS, type FxSaveApyResponse } from './fxSaveApy';
import { fxSaveApyObservationIsCurrent, fxSaveObservationIsCurrent } from './fxSaveApyCache';

const vaultKey = `fxaeon:1:${FX_SAVE_TOKEN_ADDRESS.toLowerCase()}`;
export const FX_SAVE_MARKET_KEY = `${vaultKey}:market:v1:${FX_SAVE_APY_ENDPOINT}`;
export const FX_SAVE_CONFIG_KEY = `${vaultKey}:sdk:getFxSaveConfig:v1`;
export const FX_SAVE_CONFIG_MAX_AGE_MS = 5 * 60_000;
export type FxSaveConfigSnapshot = { observedAt: number; config: FxSaveConfig };

function readRecord(key: string): Record<string, unknown> | null {
  if (typeof window === 'undefined' || isLocalForkMode()) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw || raw.length > 2048) return null;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

function writeRecord(key: string, record: object) {
  if (typeof window === 'undefined' || isLocalForkMode()) return;
  try { window.localStorage.setItem(key, JSON.stringify(record)); }
  catch { /* Live reads still work when storage is unavailable. */ }
}

export function readFxSaveMarket(now = Date.now()): FxSaveApyResponse | null {
  const record = readRecord(FX_SAVE_MARKET_KEY);
  if (!record || typeof record.apy !== 'number' || typeof record.observedAt !== 'number'
    || (record.tvlUsd !== undefined && typeof record.tvlUsd !== 'number')) return null;
  const quote = { apy: record.apy, observedAt: record.observedAt, ...(record.tvlUsd !== undefined && { tvlUsd: record.tvlUsd }) };
  return fxSaveApyObservationIsCurrent(quote, now) ? quote : null;
}

export function saveFxSaveMarket({ apy, tvlUsd, observedAt }: FxSaveApyResponse) {
  const quote = { apy, tvlUsd, observedAt };
  if (fxSaveApyObservationIsCurrent(quote)) writeRecord(FX_SAVE_MARKET_KEY, quote);
}

const uint256Max = (1n << 256n) - 1n;
const limits = {
  totalSupplyWei: uint256Max, totalAssetsWei: uint256Max, threshold: uint256Max,
  cooldownPeriodSeconds: uint256Max, instantRedeemFeeRatio: 10n ** 18n,
  expenseRatio: 10n ** 9n, harvesterRatio: 10n ** 9n,
} satisfies Record<keyof FxSaveConfig, bigint>;
const fields = Object.keys(limits) as (keyof FxSaveConfig)[];

/** Only the allowlisted public integers cross the storage boundary. */
export function saveFxSaveConfig({ observedAt, config }: FxSaveConfigSnapshot) {
  if (!fxSaveObservationIsCurrent(observedAt, Date.now(), FX_SAVE_CONFIG_MAX_AGE_MS)) return;
  const encoded: Partial<Record<keyof FxSaveConfig, string>> = {};
  for (const field of fields) {
    const value = config[field];
    if (typeof value !== 'bigint' || value < 0n || value > limits[field]) return;
    encoded[field] = value.toString();
  }
  writeRecord(FX_SAVE_CONFIG_KEY, { observedAt, config: encoded });
}

export function readFxSaveConfig(now = Date.now()): FxSaveConfigSnapshot | null {
  const record = readRecord(FX_SAVE_CONFIG_KEY);
  if (!record || !fxSaveObservationIsCurrent(record.observedAt, now, FX_SAVE_CONFIG_MAX_AGE_MS)
    || !record.config || typeof record.config !== 'object') return null;
  const encoded = record.config as Record<string, unknown>;
  const config = {} as FxSaveConfig;
  for (const field of fields) {
    const value = encoded[field];
    if (typeof value !== 'string' || !/^(0|[1-9]\d{0,77})$/.test(value)) return null;
    const n = BigInt(value);
    if (n > limits[field]) return null;
    config[field] = n;
  }
  return { observedAt: record.observedAt, config };
}
