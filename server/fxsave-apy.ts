import { FX_SAVE_APY_ENDPOINT, parseFxSaveApyResponse } from '../apps/mini-app/src/lib/fxSaveApy';

const ttlSeconds = 30;
const maxBytes = 256 * 1024;

/** One public quote per Pages location. Only successful, validated reads
 * enter the shared cache. Request headers and parameters never reach the feed. */
export async function serveFxSaveApy({ request, waitUntil }: { request: Request; waitUntil: (work: Promise<unknown>) => void }) {
  const url = new URL(request.url);
  const headers = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
  if (url.search) return new Response(null, { status: 400, headers });
  const cache = (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)?.default;
  const key = new Request(new URL('/api/fxsave-apy', url.origin));
  const cached = await cache?.match(key).catch(() => undefined);
  if (cached) return new Response(cached.body, { headers: { ...headers, 'Content-Type': 'application/json' } });
  try {
    const observedAt = Date.now();
    const upstream = await fetch(FX_SAVE_APY_ENDPOINT, {
      headers: { Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(4000), cache: 'no-store',
    });
    if (!upstream.ok || !upstream.body) throw new Error('Feed unavailable');
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let json = '', bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) { await reader.cancel(); throw new Error('Feed too large'); }
      json += decoder.decode(value, { stream: true });
    }
    const quote = parseFxSaveApyResponse(JSON.parse(json + decoder.decode()), observedAt);
    if (cache) waitUntil(cache.put(key, Response.json(quote, {
      headers: { 'Cache-Control': `public, max-age=${ttlSeconds}` },
    })).catch(() => undefined));
    return Response.json(quote, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
