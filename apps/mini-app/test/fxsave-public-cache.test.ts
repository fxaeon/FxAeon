import assert from 'node:assert/strict';
import test from 'node:test';
import { FX_SAVE_APY_ENDPOINT, FX_SAVE_TOKEN_ADDRESS } from '../src/lib/fxSaveApy';
import { FX_SAVE_CONFIG_KEY, FX_SAVE_CONFIG_MAX_AGE_MS, FX_SAVE_MARKET_KEY, readFxSaveConfig, readFxSaveMarket, saveFxSaveConfig, saveFxSaveMarket } from '../src/lib/fxSavePublicCache';

test('vault display storage preserves exact public values, scope and original observation time', t => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const records = new Map<string, string>();
  const windowBefore = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
  } } });
  t.after(() => {
    if (windowBefore) Object.defineProperty(globalThis, 'window', windowBefore);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const config = { totalSupplyWei: 12345678901234567890123456789n, totalAssetsWei: 0n, threshold: 0n,
    cooldownPeriodSeconds: 3600n, instantRedeemFeeRatio: 0n, expenseRatio: 0n, harvesterRatio: 100000n };
  const quote = { apy: 0, tvlUsd: 0, observedAt: now - 60_001 };
  const observedAt = quote.observedAt;
  const privateFields = { walletAddress: 'private address', balanceWei: 456n, redeemStatus: true };
  saveFxSaveConfig({ observedAt, config: { ...config, ...privateFields } as typeof config });
  saveFxSaveMarket({ ...quote, ...privateFields });
  assert.equal(records.size, 2);
  assert.match(FX_SAVE_MARKET_KEY, /:1:/);
  assert.ok(FX_SAVE_MARKET_KEY.includes(FX_SAVE_APY_ENDPOINT));
  for (const [key, raw] of records) {
    assert.ok(key.includes(FX_SAVE_TOKEN_ADDRESS.toLowerCase()));
    assert.doesNotMatch(raw, /private address|walletAddress|balanceWei|redeemStatus/);
  }
  assert.deepEqual(readFxSaveMarket(now), quote);
  assert.deepEqual(readFxSaveConfig(now), { config, observedAt });
  assert.equal(readFxSaveMarket(observedAt + 300_000), null);
  assert.equal(readFxSaveConfig(observedAt + FX_SAVE_CONFIG_MAX_AGE_MS), null);
  assert.equal(readFxSaveConfig(observedAt - 1), null);
  assert.equal(readFxSaveMarket(observedAt - 1), null);
  for (const mode of ['NEXT_PUBLIC_FX_LOCAL_FORK_TEST_MODE', 'NEXT_PUBLIC_FX_SCREENSHOT_MODE']) {
    const before = process.env[mode];
    try {
      process.env[mode] = '1';
      assert.equal(readFxSaveMarket(now), null);
      assert.equal(readFxSaveConfig(now), null);
      saveFxSaveConfig({ observedAt: now, config: { ...config, threshold: 42n } });
      saveFxSaveMarket({ ...quote, apy: 17, observedAt: now });
    } finally {
      if (before === undefined) delete process.env[mode];
      else process.env[mode] = before;
    }
    assert.deepEqual(readFxSaveConfig(now), { config, observedAt });
    assert.deepEqual(readFxSaveMarket(now), quote);
  }
  const stored = JSON.parse(records.get(FX_SAVE_CONFIG_KEY)!);
  for (const change of [{ threshold: -1 }, { threshold: '01' }, { threshold: '1e18' },
    { totalAssetsWei: (1n << 256n).toString() }, { instantRedeemFeeRatio: (10n ** 18n + 1n).toString() }, { expenseRatio: undefined }]) {
    records.set(FX_SAVE_CONFIG_KEY, JSON.stringify({ observedAt, config: { ...stored.config, ...change } }));
    assert.equal(readFxSaveConfig(now), null);
  }
  for (const patch of [{ apy: 1001 }, { tvlUsd: -1 }, { apy: '0' }, { observedAt: null }, { observedAt: now + .5 }]) {
    records.set(FX_SAVE_MARKET_KEY, JSON.stringify({ ...quote, ...patch }));
    assert.equal(readFxSaveMarket(now), null);
  }
  records.clear();
  records.set(FX_SAVE_CONFIG_KEY.replace(':1:', ':8453:'), JSON.stringify(stored));
  records.set(FX_SAVE_MARKET_KEY.replace(FX_SAVE_TOKEN_ADDRESS.toLowerCase(), 'another-vault'), JSON.stringify(quote));
  assert.equal(readFxSaveConfig(now), null);
  assert.equal(readFxSaveMarket(now), null);
  records.set(FX_SAVE_CONFIG_KEY, '{');
  records.set(FX_SAVE_MARKET_KEY, 'null');
  assert.equal(readFxSaveConfig(now), null);
  assert.equal(readFxSaveMarket(now), null);
});
