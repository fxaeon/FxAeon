import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AdmissionScreenProps, AdmissionScreenState } from '../src/components/admission/AdmissionScreen';

const globalReact = globalThis as typeof globalThis & { React?: typeof React };
const previousReact = globalReact.React;
globalReact.React = React;
const testRequire = createRequire(import.meta.url);
const previousCssLoader = testRequire.extensions['.css'];
const stylesPath = fileURLToPath(new URL('../src/components/admission/AdmissionScreen.module.css', import.meta.url)).toLowerCase();
testRequire.extensions['.css'] = (loadedModule, filename) => {
  if (filename.toLowerCase() !== stylesPath) {
    if (previousCssLoader) return previousCssLoader(loadedModule, filename);
    throw new Error(`Unexpected admission CSS import: ${filename}`);
  }
  const names = [...readFileSync(filename, 'utf8').matchAll(/\.([_a-zA-Z][\w-]*)/g)].map(match => match[1]);
  loadedModule.exports = Object.fromEntries([...new Set(names)].map(name => [name, name]));
};
after(() => {
  if (previousCssLoader) testRequire.extensions['.css'] = previousCssLoader;
  else delete testRequire.extensions['.css'];
  if (previousReact) globalReact.React = previousReact;
  else Reflect.deleteProperty(globalThis, 'React');
});

async function render(state: AdmissionScreenState, overrides: Partial<AdmissionScreenProps> = {}) {
  const { AdmissionScreen } = await import('../src/components/admission/AdmissionScreen');
  const props = { state, onAction: () => assert.fail('rendering must never dispatch an action'), email: '', onEmailChange: () => undefined, ...overrides } as AdmissionScreenProps;
  return renderToStaticMarkup(React.createElement(AdmissionScreen, props));
}

const states: Array<[AdmissionScreenState, string, string]> = [
  ['intro', 'Join early access.', 'Join the waitlist'],
  ['full', 'Early access is full.', 'Join the waitlist'],
  ['waiting', 'You’re on the waitlist.', 'Done'],
  ['alerts-off', 'You’re on the waitlist.', 'Done'],
  ['email', 'Add your email.', 'Send confirmation link'],
  ['verify', 'Confirmation requested.', 'Check email status'],
  ['verified', 'You’re on the waitlist.', 'Done'],
  ['invited', 'You’re invited.', 'Set up my wallet'],
  ['deferred', 'Your invite is saved.', 'Return to invitation'],
  ['ready', 'Your wallet is ready.', 'Open FxAeon'],
  ['setup-error', 'Wallet setup interrupted.', 'Try again'],
  ['join-error', 'Check your access.', 'Try again'],
];

test('every admission state renders one named heading, FxLogo, and the correct next step', async () => {
  for (const [state, heading, action] of states) {
    const html = await render(state);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, state);
    assert.ok(html.replace(/\s+/g, ' ').includes(`>${heading}</h1>`), state);
    assert.match(html, /<main[^>]*aria-labelledby="[^"]+-title"/);
    assert.match(html, /<svg[^>]*role="img" aria-label="FxAeon"/);
    assert.match(html, /aria-live="polite" aria-atomic="true"/);
    assert.ok(html.includes(action), state);
    assert.doesNotMatch(html, /480|queue|\bETA\b|No marketing|second wallet|place is safe|Privy/);
  }
});

test('waiting copy is exact and Telegram delivery is permission-dependent', async () => {
  for (const permission of ['granted', 'denied', 'unknown', undefined] as const) {
    const html = await render('waiting', { notificationPermission: permission });
    const markup = html.replace(/\s+/g, ' ');
    assert.match(markup, /You’re on the waitlist/);
    assert.equal(markup.includes('look for your invite in this Telegram chat'), permission === 'granted');
    assert.equal(markup.includes('open FxAeon in Telegram to find your invite'), permission !== 'granted');
    assert.match(markup, /role="switch"/);
    assert.ok(markup.includes(`aria-checked="${permission === 'granted'}"`));
    assert.match(markup, /Check invitation status/);
    assert.match(markup, /aria-label="Add email address"/);
    assert.doesNotMatch(markup, /email is confirmed|wallet is ready|You can close/);
  }
});

test('email collection is optional and confirmation appears only in the verified state', async () => {
  const email = await render('email', { email: 'person@example.com' });
  assert.match(email, /Optional\. Request a confirmation link/);
  assert.match(email, /Discard changes/);
  assert.match(email, /Clear email address/);
  assert.match(email, /<label for="([^"]+-email)">Email address<\/label><div[^>]*><input id="\1"/);
  assert.match(email, /type="email" autoComplete="email"/);
  assert.match(email, /maxLength="254" required=""/);
  assert.match(email, /value="person@example.com"/);
  assert.match(email, /type="submit" form="[^"]+-email-form"/);
  for (const [state] of states) {
    const html = await render(state);
    assert.equal(html.includes('Your email is confirmed.'), state === 'verified', state);
    assert.equal(html.includes('Your wallet is ready.'), state === 'ready', state);
    assert.equal(html.includes('<input'), state === 'email', state);
  }
});

test('busy disables every action and email editing without claiming completion', async () => {
  for (const [state] of states) {
    const html = await render(state, { busy: true });
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /role="status">One moment…/);
    const controls = html.match(/<(?:button|input)\b[^>]*>/g) ?? [];
    assert.ok(controls.every(control => control.includes('disabled=""')), state);
  }
});

test('background preparation announces its state while leaving deferral available', async () => {
  const html = await render('invited', { primaryDisabled: true, statusMessage: 'Preparing secure setup…' });
  assert.match(html, /role="status">Preparing secure setup…/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Set up my wallet<\/button>/);
  const defer = html.match(/<button[^>]*>Do this later<\/button>/)?.[0];
  assert.ok(defer);
  assert.doesNotMatch(defer, /disabled/);
});

test('email request success claims acceptance only when the server reports it', async () => {
  for (const [emailDelivery, heading] of [
    ['unknown', 'Confirmation requested.'], ['pending', 'Email queued.'], ['accepted', 'Check your inbox.'],
    ['failed', 'Email couldn’t be sent.'], ['uncertain', 'Email status unconfirmed.'], ['expired', 'Confirmation link expired.'],
  ] as const) {
    const html = (await render('verify', { emailDelivery })).replace(/\s+/g, ' ');
    assert.ok(html.includes(`>${heading}</h1>`));
    assert.equal(html.includes('Check your inbox.'), emailDelivery === 'accepted');
    assert.doesNotMatch(html, /email is confirmed|email was delivered/i);
  }
});

test('parent errors are escaped and announced; support is supplied explicitly', async () => {
  for (const tag of ['script', 'SCRIPT', 'ScRiPt']) {
    const html = await render('join-error', { error: `Please retry <${tag} data-test="escape">alert(1)</${tag}>`, supportHref: 'mailto:help@example.com' });
    assert.match(html, /role="alert">Please retry &lt;/);
    assert.ok(html.includes(`&lt;${tag} data-test=&quot;escape&quot;&gt;alert(1)&lt;/${tag}&gt;`));
    assert.doesNotMatch(html, /<script\b/i);
    assert.match(html, /href="mailto:help@example.com"/);
  }
  assert.doesNotMatch(await render('full'), /Feedback &amp; reports|mailto:/);
});
