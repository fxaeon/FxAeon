import { isLocalForkMode } from './fx/config';
import { FX_SAVE_TOKEN_ADDRESS } from './fxSaveApy';
import { HISTORY_DAY_MS as day, HISTORY_TARGET_TOLERANCE_MS as tolerance, RETURN_WINDOW_MS, type NavHistoryPoint, type SharePricePoint } from './fxSavePerformance';

const maxAge = 7 * day;
const maxBytes = 32_768;
export type NavSeed = {
  version: 1; chainId: 1; contract: string; generatedAt: number;
  finalized: { number: number; hash: string; timestamp: number };
  points: NavHistoryPoint[];
};

function point(value: unknown): value is SharePricePoint {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<SharePricePoint>;
  return typeof p.timestamp === 'number' && Number.isSafeInteger(p.timestamp) && p.timestamp % 1000 === 0
    && typeof p.price === 'number' && Number.isFinite(p.price) && p.price > 0 && p.price < 10;
}

export function validateNavSeed(value: unknown, now: number): NavSeed | undefined {
  if (!value || typeof value !== 'object') return;
  const s = value as Partial<NavSeed>;
  const f = s.finalized;
  if (s.version !== 1 || s.chainId !== 1 || s.contract !== FX_SAVE_TOKEN_ADDRESS
    || typeof s.generatedAt !== 'number' || !Number.isSafeInteger(s.generatedAt)
    || s.generatedAt > now || now - s.generatedAt >= maxAge || !f
    || !Number.isSafeInteger(f.number) || f.number < 1_000_000 || typeof f.hash !== 'string' || !/^0x[0-9a-f]{64}$/i.test(f.hash)
    || !Number.isSafeInteger(f.timestamp) || f.timestamp % 1000 !== 0 || f.timestamp > s.generatedAt
    || s.generatedAt - f.timestamp > 30 * 60_000 || !Array.isArray(s.points) || s.points.length !== 121) return;
  const boundary = Math.floor(f.timestamp / day) * day;
  const prices = new Map<number, number>();
  const inWindow = (p: unknown, target: number) => {
    if (!point(p) || p.timestamp > target || target - p.timestamp > tolerance) return false;
    if (prices.has(p.timestamp) && prices.get(p.timestamp) !== p.price) return false;
    prices.set(p.timestamp, p.price);
    return true;
  };
  for (const [index, p] of s.points.entries()) {
    if (!inWindow(p, boundary - (120 - index) * day)) return;
    if (index >= 30 ? !inWindow(p.windowStart, p.timestamp - RETURN_WINDOW_MS) : p.windowStart !== undefined) return;
  }
  return s as NavSeed;
}

export const seedPath = (boundary: number) => `/data/fxsave-nav-1-v1-${boundary}.json`;
let pending: Promise<NavSeed | undefined> | undefined;
let retryAfter = 0;

async function download(boundary: number): Promise<NavSeed | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1250);
  try {
    const response = await fetch(seedPath(boundary), { signal: controller.signal, credentials: 'omit', redirect: 'error' });
    if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/json')
      || Number(response.headers.get('content-length')) > maxBytes) return;
    const reader = response.body.getReader();
    const bytes = new Uint8Array(maxBytes);
    let length = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > maxBytes) return;
      bytes.set(value, length);
      length += value.length;
    }
    const seed = validateNavSeed(JSON.parse(new TextDecoder().decode(bytes.subarray(0, length))), Date.now());
    if (seed && Math.floor(seed.finalized.timestamp / day) * day === boundary) return seed;
  } catch { /* The archive reader handles an absent or unavailable deployment asset. */ }
  finally { clearTimeout(timer); controller.abort(); }
}

/** Only production exports with a successfully generated asset advertise its UTC boundary. */
export async function readDeploymentNavSeed(): Promise<NavSeed | undefined> {
  if (typeof window === 'undefined' || isLocalForkMode()) return;
  // Next replaces this literal access in advertised builds, including in WebViews without a global process.
  const boundary = Number(process.env.NEXT_PUBLIC_FXSAVE_NAV_SEED_DAY);
  const now = Date.now();
  if (!Number.isSafeInteger(boundary) || boundary % day !== 0
    || boundary <= 0 || boundary > now || now - boundary >= maxAge || now < retryAfter) return;
  pending ??= download(boundary).then(seed => {
    if (!seed) { pending = undefined; retryAfter = Date.now() + 60_000; }
    return seed;
  });
  return pending;
}
