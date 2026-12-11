import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const tooling = createRequire(require.resolve('wrangler/package.json'));
const { Miniflare, convertV4MiniflareOptions } = tooling('miniflare');
const { build } = tooling('esbuild');
const endpoint = 'https://api.aladdin.club/api1/concentrator_aToken_tvl_apy';
const token = '0x7743e50F534a7f9F1791DdE7dCD89F7783Eefc39';
const payload = address => Response.json({ code: 200, data: { fxSave: { address, apy: '0', tvl: '12.125' } } });

test('Pages serves a bounded, shared public quote and retries failed upstream reads', async t => {
  const bundled = await build({ stdin: {
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    contents: `
      import { onRequest } from './functions/api/fxsave-apy';
      export default { fetch(request, env, ctx) {
        if (new URL(request.url).pathname === '/inspect') {
          return caches.default.match(new URL('/api/fxsave-apy', request.url));
        }
        return onRequest({ request, waitUntil: work => ctx.waitUntil(work) });
      } };
    `,
  }, bundle: true, write: false, format: 'esm', platform: 'browser' });
  let respond;
  const calls = [];
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true, compatibilityDate: '2026-06-09', script: bundled.outputFiles[0].text,
    outboundService: request => {
      calls.push({ url: request.url, method: request.method, cookie: request.headers.get('cookie'),
        authorization: request.headers.get('authorization') });
      return respond();
    },
  }));
  t.after(() => runtime.dispose());
  const url = 'https://fxaeon.com/api/fxsave-apy';
  const get = () => runtime.dispatchFetch(url, { headers: { cookie: 'test=one', authorization: 'test' } });
  assert.equal((await runtime.dispatchFetch(url, { method: 'POST' })).status, 405);
  assert.equal((await runtime.dispatchFetch(url + '?market=test')).status, 400);
  assert.equal(calls.length, 0);
  for (respond of [
    () => payload('wrong-token'),
    async () => new Response(' '.repeat(256 * 1024) + await payload(token).text()),
    () => Response.redirect('https://example.invalid/'),
    () => new Response(null, { status: 502 }),
    async () => {
      await new Promise(resolve => setTimeout(resolve, 4500));
      return payload(token);
    },
  ]) {
    const failed = await get();
    assert.equal(failed.status, 503);
    assert.equal(failed.headers.get('cache-control'), 'no-store');
  }
  respond = () => payload(token);
  const start = Date.now();
  const first = await get();
  assert.equal(first.status, 200);
  const quote = await first.json();
  assert.ok(quote.observedAt >= start && quote.observedAt <= Date.now());
  assert.deepEqual(quote, { apy: 0, observedAt: quote.observedAt, tvlUsd: 12.125 });
  respond = () => new Response(null, { status: 503 });
  const hit = await runtime.dispatchFetch(url);
  assert.equal(hit.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await hit.json(), quote);
  const stored = await runtime.dispatchFetch('https://fxaeon.com/inspect');
  assert.equal(stored.headers.get('cache-control'), 'public, max-age=30');
  assert.deepEqual(calls, Array.from({ length: 6 }, () => ({ url: endpoint, method: 'GET', cookie: null, authorization: null })));
});
