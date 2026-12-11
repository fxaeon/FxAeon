import type { FxSdkMarket } from './tokens';
import { isLocalForkMode } from './config';

/** Public funding index used by https://fx.aladdin.club/v2/fxmint Advanced.
 * Verified against its deployed fxmint-da8f9e44ac276187.js bundle (2026-10-24).
 * Snapshots are annual 1e18 ratios; the official chart divides by 365 * 3.
 * These are gross collateral charges, not yield or the net short-pool offset. */
export const BORROW_FUNDING_HISTORY_URL = 'https://api.goldsky.com/api/public/project_cmgz5g9sl0065xhp2aqd9c6sv/subgraphs/fx-v2-funding/v0.0.2/gn';
export type BorrowFundingHistoryRange = '1M' | '3M' | '6M' | '1Y' | 'All';
export const BORROW_FUNDING_HISTORY_RANGE_SECONDS: Readonly<Record<Exclude<BorrowFundingHistoryRange, 'All'>, number>> = {
  '1M': 30 * 86_400,
  '3M': 90 * 86_400,
  '6M': 180 * 86_400,
  '1Y': 365 * 86_400,
};
const PAGE_SIZE = 1000;
const MAX_PAGES = 8;
export const BORROW_HISTORY_MAX_INDEX_AGE_SECONDS = 24 * 60 * 60;

export type BorrowFundingSnapshot = { timestamp: number; ratio: bigint };
export type BorrowFundingHistory = {
  market: FxSdkMarket;
  snapshots: BorrowFundingSnapshot[];
  startAt: number;
  /** End at the index's verified block, never extend a historical rate to now. */
  endAt: number;
  indexedAt: number;
  /** Time-weighted annual charge across the complete covered interval. */
  averageRatio: bigint | null;
};

const record = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
function uint(value: unknown): bigint {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,77})$/.test(value)) throw new Error('Funding history contains invalid numbers');
  const parsed = BigInt(value);
  if (parsed >= 2n ** 256n) throw new Error('Funding history contains invalid numbers');
  return parsed;
}

function parseSnapshot(value: unknown, type: string, endAt: number): BorrowFundingSnapshot {
  const row = record(value);
  if (record(row?.fundingId)?.type !== type) throw new Error('Funding history market does not match');
  const timestamp = Number(uint(row?.timestamp));
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > endAt) throw new Error('Funding history contains an invalid timestamp');
  return { timestamp, ratio: uint(row?.fundingRate) };
}

/** Stepwise integration of rate snapshots; no interpolation across missing coverage. */
export function averageBorrowFundingRatio(snapshots: readonly BorrowFundingSnapshot[], startAt: number, endAt: number): bigint | null {
  if (!snapshots.length || snapshots[0].timestamp > startAt || endAt <= startAt) return null;
  let cursor = startAt;
  let ratio = snapshots[0].ratio;
  let weighted = 0n;
  for (const row of snapshots) {
    if (row.timestamp <= startAt) { ratio = row.ratio; continue; }
    if (row.timestamp > endAt) break;
    weighted += ratio * BigInt(row.timestamp - cursor);
    cursor = row.timestamp;
    ratio = row.ratio;
  }
  weighted += ratio * BigInt(endAt - cursor);
  return weighted / BigInt(endAt - startAt);
}

const maxStoredRows = PAGE_SIZE * MAX_PAGES;
// Each pair holds a Unix timestamp and up to 78 decimal digits of uint256.
const maxStoredLength = 1024 + 104 * maxStoredRows;
const snapshotKey = (market: FxSdkMarket, range: BorrowFundingHistoryRange) =>
  `fxaeon:1:borrow-funding:v1:${BORROW_FUNDING_HISTORY_URL}:${market}:${range}`;
const positiveInteger = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Synchronous, display-only seed. Reconstruct the original verified window
 * and mean from observations without extending the last rate to the visit time. */
