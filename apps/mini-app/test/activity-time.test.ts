import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityDayKey, activityDayLabel, activityRelativeTime } from '../src/lib/activityTime';

// Local-time constructors keep these assertions independent of the machine's zone.
const now = new Date(2026, 9, 6, 15, 30).getTime();
const at = (month: number, day: number, hour = 12, minute = 0, year = 2026) => new Date(year, month, day, hour, minute).getTime();

test('day headers read Today, Yesterday, then a short weekday date', () => {
  assert.equal(activityDayLabel(at(9, 6, 0, 5), now), 'Today');
  assert.equal(activityDayLabel(at(9, 5, 23, 59), now), 'Yesterday');
  assert.equal(activityDayLabel(at(9, 4), now), 'Sun, Oct 4');
  assert.equal(activityDayLabel(at(11, 31, 12, 0, 2025), now), 'Wed, Dec 31, 2025');
  assert.equal(activityDayKey(at(9, 6, 0, 1)), activityDayKey(at(9, 6, 23, 59)));
  assert.notEqual(activityDayKey(at(9, 6)), activityDayKey(at(9, 5)));
});

test('rows show local times under day headings and dates in older previews', () => {
  assert.equal(activityRelativeTime(now - 20_000, now), '3:29 PM');
  assert.equal(activityRelativeTime(now - 5 * 60_000, now), '3:25 PM');
  assert.equal(activityRelativeTime(now - 2 * 3_600_000, now, true), '1:30 PM');
  assert.equal(activityRelativeTime(at(9, 5, 22), now), 'Yesterday');
  assert.equal(activityRelativeTime(at(9, 4), now), 'Oct 4');
  assert.equal(activityRelativeTime(at(9, 4, 15, 42), now, true), '3:42 PM');
  assert.equal(activityRelativeTime(at(0, 3, 9, 0, 2025), now), 'Jan 3, 2025');
});

test('grouped rows keep native clock labels across time-zone changes and repeated local minutes', () => {
  const originalZone = process.env.TZ;
  const reference = Date.UTC(2026, 11, 3);
  const instants = [
    Date.UTC(2025, 10, 2, 4),       // Midnight in New York.
    Date.UTC(2025, 10, 2, 5, 30),   // First 01:30 before the fall-back.
    Date.UTC(2025, 10, 2, 6, 30),   // Second 01:30 after the fall-back.
    Date.UTC(2025, 10, 2, 17),      // Noon in New York.
    Date.UTC(2025, 10, 3, 4, 59),
  ];
  try {
    for (const zone of ['America/New_York', 'Asia/Kathmandu', 'UTC', 'America/New_York']) {
      process.env.TZ = zone;
      for (const timestamp of instants) {
        const expected = new Date(timestamp).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        assert.equal(activityRelativeTime(timestamp, reference, true), expected);
      }
    }
    assert.equal(activityRelativeTime(NaN, reference, true), new Date(NaN).toLocaleTimeString('en-US'));
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});
