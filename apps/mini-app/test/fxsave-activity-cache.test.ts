import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { ACTIVITY_SNAPSHOT_KEY as key, firstPageWithOlder, readActivitySnapshot, saveActivitySnapshot, type VaultTransaction } from '../src/lib/fxSaveActivityCache';

const head = 23_000_000n;
const hash = (n: number): `0x${string}` => `0x${n.toString(16).padStart(64, '0')}`;
const transactions: VaultTransaction[] = Array.from({ length: 12 }, (_, i) => ({
  hash: hash(i), block: head - BigInt(i), blockHash: hash(i + 100),
  events: [{ index: 2, kind: 'Transfer', amount: '7500123456.789012345678901234', from: 'participant-A', to: 'participant-B' }],
}));

function storage(t: TestContext) {
  const records = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    setItem: (name: string, value: string) => records.set(name, value),
    getItem: (name: string) => records.get(name) ?? null,
    removeItem: (name: string) => records.delete(name),
  } } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  return records;
}

test('public activity storage retains exactly the first page and strips all non-display fields', t => {
  const records = storage(t);
  const readAt = Date.now();
  const privateData = { head, readAt, wallet: 'connected-wallet', filter: 'Mint', cursor: 'older-page', transactions };
  saveActivitySnapshot(privateData);
  const raw = records.get(key)!;
  assert.doesNotMatch(raw, /participant-|connected-wallet|older-page|"from"|"to"|"filter"/);
  const saved = readActivitySnapshot()!;
  assert.equal(saved.transactions.length, 10);
  assert.deepEqual(saved.transactions[9], { ...transactions[9], events: [{ index: 2, kind: 'Transfer', amount: '7500123456.789012345678901234' }] });
  assert.equal(saved.head, head);
  assert.equal(saved.readAt, readAt);
  assert.equal(readActivitySnapshot(readAt + 86_400_000), undefined);
  assert.equal(readActivitySnapshot(readAt - 1), undefined);
  saveActivitySnapshot({ head: head - 1n, readAt, transactions: [] });
  assert.equal(records.get(key), raw);
  saveActivitySnapshot({ head, readAt, transactions: [] });
  assert.equal(records.has(key), false);
});

test('partial activity only joins a saved page across contiguous verified intervals', t => {
  storage(t);
  const readAt = Date.now();
  saveActivitySnapshot({ head, readAt, transactions });
  const saved = readActivitySnapshot()!;
  assert.equal(firstPageWithOlder(transactions.slice(0, 2), head - 2n, saved).length, 10);
  assert.equal(firstPageWithOlder([], head + 1n, saved).length, 0);
  saveActivitySnapshot({ head, readAt, transactions: transactions.slice(0, 2) }, head - 2n);
  assert.deepEqual(readActivitySnapshot(), saved);
});

test('corrupt, oversized, wrong-scope and fork data cannot supply a public activity page', t => {
  const records = storage(t);
  saveActivitySnapshot({ head, readAt: Date.now(), transactions });
  const original = records.get(key)!;
  for (const field of [{ block: '1' }, { hash: 'private' }, { blockHash: null }, { events: [] },
    { events: [{ index: 0, kind: 'Burn', amount: '-1' }] }, { events: [{ index: 0, kind: 'Mint', amount: '9'.repeat(60) }] }]) {
    const record = JSON.parse(original);
    Object.assign(record.transactions[0], field);
    records.set(key, JSON.stringify(record));
    assert.equal(readActivitySnapshot(), undefined);
  }
  for (const raw of ['null', '{', ' '.repeat(65537)]) {
    records.set(key, raw);
    assert.equal(readActivitySnapshot(), undefined);
  }
  records.clear();
  records.set(key.replace(':1:', ':8453:'), original);
  assert.equal(readActivitySnapshot(), undefined);
  records.set(key, original);
  for (const mode of ['NEXT_PUBLIC_FX_SCREENSHOT_MODE', 'NEXT_PUBLIC_FX_LOCAL_FORK_TEST_MODE']) {
    const before = process.env[mode];
    try {
      process.env[mode] = '1';
      assert.equal(readActivitySnapshot(), undefined);
      saveActivitySnapshot({ head: head + 1n, readAt: Date.now(), transactions: [] });
      assert.equal(records.get(key), original);
    } finally {
      if (before === undefined) delete process.env[mode];
      else process.env[mode] = before;
    }
  }
});
