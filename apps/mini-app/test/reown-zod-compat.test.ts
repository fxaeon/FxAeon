import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

// Exercise the real transitive wallet-frame schemas while Zod is overridden to
// its fixed major version, even though AppKit declares a Zod 3 dependency.
test('AppKit wallet-frame schemas accept valid messages and reject invalid ones', async () => {
  let requireFrom = createRequire(resolve('package.json'));
  let entry = '';
  for (const name of ['wagmi', '@wagmi/connectors', '@walletconnect/ethereum-provider', '@reown/appkit', '@reown/appkit-wallet']) {
    entry = requireFrom.resolve(name);
    requireFrom = createRequire(entry);
  }
  const schemas = await import(pathToFileURL(resolve(dirname(entry), '../src/W3mFrameSchema.js')).href);
  assert.equal(schemas.AppConnectEmailRequest.safeParse({ email: 'wallet@example.com' }).success, true);
  assert.equal(schemas.AppConnectEmailRequest.safeParse({ email: 'invalid' }).success, false);
  assert.equal(schemas.AppSyncThemeRequest.safeParse({ themeMode: 'dark', themeVariables: { '--color': '#fff', '--size': 2 }, w3mThemeVariables: { '--color': '#000' } }).success, true);
  assert.equal(schemas.AppSyncThemeRequest.safeParse({ themeMode: 'invalid' }).success, false);
  assert.equal(schemas.FrameGetUserResponse.safeParse({ address: '0x123', chainId: 1, accounts: [{ address: '0x123', type: 'eoa' }] }).success, true);
  assert.equal(schemas.FrameGetUserResponse.safeParse({ address: 1, chainId: 1 }).success, false);
});
