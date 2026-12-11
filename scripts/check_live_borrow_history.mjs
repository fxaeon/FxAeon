import { setTimeout as delay } from 'node:timers/promises';

const origin = process.env.LIVE_APP_URL || 'https://fxaeon.com';

async function checkMarket(market) {
  const url = new URL('/api/borrow-funding-history?market=' + market, origin);
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
      if (response.status !== 200) throw new Error('HTTP ' + response.status);
      if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Expected JSON');
      const snapshot = await response.json();
      const now = Date.now();
      if (snapshot?.market !== market || snapshot.range !== '1Y' || !Array.isArray(snapshot.rows) || !snapshot.rows.length) {
        throw new Error('Expected a nonempty annual ' + market + ' snapshot');
      }
      if (!Number.isSafeInteger(snapshot.readAt) || snapshot.readAt > now + 1_000 || now - snapshot.readAt >= 300_000
        || !Number.isSafeInteger(snapshot.indexedAt) || snapshot.indexedAt * 1000 > now + 60_000 || now - snapshot.indexedAt * 1000 >= 86_400_000) {
        throw new Error('Observation or index is outside the freshness window');
      }
      console.log(`${market} returned ${snapshot.rows.length} rows at index timestamp ${snapshot.indexedAt}.`);
      return;
    } catch (error) {
      if (attempt === 3) throw new Error(`${market} funding history failed: ${error.message}`);
      await delay(1_000 * attempt);
    }
  }
}

const results = await Promise.allSettled(['ETH', 'BTC'].map(checkMarket));
for (const result of results) {
  if (result.status === 'rejected') {
    console.error(result.reason.message);
    process.exitCode = 1;
  }
}
