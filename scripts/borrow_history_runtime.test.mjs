import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const wrangler = createRequire(import.meta.url).resolve('wrangler/package.json');
const { Miniflare, convertV4MiniflareOptions } = createRequire(wrangler)('miniflare');
const path = '/api/borrow-funding-history';

test('the packaged Pages route isolates markets, caches verified pages and bounds an upstream stall', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fxaeon-borrow-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const routes = join(dir, '_routes.json');
  const config = await readFile(join(root, 'wrangler.toml'), 'utf8');
  const compatibilityDate = /^compatibility_date\s*=\s*"([^"]+)"/m.exec(config)[1];
  await promisify(execFile)(process.execPath, [join(dirname(wrangler), 'bin/wrangler.js'), 'pages', 'functions', 'build',
    'functions', '--outdir', dir, '--output-routes-path', routes],
  { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  const manifest = JSON.parse(await readFile(routes, 'utf8'));
  assert.ok(manifest.include.includes(path));
  assert.ok(!manifest.include.includes('/borrow') && !manifest.include.includes('/*'));
  const calls = [];
  let mode = 'valid';
  const timestamp = Math.floor(Date.now() / 1000) - 30;
  const runtime = new Miniflare(convertV4MiniflareOptions({
    script: await readFile(join(dir, 'index.js'), 'utf8'), modules: true, compatibilityDate,
    outboundService: async request => {
      calls.push(request.url);
      assert.equal(new URL(request.url).hostname, 'api.goldsky.com');
      assert.equal(request.method, 'POST');
      assert.equal(request.headers.get('cookie'), null);
      assert.equal(request.headers.get('authorization'), null);
      const { query } = await request.json();
      if (mode === 'redirect') return Response.redirect('https://example.invalid/');
      if (mode === 'stall') await new Promise(resolve => setTimeout(resolve, 8_000));
      const type = mode === 'mixed' || !query.includes('"WBTC"') ? 'wstETH' : 'WBTC';
      const row = { timestamp: String(timestamp), fundingRate: type === 'wstETH' ? '0' : '10000000000000001', fundingId: { type } };
      if (query.includes('_meta')) return Response.json({ data: {
        _meta: { hasIndexingErrors: false, block: { number: 123, timestamp } }, previous: [], snapshots: Array(1000).fill(row),
      } });
      const pages = {};
      for (let i = 1; i < 8; i++) {
        assert.ok(query.includes(`p${i}: snapshots(first: 1000, skip: ${i * 1000}, block: {number: 123}`));
        pages['p' + i] = i === 1 ? [row] : [];
      }
      return Response.json({ data: pages });
    },
  }));
  try {
    const get = (suffix, init) => runtime.dispatchFetch('https://fxaeon.com' + path + suffix, init);
    assert.equal((await get('?market=ETH&market=BTC')).status, 400);
    assert.equal((await get('?market=BTC', { method: 'POST' })).status, 405);
    assert.equal(calls.length, 0);
    const first = await get('?market=ETH', { headers: { cookie: 'test=one', authorization: 'test' } });
    assert.equal(first.status, 200);
    const eth = await first.json();
    assert.deepEqual(eth.rows[1000], [timestamp, '0']);
    assert.equal(eth.market, 'ETH');
    assert.equal(eth.indexedAt, timestamp);
    assert.equal(calls.length, 2);
    mode = 'mixed';
    assert.deepEqual(await (await get('?market=ETH')).json(), eth);
    assert.equal(calls.length, 2);
    assert.equal((await get('?market=BTC')).status, 503);
    mode = 'redirect';
    const callsBeforeRedirect = calls.length;
    assert.equal((await get('?market=BTC')).status, 503);
    assert.equal(calls.length, callsBeforeRedirect + 1);
    mode = 'stall';
    const start = Date.now();
    const stalled = await get('?market=BTC');
    assert.equal(stalled.status, 503);
    assert.equal(stalled.headers.get('cache-control'), 'no-store');
    assert.ok(Date.now() - start < 7_500, 'the 4.5s origin deadline releases a stalled response');
    mode = 'valid';
    const btc = await (await get('?market=BTC')).json();
    assert.equal(btc.market, 'BTC');
    assert.deepEqual(btc.rows[1000], [timestamp, '10000000000000001']);
    // Exercise the release CLI over HTTP against this Pages bundle in the
    // same Node 22 / Playwright container as the deployment workflow.
    const probe = await promisify(execFile)(process.execPath, ['scripts/check_live_borrow_history.mjs'], {
      cwd: root, env: { ...process.env, LIVE_APP_URL: (await runtime.ready).origin },
    });
    assert.match(probe.stdout, /ETH returned 1001 rows/);
    assert.match(probe.stdout, /BTC returned 1001 rows/);
  } finally {
    await runtime.dispose();
  }
});
