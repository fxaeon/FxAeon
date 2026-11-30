import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isTabActive, MORE_TAB, TABS } from '../src/components/WorkspaceNavigation';

const destinations = [...TABS, MORE_TAB];
test('the dock and sidebar resolve deep links and aliases to one destination', () => {
  for (const [path, expected] of [
    ['/', '/'], ['/portfolio/', '/'], ['/positions', '/trade'], ['/trade/', '/trade'],
    ['/earn', '/earn'], ['/borrow', '/borrow'], ['/move', '/move'], ['/more', '/more'],
    ['/history', '/more'], ['/qr', '/more'], ['/send', '/more'], ['/docs/guide/access', '/more'],
    ['/settings', '/more'], ['/settings-old', undefined], [null, undefined],
  ] as const) {
    const active = destinations.filter(({ href, also }) => isTabActive(path, href, also));
    assert.deepEqual(active.map(link => link.href), expected ? [expected] : [], String(path));
  }
});

test('every desktop destination, brand and toggle references a shipped sprite symbol', () => {
  const sprite = readFileSync(new URL('../public/brand/navigation.svg', import.meta.url), 'utf8');
  const symbols = [...sprite.matchAll(/<symbol id="([^"]+)"/g)].map(match => match[1]);
  for (const name of ['FxAeon', 'PanelLeftOpen', 'PanelLeftClose', ...destinations.map(link => link.sprite)]) {
    assert.ok(symbols.includes(name), name);
  }
});