export function readBorrowFundingSnapshot(market: FxSdkMarket, range: BorrowFundingHistoryRange, now = Date.now()):
  { history: BorrowFundingHistory; readAt: number } | undefined {
  if (typeof window === 'undefined' || isLocalForkMode()) return;
  if ((market !== 'ETH' && market !== 'BTC') || (range !== 'All' && !Object.hasOwn(BORROW_FUNDING_HISTORY_RANGE_SECONDS, range))) return;
  try {
    const raw = window.localStorage.getItem(snapshotKey(market, range));
    if (!raw || raw.length > maxStoredLength) return;
    const saved = record(JSON.parse(raw));
    if (!saved || saved.market !== market || saved.range !== range) return;
    const { readAt, indexedAt, rows } = saved;
    if (!positiveInteger(readAt) || readAt > now || !positiveInteger(indexedAt)
      || !Array.isArray(rows) || !rows.length || rows.length > maxStoredRows) return;
    const at = Math.floor(readAt / 1000);
    const start = range === 'All' ? 1 : at - BORROW_FUNDING_HISTORY_RANGE_SECONDS[range];
    if (indexedAt <= start || indexedAt > at + 60 || now >= (indexedAt + BORROW_HISTORY_MAX_INDEX_AGE_SECONDS) * 1000) return;
    const endAt = Math.min(at, indexedAt);
    const snapshots: BorrowFundingSnapshot[] = [];
    let previous = 0;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 2) return;
      const [timestamp, ratio] = row;
      if (!positiveInteger(timestamp) || timestamp > endAt || timestamp < previous || (previous > 0 && timestamp < start)) return;
      snapshots.push({ timestamp, ratio: uint(ratio) });
      previous = timestamp;
    }
    const startAt = Math.max(start, snapshots[0].timestamp);
    return { readAt, history: { market, indexedAt, startAt, endAt, snapshots, averageRatio: averageBorrowFundingRatio(snapshots, startAt, endAt) } };
  } catch { return; }
}

function saveFundingSnapshot(market: FxSdkMarket, range: BorrowFundingHistoryRange, readAt: number, indexedAt: number, snapshots: BorrowFundingSnapshot[]) {
  if (typeof window === 'undefined' || isLocalForkMode()) return;
  try {
    const previous = readBorrowFundingSnapshot(market, range);
    if (previous && (previous.history.indexedAt > indexedAt || (previous.history.indexedAt === indexedAt && previous.readAt > readAt))) return;
    const rows = snapshots.map(({ timestamp, ratio }) => [timestamp, ratio.toString()]);
    window.localStorage.setItem(snapshotKey(market, range), JSON.stringify({ market, range, readAt, indexedAt, rows }));
  } catch { /* Storage is optional. Return the verified network result. */ }
}

type ReadOptions = { fetch?: typeof fetch; now?: number; signal?: AbortSignal; deadlineMs?: number; range?: BorrowFundingHistoryRange };
let startup: { market: FxSdkMarket; controller: AbortController; result: Promise<BorrowFundingHistory>; started: number } | undefined;

/** The provider loading shell can start the public yearly index read before
 * the wallet mounts. Position and draft links need the live market selection. */
export function warmBorrowFundingHistory(search: string) {
  if (isLocalForkMode() || document.visibilityState !== 'visible' || !navigator.onLine) return;
  const params = new URLSearchParams(search);
  if (params.has('position') || params.has('fxDraft')) return;
  const market = params.getAll('collateral').length === 1 && params.get('collateral') === 'WBTC' ? 'BTC' : 'ETH';
  const started = Date.now();
  const saved = readBorrowFundingSnapshot(market, '1Y', started);
  if (saved && started - saved.readAt < 300_000) return;
  if (startup?.market === market && started - startup.started < 12_000 && !startup.controller.signal.aborted) return;
  startup?.controller.abort();
  const controller = new AbortController();
  const result = fetchHistory(market, { range: '1Y', signal: controller.signal });
  startup = { market, controller, result, started };
  const suspend = () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine) controller.abort();
  };
  document.addEventListener('visibilitychange', suspend);
  window.addEventListener('offline', suspend);
  void result.catch(() => {
    if (startup?.result === result) startup = undefined;
  }).finally(() => {
    document.removeEventListener('visibilitychange', suspend);
    window.removeEventListener('offline', suspend);
  });
}

export async function readBorrowFundingHistory(market: FxSdkMarket, options: ReadOptions = {}): Promise<BorrowFundingHistory> {
  const warm = startup;
  if (!warm || warm.market !== market || (options.range ?? '1Y') !== '1Y' || options.fetch || options.now !== undefined
    || options.deadlineMs !== undefined || warm.controller.signal.aborted || Date.now() - warm.started >= 12_000) {
    return fetchHistory(market, options);
  }
  options.signal?.throwIfAborted();
  startup = undefined;
  const cancel = () => warm.controller.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', cancel, { once: true });
  try { return await warm.result; }
  finally { options.signal?.removeEventListener('abort', cancel); }
}

/** Bounded, cancellable, read-only history with exact market identities and
 * pagination pinned to one index block, so concurrent updates cannot drop rows. */
