import assert from 'node:assert/strict';
import test from 'node:test';
import { FX_SAVE_TOKEN_ADDRESS } from '../src/lib/fxSaveApy';
import { refreshFxSaveMarket, subscribeFxSaveMarket, subscribeStartupMarket } from '../src/lib/fxSaveMarketSubscription';

test('local fork and screenshot shells skip the mainnet quote subscription', () => {
  for (const flag of ['NEXT_PUBLIC_FX_LOCAL_FORK_TEST_MODE', 'NEXT_PUBLIC_FX_SCREENSHOT_MODE']) {
    const before = process.env[flag];
    try {
      process.env[flag] = '1';
      subscribeStartupMarket(() => assert.fail('unexpected fork quote'))();
    } finally {
      if (before === undefined) delete process.env[flag];
      else process.env[flag] = before;
    }
  }
});

test('handoff shares a pending read, suspends offline and aborts after leaving Earn', async t => {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
  const browser = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const nav = { onLine: true };
  for (const [key, value] of Object.entries({ window: browser, document: doc, navigator: nav })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const calls: { signal: AbortSignal; resolve: (response: Response) => void }[] = [];
  t.mock.method(globalThis, 'fetch', (_url: string, options: RequestInit) =>
    new Promise<Response>(resolve => calls.push({ signal: options.signal!, resolve })));
  const shell = subscribeStartupMarket(() => {});
  assert.equal(calls.length, 0);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(calls.length, 1);
  shell();
  let apy: number | undefined;
  const page = subscribeFxSaveMarket(quote => { apy = quote?.apy; });
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, false);
  nav.onLine = false;
  browser.dispatchEvent(new Event('offline'));
  assert.equal(calls[0].signal.aborted, true);
  nav.onLine = true;
  browser.dispatchEvent(new Event('online'));
  const revalidation = refreshFxSaveMarket();
  assert.equal(calls.length, 2);
  const response = (value: number) => Response.json({ code: 200, data: { fxSave: { address: FX_SAVE_TOKEN_ADDRESS, apy: value } } });
  calls[1].resolve(response(0));
  await revalidation;
  calls[0].resolve(response(9));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(apy, 0);
  void refreshFxSaveMarket();
  assert.equal(calls.length, 3);
  page();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(calls[2].signal.aborted, true);
  calls[2].resolve(response(8));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(apy, 0);
});
