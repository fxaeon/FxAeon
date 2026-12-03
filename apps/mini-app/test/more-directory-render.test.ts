import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';

const require = createRequire(import.meta.url);
const globals = globalThis as typeof globalThis & { React?: typeof React };
const previousReact = globals.React;
globals.React = React;
const previousCss = require.extensions['.css'];
require.extensions['.css'] = (module, path) => {
  const names = [...readFileSync(path, 'utf8').matchAll(/\.([_a-zA-Z][\w-]*)/g)].map(match => match[1]);
  module.exports = Object.fromEntries(names.map(name => [name, `test-${name}`]));
};
// Display-only wallet context. No wallet request or network call is made.
const walletPath = require.resolve('../src/lib/wallet');
const previousWallet = require.cache[walletPath];
require.cache[walletPath] = { id: walletPath, filename: walletPath, loaded: true,
  exports: { usePrivyWallet: () => ({ address: undefined, isEmbedded: false }) },
} as NodeJS.Module;
const { default: WorkspaceDirectory } = require('../src/components/WorkspaceDirectory') as typeof import('../src/components/WorkspaceDirectory');
after(() => {
  if (previousCss) require.extensions['.css'] = previousCss;
  else delete require.extensions['.css'];
  if (previousWallet) require.cache[walletPath] = previousWallet;
  else delete require.cache[walletPath];
  if (previousReact) globals.React = previousReact;
  else Reflect.deleteProperty(globals, 'React');
});

const unexpected = () => { throw new Error('Directory rendering must not navigate or request accounts'); };
const router: AppRouterInstance = { bfcacheId: 'more-directory-test', back: unexpected, forward: unexpected, refresh: unexpected, push: unexpected, replace: unexpected, prefetch: unexpected };
function render(standalone = false) {
  const props = { standalone };
  const directory = React.createElement<typeof props>(WorkspaceDirectory, props);
  return renderToStaticMarkup(React.createElement(AppRouterContext.Provider, { value: router }, directory));
}
test('the phone directory groups account controls and resource links', () => {
  const html = render();
  assert.deepEqual([...html.matchAll(/<strong>(.*?)<\/strong>/g)].map(match => match[1]),
    ['Wallet &amp; account', 'History', 'Transaction settings', 'FxAeon docs', 'Protocol docs', 'Feedback &amp; reports']);
  assert.deepEqual([...html.matchAll(/<small>(.*?)<\/small>/g)].map(match => match[1]), ['Email FxAeon support']);
  const supportLink = html.match(/<a\b[^>]*href="mailto:support@fxaeon\.com"[^>]*>(.*?)<\/a>/)?.[1] ?? '';
  assert.match(supportLink, /<strong>Feedback &amp; reports<\/strong><small>Email FxAeon support<\/small>/);
  assert.doesNotMatch(html, /Account &amp; preferences|Help &amp; resources/);
  assert.match(html, /0\.5%/);
  assert.match(html, /aria-labelledby="[^"]+-account"/);
  assert.match(html, /<h2 id="[^"]+-account">Account<\/h2>/);
  assert.match(html, /aria-labelledby="[^"]+-resources"/);
  assert.match(html, /<h2 id="[^"]+-resources">Resources<\/h2>/);
  assert.doesNotMatch(html, /Manage Accounts|Security &amp; Privacy|Connected Apps/);
});
test('directory destinations, external-link disclosure and settings button semantics are retained', () => {
  const html = render();
  for (const href of ['/settings', '/history', '/docs', 'https://fxprotocol.gitbook.io/fx-docs', 'mailto:support@fxaeon.com']) {
    assert.ok(html.includes(`href="${href}"`), `Missing destination ${href}`);
  }
  assert.equal((html.match(/target="_blank"/g) ?? []).length, 1);
  assert.equal((html.match(/rel="noopener noreferrer"/g) ?? []).length, 1);
  assert.equal((html.match(/opens in a new tab/g) ?? []).length, 1);
  assert.match(html, /<button[^>]*type="button"[^>]*aria-haspopup="dialog"/);
  assert.match(html, /aria-expanded="false"/);
});
test('desktop and mobile directories keep the same real options and destination order', () => {
  const route = readFileSync(new URL('../src/app/more/page.tsx', import.meta.url), 'utf8');
  const shell = readFileSync(new URL('../src/components/ui.tsx', import.meta.url), 'utf8');
  assert.match(route, /<WorkspaceDirectory standalone/);
  assert.match(shell, /<WorkspaceDirectory \/>/);
  assert.match(shell, /<WorkspaceSearch fromMenu onNavigate=\{closeMenu\}/);
});
test('standalone More supplies its page title and search action', () => {
  assert.match(render(true), /<h1[^>]*>More<\/h1>/);
  assert.match(render(true), /aria-label="Search"/);
  assert.doesNotMatch(render(), /<h1/);
});
