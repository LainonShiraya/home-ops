export const DEFAULT_HOUSEHOLD_TIME_ZONE = 'Europe/Warsaw';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

export function isValidCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText] = match;
  const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText)));
  return date.getUTCFullYear() === Number(yearText)
    && date.getUTCMonth() === Number(monthText) - 1
    && date.getUTCDate() === Number(dayText);
}

export function isValidLocalTime(value: string): boolean {
  const match = TIME_PATTERN.exec(value);
  return Boolean(match && Number(match[1]) <= 23 && Number(match[2]) <= 59 && Number(match[3] ?? 0) <= 59);
}

function localPartsAt(epochMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(epochMs));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

/** Returns the later instant for repeated fall-back wall times, and rejects DST gaps. */
export function localDateTimeToEpoch(dateText: string, timeText: string, timeZone: string): number | undefined {
  if (!isValidCalendarDate(dateText) || !isValidLocalTime(timeText)) return undefined;
  const date = DATE_PATTERN.exec(dateText)!;
  const time = TIME_PATTERN.exec(timeText)!;
  const expected = {
    year: Number(date[1]), month: Number(date[2]), day: Number(date[3]),
    hour: Number(time[1]), minute: Number(time[2]), second: Number(time[3] ?? 0),
  };
  const targetAsUtc = Date.UTC(expected.year, expected.month - 1, expected.day, expected.hour, expected.minute, expected.second);
  let guess = targetAsUtc;
  const seen = new Set<number>();
  try {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (seen.has(guess)) return undefined;
      seen.add(guess);
      const actual = localPartsAt(guess, timeZone);
      const representedAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
      const difference = targetAsUtc - representedAsUtc;
      if (difference === 0) return guess;
      guess += difference;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function localDateAt(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function assertValidTaskDeadline(date: string | null | undefined, time: string | null | undefined, timeZone: string): void {
  if (time && !date) throw new RangeError('A task time requires a task date.');
  if (date && !isValidCalendarDate(date)) throw new RangeError('Task date must be a valid ISO calendar date.');
  if (time && !isValidLocalTime(time)) throw new RangeError('Task time must use 24-hour HH:mm format.');
  if (date && time && localDateTimeToEpoch(date, time, timeZone) === undefined) {
    throw new RangeError('Task time does not exist in the household time zone on that date.');
  }
}
