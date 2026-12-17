import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { ACTIVITY_SNAPSHOT_KEY as key, firstPageWithOlder, netOutcome, readActivitySnapshot, saveActivitySnapshot, type VaultTransaction } from '../src/lib/fxSaveActivityCache';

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
  assert.deepEqual(saved.transactions[9], {
    ...transactions[9], netTransferWei: 7_500_123_456_789_012_345_678_901_234n,
    events: [{ index: 2, kind: 'Transfer', amount: '7500123456.789012345678901234' }],
  });
  assert.equal(saved.head, head);
  assert.equal(saved.readAt, readAt);
  assert.equal(readActivitySnapshot(readAt + 86_400_000), undefined);
  assert.equal(readActivitySnapshot(readAt - 1), undefined);
  saveActivitySnapshot({ head: head - 1n, readAt, transactions: [] });
  assert.equal(records.get(key), raw);
  saveActivitySnapshot({ head, readAt, transactions: [] });
  assert.equal(records.has(key), false);
});

test('routed transfers keep exact net receipts and verified zero on cached first paint', t => {
  const records = storage(t);
  const routed: VaultTransaction = { ...transactions[0], events: [
    { index: 1, kind: 'Transfer', amount: '10.000000000000000001', from: 'sender', to: 'Router' },
    { index: 2, kind: 'Transfer', amount: '2', from: 'router', to: 'sender' },
    { index: 3, kind: 'Transfer', amount: '7.000000000000000001', from: 'router', to: 'recipient' },
    { index: 4, kind: 'Transfer', amount: '1', from: 'router', to: 'other' },
  ] };
  const returned: VaultTransaction = { ...transactions[1], events: [
    { index: 1, kind: 'Transfer', amount: '4', from: 'sender', to: 'router' },
    { index: 2, kind: 'Transfer', amount: '4', from: 'router', to: 'sender' },
  ] };
  saveActivitySnapshot({ head, readAt: Date.now(), transactions: [routed, returned] });
  const raw = records.get(key)!;
  assert.doesNotMatch(raw, /sender|router|recipient|other|"from"|"to"/i);
  assert.equal(JSON.parse(raw).transactions[0].netTransferWei, '8000000000000000001');
  const saved = readActivitySnapshot()!;
  for (const [transfer, roundTrip] of [[routed, returned], saved.transactions]) {
    assert.equal(netOutcome(transfer).kind, 'Transfer');
    assert.equal(netOutcome(transfer).amount, 8_000_000_000_000_000_001n);
    assert.equal(netOutcome(roundTrip).kind, 'No change');
    assert.equal(netOutcome(roundTrip).amount, 0n);
  }
});

test('flat supply nets holder balances across mint, transfer and burn while nonzero supply takes precedence', t => {
  storage(t);
  const events: VaultTransaction['events'] = [
    { index: 1, kind: 'Mint', amount: '5', to: 'pool' },
    { index: 2, kind: 'Transfer', amount: '5', from: 'pool', to: 'burner' },
    { index: 3, kind: 'Burn', amount: '5', from: 'burner' },
    { index: 4, kind: 'Transfer', amount: '2', from: 'sender', to: 'recipient' },
  ];
  const flat = { ...transactions[0], events };
  const minted: VaultTransaction = { ...transactions[1], events: [
    ...events, { index: 5, kind: 'Mint', amount: '0.000000000000000001', to: 'pool' },
  ] };
  saveActivitySnapshot({ head, readAt: Date.now(), transactions: [flat, minted] });
  const saved = readActivitySnapshot()!;
  assert.equal(saved.transactions[1].netTransferWei, undefined);
  for (const [transfer, mint] of [[flat, minted], saved.transactions]) {
    assert.equal(netOutcome(transfer).kind, 'Transfer');
    assert.equal(netOutcome(transfer).amount, 2_000_000_000_000_000_000n);
    assert.equal(netOutcome(mint).kind, 'Mint');
    assert.equal(netOutcome(mint).amount, 1n);
  }
});

test('legacy snapshots and incomplete routes keep unverifiable transfer amounts unavailable', t => {
  const records = storage(t);
  const readAt = Date.now();
  saveActivitySnapshot({ head, readAt, transactions });
  const legacy = JSON.parse(records.get(key)!);
  delete legacy.transactions[0].netTransferWei;
  records.set(key, JSON.stringify(legacy));
  const saved = readActivitySnapshot()!;
  assert.equal(netOutcome(saved.transactions[0]).amount, null);
  const incomplete: VaultTransaction = { ...transactions[0], events: [
    ...transactions[0].events, { index: 3, kind: 'Transfer', amount: '1', from: 'participant-B' },
  ] };
  saveActivitySnapshot({ head, readAt, transactions: [incomplete] });
  const restored = readActivitySnapshot()!.transactions[0];
  assert.equal(restored.netTransferWei, undefined);
  assert.equal(netOutcome(restored).amount, null);
});

test('snapshot decoding rejects malformed or inconsistent movement totals', t => {
  const records = storage(t);
  saveActivitySnapshot({ head, readAt: Date.now(), transactions });
  const snapshot = JSON.parse(records.get(key)!);
  const tx = snapshot.transactions[0];
  for (const invalid of [null, 0, '', '-1', '01', '1.0', '1e9', '9'.repeat(79), '1', '7500123456789012345678901235']) {
    tx.netTransferWei = invalid;
    records.set(key, JSON.stringify(snapshot));
    assert.equal(readActivitySnapshot(), undefined);
  }
  tx.events[0].kind = 'Mint';
  tx.netTransferWei = '0';
  records.set(key, JSON.stringify(snapshot));
  assert.equal(readActivitySnapshot(), undefined);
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
