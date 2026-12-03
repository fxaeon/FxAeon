import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('Move retains the ETH blocker separately from its dismissible fee notice', () => {
  const move = source('app/move/page.tsx');
  assert.match(move, /nativeShortfall \? `Add ETH on \$\{sourceName\} for fees`/);
  assert.match(move, /Add ETH on \$\{sourceName\} to cover the bridge fee and estimated gas/);
  assert.match(move, /You’ll also need ETH for gas/);
  assert.doesNotMatch(move, /data-shortfall|Keep ETH on .*for bridge fees and gas/);
});

test('review retains approval and action signing labels without technical evidence', () => {
  const review = source('components/ActionReview.tsx');
  assert.doesNotMatch(review, /stepSequence|aria-label=\{bridgeReview \? "Wallet request sequence"/);
  assert.match(review, /confirmLabel = nextTransaction\?\.kind === 'approval' \? stepTitle\(nextTransaction\)/);
});

test('visual review titles remain available as focus targets and accessible dialog names', () => {
  const review = source('components/ActionReview.tsx');
  const sheet = source('components/MobileFlowSheet.tsx');
  // The hero's heading is the focus target; it keeps focus while only its text swaps.
  assert.match(source('components/review/TransactionHero.tsx'), /<h3 ref=\{headingRef\} data-review-focus tabIndex=\{-1\}[^>]*><span key=\{title\}>/);
  assert.match(source('components/review/TransactionHero.module.css'), /\.title \{[^}]*outline: none/);
  assert.match(review, /hideTitle: true \}\}/);
  assert.match(review, /stage === 'executing' \? identity.name : actionHeading/);
  assert.match(sheet, /aria-labelledby=\{titleId\}/);
  // A sheet whose content carries the heading names the dialog without a second heading.
  assert.match(sheet, /hideTitle\s*\? <span ref=\{headingRef\} id=\{titleId\} tabIndex=\{-1\} className="sr-only">\{title\}<\/span>/);
  assert.match(sheet, /: <h2 ref=\{headingRef as RefObject<HTMLHeadingElement>\} id=\{titleId\} tabIndex=\{-1\}>\{title\}<\/h2>/);
  assert.match(source('app/send/page.tsx'), /<h2 className="sr-only">Review send<\/h2>/);
});

test('review exposes network speed without execution details', () => {
 const review = source('components/ActionReview.tsx');
 assert.doesNotMatch(review, /Execution details|<details|TechnicalEvidenceRow/);
 assert.match(review, /stage === 'review' && feeSpeedControl/);
 assert.match(review, /Network fee speed/);
});
