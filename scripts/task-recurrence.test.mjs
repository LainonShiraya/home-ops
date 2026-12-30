import test from 'node:test';
import assert from 'node:assert/strict';
import { describeTaskRecurrence, formatRecurrencePreview, getNextTaskRecurrencePreview } from '../src/utils/taskRecurrence.ts';

test('previews daily and weekly interval recurrence', () => {
  assert.equal(getNextTaskRecurrencePreview({ anchorDate: '2026-12-30', frequency: 'daily', interval: 3, mode: 'AFTER_COMPLETION', weekdays: [] }), '2027-01-02');
  assert.equal(getNextTaskRecurrencePreview({ anchorDate: '2026-12-28', frequency: 'weekly', interval: 1, mode: 'FIXED_SCHEDULE', weekdays: [1, 4] }), '2026-12-31');
});

test('previews monthly recurrence with the original day at month end', () => {
  assert.equal(getNextTaskRecurrencePreview({ anchorDate: '2024-01-31', frequency: 'monthly', interval: 1, mode: 'FIXED_SCHEDULE', weekdays: [], anchorDay: 31 }), '2024-02-29');
  assert.equal(getNextTaskRecurrencePreview({ anchorDate: '2024-02-29', frequency: 'monthly', interval: 1, mode: 'FIXED_SCHEDULE', weekdays: [], anchorDay: 31 }), '2024-03-31');
  assert.equal(formatRecurrencePreview('2027-01-02'), '2 stycznia 2027');
});

test('describes recurrence modes, selected weekdays, and configured time', () => {
  assert.equal(describeTaskRecurrence('daily', 3, 'AFTER_COMPLETION', [], '18:30'), 'Co 3 dni od ukończenia o 18:30');
  assert.equal(describeTaskRecurrence('weekly', 1, 'FIXED_SCHEDULE', [1, 4]), 'W każdy poniedziałek i czwartek');
  assert.equal(describeTaskRecurrence('monthly', 1, 'FIXED_SCHEDULE', []), 'Co miesiąc');
});
