import assert from 'node:assert/strict';
import { test } from 'node:test';
import postcss from 'postcss';
import tailwindcss from '@tailwindcss/postcss';

// Tailwind silently drops any candidate whose selector fails to serialize, so a
// dependency regression shows up only as missing CSS. postcss-selector-parser
// 6.1.3 did that to every :merge()-based (group-*/peer-*) variant.
test('tailwind emits group-* and peer-* variant rules', async () => {
  const raw = 'group-open:rotate-180 group-open:hidden group-hover:underline peer-checked:underline';
  const { css } = await postcss([tailwindcss()])
    .process(`@import "tailwindcss" source(none); @source inline("${raw}");`, { from: 'apps/mini-app/src/app/globals.css' });

  for (const selector of [
    ':where(.group):is([open], :popover-open, :open) .group-open\\:rotate-180',
    ':where(.group):is([open], :popover-open, :open) .group-open\\:hidden',
    ':where(.group):hover .group-hover\\:underline',
    ':where(.peer):checked ~ .peer-checked\\:underline',
  ]) {
    assert.ok(css.includes(selector), `missing ${selector}`);
  }
});
