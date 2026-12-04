import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PriceContext } from '../src/components/PriceContext';
const globalReact = globalThis as typeof globalThis & { React?: typeof React };
const previousReact = globalReact.React;
globalReact.React = React;
const require = createRequire(import.meta.url);
const previousCss = require.extensions['.css'];
require.extensions['.css'] = (loaded, file) => {
  const names = [...readFileSync(file, 'utf8').matchAll(/\.([_a-zA-Z][\w-]*)/g)].map(match => match[1]);
  loaded.exports = Object.fromEntries(names.map(name => [name, name]));
};
after(() => {
  if (previousCss) require.extensions['.css'] = previousCss; else delete require.extensions['.css'];
  if (previousReact) globalReact.React = previousReact; else Reflect.deleteProperty(globalThis, 'React');
});
test('standalone fee conversion reserves a labeled USD value through loading and failure', async () => {
  const { AmountUsd, FeeUsd } = await import('../src/components/review/AmountUsd');
  for (const component of [React.createElement(AmountUsd, { amount: '0.00024', symbol: 'ETH', receipt: true }), React.createElement(FeeUsd, { fact: { value: 'Unavailable' } }), React.createElement(AmountUsd, { amount: '0', symbol: 'ETH' })]) {
    for (const status of ['loading', 'unavailable'] as const) {
      const html = renderToStaticMarkup(React.createElement(PriceContext.Provider, {
        value: { status, prices: {}, updatedAt: null, refreshing: false, refresh: async () => {} },
      }, component));
      assert.match(html, status === 'loading' ? /aria-label="Loading USD value"/ : /aria-label="USD value unavailable"/);
      assert.match(html, /missing-value-bar/);
      assert.doesNotMatch(html, />USD value unavailable|>Loading USD value|>Unavailable<|\$0\.00/);
    }
  }
});
