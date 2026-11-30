import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file: string) => readFileSync(new URL(`../src/components/${file}`, import.meta.url), 'utf8');

test('live and fallback headers share translated desktop navigation and More', () => {
  const live = read('ui.tsx');
  const fallback = read('ProviderLoadingState.tsx');
  const navigation = read('WorkspaceNavigation.tsx');
  assert.match(live, /<header className="app-topbar">[\s\S]*?<DesktopNavigation pathname=\{pathname\} \/>[\s\S]*?<\/header>/);
  assert.match(live, /className="app-topbar-actions">\s*<WorkspaceSearch \/>\s*<HeaderWalletControl \/>\s*<DesktopMore pathname=\{pathname\} onOpen=\{openMenu\} \/>/);
  assert.match(fallback, /className="app-workspace"[^>]*\binert>\s*<ShellTopBar pathname=\{pathname\} \/>/);
  assert.match(fallback, /<DesktopNavigation pathname=\{pathname\} loading \/>/);
  assert.match(fallback, /<DesktopMore pathname=\{pathname\} loading \/>/);
  assert.match(navigation, /\{t\(labelKey\)\}<\/Link>/);
  assert.match(navigation, /aria-label=\{t\(MORE_TAB.labelKey\)\}/);
  assert.equal([...navigation.matchAll(/prefetch=\{loading \? false : undefined\}/g)].length, 2);
});
