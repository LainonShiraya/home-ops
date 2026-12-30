import { assertValidTaskDeadline, isValidCalendarDate, isValidLocalTime, localDateTimeToEpoch } from './task-deadline.js';

describe('task deadline validation', () => {
  it('accepts no deadline, date-only, and date with a 24-hour time', () => {
    expect(() => assertValidTaskDeadline(null, null, 'Europe/Warsaw')).not.toThrow();
    expect(() => assertValidTaskDeadline('2027-01-15', null, 'Europe/Warsaw')).not.toThrow();
    expect(() => assertValidTaskDeadline('2027-01-15', '14:30', 'Europe/Warsaw')).not.toThrow();
    expect(isValidCalendarDate('2027-02-29')).toBe(false);
    expect(isValidCalendarDate('2028-02-29')).toBe(true);
    expect(isValidLocalTime('24:00')).toBe(false);
  });

  it('rejects a time without a date and a wall time skipped by the household DST change', () => {
    expect(() => assertValidTaskDeadline(null, '14:30', 'Europe/Warsaw')).toThrow('requires a task date');
    expect(() => assertValidTaskDeadline('2026-03-29', '02:30', 'Europe/Warsaw')).toThrow('does not exist');
  });

  it('accepts the repeated fall-back time using the later occurrence', () => {
    expect(localDateTimeToEpoch('2026-10-25', '02:30', 'Europe/Warsaw')).toBe(Date.parse('2026-10-25T01:30:00Z'));
  });
});
