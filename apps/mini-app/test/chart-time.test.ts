import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatScrubTime, localTimeShiftSeconds, scrubChangePercent } from '../src/lib/chartTime';

const MIDNIGHT_UTC = Date.UTC(2026, 9, 5) / 1_000;

test('chart times shift east of UTC forward and west of UTC back', () => {
  // UTC+5 reports -300 minutes: 00:00Z must label as 05:00.
  assert.equal(MIDNIGHT_UTC + localTimeShiftSeconds(MIDNIGHT_UTC, () => -300), MIDNIGHT_UTC + 5 * 3_600);
  // UTC-4 reports +240 minutes: 00:00Z must label as 20:00 the previous day.
  assert.equal(MIDNIGHT_UTC + localTimeShiftSeconds(MIDNIGHT_UTC, () => 240), MIDNIGHT_UTC - 4 * 3_600);
  // Half-hour zones keep their half hour.
  assert.equal(localTimeShiftSeconds(MIDNIGHT_UTC, () => -330), 19_800);
});

test('UTC viewers and empty series keep raw times', () => {
  assert.equal(localTimeShiftSeconds(MIDNIGHT_UTC, () => 0), 0);
  assert.equal(localTimeShiftSeconds(undefined, () => -300), 0);
  assert.equal(localTimeShiftSeconds(Number.NaN, () => -300), 0);
});

test('one offset from the newest bar keeps a series ordered across a daylight-saving change', () => {
  // A US fall-back night: 05:30Z is 01:30 EDT and 06:30Z is 01:30 EST.
  const beforeFallBack = Date.UTC(2026, 10, 1, 5, 30) / 1_000;
  const afterFallBack = Date.UTC(2026, 10, 1, 6, 30) / 1_000;
  const newYorkOffsetAt = (epochMs: number) => (epochMs < Date.UTC(2026, 10, 1, 6) ? 240 : 300);
  const shift = localTimeShiftSeconds(afterFallBack, newYorkOffsetAt);
  assert.ok(beforeFallBack + shift < afterFallBack + shift);
  // Per-bar offsets would have produced the same local time twice.
  assert.equal(beforeFallBack - 240 * 60, afterFallBack - 300 * 60);
});

test('a scrubbed price reads as a change from the range start', () => {
  assert.equal(scrubChangePercent(2_000, 2_100), 5);
  assert.equal(scrubChangePercent(2_000, 1_900), -5);
  assert.equal(scrubChangePercent(undefined, 2_100), null);
  assert.equal(scrubChangePercent(0, 2_100), null);
  assert.equal(scrubChangePercent(2_000, Number.NaN), null);
});

test('scrub times read in the viewer zone: a time within the hour, a date beyond it', () => {
  const at = Date.UTC(2026, 9, 6, 14, 35) / 1_000;
  assert.equal(formatScrubTime(at, '1H', 'en-GB', 'UTC'), '14:35');
  assert.equal(formatScrubTime(at, '1D', 'en-GB', 'UTC'), '6 Oct, 14:35');
  assert.equal(formatScrubTime(at, '30D', 'en-GB', 'Asia/Kolkata'), '6 Oct, 20:05');
});

test('Trade reuses the UTC formats as a scrub crosses midnight and changes range', (t) => {
  const before = MIDNIGHT_UTC - 60;
  assert.equal(formatScrubTime(before, '1H', 'en-GB', 'UTC'), '23:59');
  assert.equal(formatScrubTime(before, '1D', 'en-GB', 'UTC'), '4 Oct, 23:59');
  const constructors = t.mock.method(Intl, 'DateTimeFormat');
  assert.equal(formatScrubTime(MIDNIGHT_UTC, '7D', 'en-GB', 'UTC'), '5 Oct, 00:00');
  assert.equal(formatScrubTime(MIDNIGHT_UTC, '1H', 'en-GB', 'UTC'), '00:00');
  assert.equal(formatScrubTime(before, '30D', 'en-GB', 'UTC'), '4 Oct, 23:59');
  assert.equal(constructors.mock.callCount(), 0);
  // A different zone can put the same observation on the previous day.
  assert.equal(formatScrubTime(MIDNIGHT_UTC, '7D', 'en-GB', 'America/New_York'), '4 Oct, 20:00');
});
