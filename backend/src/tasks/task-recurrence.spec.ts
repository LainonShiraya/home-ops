import { describe, expect, it } from 'vitest';
import { firstFixedScheduleDateOnOrAfter, nextFixedScheduleDate, nextRecurrenceDate } from './task-recurrence.js';

describe('task recurrence date calculations', () => {
  it('calculates daily and weekly intervals from completion dates', () => {
    expect(nextRecurrenceDate('2026-12-30', 'DAILY', 3)).toBe('2027-01-02');
    expect(nextRecurrenceDate('2026-12-30', 'WEEKLY', 2)).toBe('2027-01-13');
  });

  it('preserves the original monthly day across short months and leap years', () => {
    expect(nextRecurrenceDate('2024-01-31', 'MONTHLY', 1, 31)).toBe('2024-02-29');
    expect(nextRecurrenceDate('2024-02-29', 'MONTHLY', 1, 31)).toBe('2024-03-31');
    expect(nextRecurrenceDate('2026-01-30', 'MONTHLY', 1, 30)).toBe('2026-02-28');
    expect(nextRecurrenceDate('2026-01-31', 'MONTHLY', 2, 31)).toBe('2026-03-31');
  });

  it('keeps fixed daily and weekly cadence independent of completion time', () => {
    expect(nextFixedScheduleDate({ anchorDate: '2026-12-28', afterDate: '2026-12-30', frequency: 'DAILY', interval: 2 })).toBe('2027-01-01');
    expect(nextFixedScheduleDate({ anchorDate: '2026-12-28', afterDate: '2026-12-29', frequency: 'WEEKLY', interval: 1 })).toBe('2027-01-04');
  });

  it('keeps the fixed monthly anchor day through short months', () => {
    expect(nextFixedScheduleDate({ anchorDate: '2024-01-31', afterDate: '2024-01-31', frequency: 'MONTHLY', interval: 1, anchorDay: 31 })).toBe('2024-02-29');
    expect(nextFixedScheduleDate({ anchorDate: '2024-01-31', afterDate: '2024-02-29', frequency: 'MONTHLY', interval: 1, anchorDay: 31 })).toBe('2024-03-31');
  });

  it('selects chosen weekdays on each configured week', () => {
    expect(nextFixedScheduleDate({
      anchorDate: '2026-12-28',
      afterDate: '2026-12-28',
      frequency: 'WEEKLY',
      interval: 1,
      weekdays: [2, 4],
    })).toBe('2026-12-29');
    expect(nextFixedScheduleDate({
      anchorDate: '2026-12-28',
      afterDate: '2026-12-31',
      frequency: 'WEEKLY',
      interval: 2,
      weekdays: [2, 4],
    })).toBe('2027-01-12');
  });

  it('skips overdue fixed occurrences and returns the first date on or after today', () => {
    expect(firstFixedScheduleDateOnOrAfter({
      anchorDate: '2026-12-01',
      fromDate: '2026-12-30',
      frequency: 'DAILY',
      interval: 3,
    })).toBe('2026-12-31');
  });

  it('rejects invalid intervals and weekday values', () => {
    expect(() => nextRecurrenceDate('2026-12-30', 'DAILY', 0)).toThrow();
    expect(() => nextFixedScheduleDate({ anchorDate: '2026-12-28', afterDate: '2026-12-28', frequency: 'WEEKLY', interval: 1, weekdays: [7] })).toThrow();
  });
});
