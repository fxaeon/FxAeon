import { BORROW_HISTORY_EDGE_TTL_MS, BORROW_HISTORY_MAX_INDEX_AGE_SECONDS, readAnnualBorrowIndex } from '../apps/mini-app/src/lib/fx/borrowFundingHistory';

/** Two public cache keys per origin. Only complete verified yearly windows enter the cache. */
export async function serveBorrowFundingHistory({ request, waitUntil }: { request: Request; waitUntil: (work: Promise<unknown>) => void }) {
  const url = new URL(request.url);
  const headers = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
  const market = url.searchParams.get('market');
  if ((market !== 'ETH' && market !== 'BTC') || url.search !== '?market=' + market) return new Response(null, { status: 400, headers });

  const key = new Request(url.origin + '/api/borrow-funding-history?market=' + market);
  const cache = (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)?.default;
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) {
    const remaining = Math.floor((Date.parse(hit.headers.get('Expires') ?? '') - Date.now()) / 1000);
    if (remaining > 0) return new Response(hit.body, { headers: {
      'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${remaining}`, 'Expires': hit.headers.get('Expires')!,
    } });
  }
  try {
    const readAt = Date.now();
    const snapshot = await readAnnualBorrowIndex(market, readAt);
    const expiresAt = Math.min(readAt + BORROW_HISTORY_EDGE_TTL_MS, (snapshot.indexedAt + BORROW_HISTORY_MAX_INDEX_AGE_SECONDS) * 1000);
    const ttl = Math.floor((expiresAt - Date.now()) / 1000);
    if (ttl <= 0) throw new Error('Expired funding history');
    const response = new Response(snapshot.body, { headers: {
      'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}`, 'Expires': new Date(expiresAt).toUTCString(),
    } });
    if (cache) waitUntil(cache.put(key, response.clone()).catch(() => undefined));
    return response;
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