async function fetchHistory(market: FxSdkMarket, options: ReadOptions): Promise<BorrowFundingHistory> {
  if (market !== 'ETH' && market !== 'BTC') throw new Error('Funding history market unavailable');
  const readAt = options.now ?? Date.now();
  const now = Math.floor(readAt / 1000);
  const range = options.range ?? '1Y';
  if (range !== 'All' && !Object.hasOwn(BORROW_FUNDING_HISTORY_RANGE_SECONDS, range)) throw new Error('Funding history range unavailable');
  // Unix timestamp 1 includes every indexed record without asking the indexer
  // for a predecessor that cannot exist before the beginning of time.
  const startAt = range === 'All' ? 1 : now - BORROW_FUNDING_HISTORY_RANGE_SECONDS[range];
  const type = market === 'ETH' ? 'wstETH' : 'WBTC';
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  const timer = setTimeout(() => controller.abort(), options.deadlineMs ?? 12_000);
  try {
    const request = async (query: string) => {
      const response = await (options.fetch ?? fetch)(BORROW_FUNDING_HISTORY_URL, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query }), signal: controller.signal,
      });
      if (!response.ok) throw new Error('Funding history is unavailable');
      const result = record(await response.json());
      const data = record(result?.data);
      if (result?.errors || !data) throw new Error('Funding history is unavailable');
      return data;
    };
    const fields = 'fundingRate timestamp fundingId { type }';
    const previousField = range === 'All' ? '' : `previous: snapshots(first: 1, orderBy: timestamp, orderDirection: desc, where: {timestamp_lt: "${startAt}", fundingId_: {type: "${type}"}}) { ${fields} }`;
    const initial = await request(`{ _meta { block { number timestamp } hasIndexingErrors } ${previousField} snapshots(first: ${PAGE_SIZE}, orderBy: timestamp, orderDirection: asc, where: {timestamp_gte: "${startAt}", fundingId_: {type: "${type}"}}) { ${fields} } }`);
    const meta = record(initial._meta);
    const block = record(meta?.block);
    const indexedAt = block?.timestamp;
    const blockNumber = block?.number;
    if (meta?.hasIndexingErrors !== false || typeof indexedAt !== 'number' || !Number.isSafeInteger(indexedAt)
      || indexedAt <= startAt || indexedAt > now + 60 || now - indexedAt >= BORROW_HISTORY_MAX_INDEX_AGE_SECONDS
      || typeof blockNumber !== 'number' || !Number.isSafeInteger(blockNumber) || blockNumber <= 0) throw new Error('Funding history index is not current');
    const endAt = Math.min(indexedAt, now);
    const previous = range === 'All' ? [] : initial.previous;
    if (!Array.isArray(previous) || previous.length > 1 || !Array.isArray(initial.snapshots)) throw new Error('Funding history is incomplete');
    const rows: BorrowFundingSnapshot[] = previous.map(value => parseSnapshot(value, type, endAt));
    if (rows.some(row => row.timestamp >= startAt)) throw new Error('Funding history baseline is invalid');
    let page = initial.snapshots;
    for (let index = 0; index < MAX_PAGES; index += 1) {
      if (page.length > PAGE_SIZE) throw new Error('Funding history is incomplete');
      for (const value of page) {
        const row = parseSnapshot(value, type, endAt);
        if (row.timestamp < startAt || (rows.length && row.timestamp < rows[rows.length - 1].timestamp)) throw new Error('Funding history is out of order');
        rows.push(row);
      }
      if (page.length < PAGE_SIZE) {
        if (!rows.length) throw new Error('Funding history has no observations');
        const coveredStart = Math.max(startAt, rows[0].timestamp);
        if (!options.fetch && !controller.signal.aborted) saveFundingSnapshot(market, range, readAt, indexedAt, rows);
        return { market, snapshots: rows, startAt: coveredStart, endAt, indexedAt, averageRatio: averageBorrowFundingRatio(rows, coveredStart, endAt) };
      }
      if (index === MAX_PAGES - 1) throw new Error('Funding history exceeds the supported window');
      const next = await request(`{ snapshots(first: ${PAGE_SIZE}, skip: ${(index + 1) * PAGE_SIZE}, block: {number: ${blockNumber}}, orderBy: timestamp, orderDirection: asc, where: {timestamp_gte: "${startAt}", fundingId_: {type: "${type}"}}) { ${fields} } }`);
      if (!Array.isArray(next.snapshots)) throw new Error('Funding history is incomplete');
      page = next.snapshots;
    }
    throw new Error('Funding history is incomplete');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
}
