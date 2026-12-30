export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type RecurrenceMode = 'FIXED_SCHEDULE' | 'AFTER_COMPLETION';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function parseDate(value: string) {
  const match = DATE_PATTERN.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return date;
}

function formatDate(date: Date) {
  return `${date.getUTCFullYear().toString().padStart(4, '0')}-${(date.getUTCMonth() + 1).toString().padStart(2, '0')}-${date.getUTCDate().toString().padStart(2, '0')}`;
}

function addDays(date: Date, amount: number) {
  return new Date(date.getTime() + amount * DAY_MS);
}

function mondayIndex(date: Date) {
  return (date.getUTCDay() + 6) % 7;
}

function monthIndex(date: Date) {
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

function dateForMonth(year: number, month: number, day: number) {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay)));
}

export function nextRecurrenceDate(
  fromDate: string,
  frequency: RecurrenceFrequency,
  interval: number,
  anchorDay?: number | null,
): string {
  const from = parseDate(fromDate);
  if (!from) throw new RangeError('Data cyklu jest nieprawidłowa.');
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) throw new RangeError('Interwał cyklu musi wynosić od 1 do 365.');

  if (frequency === 'DAILY') return formatDate(addDays(from, interval));
  if (frequency === 'WEEKLY') return formatDate(addDays(from, interval * 7));

  const targetDay = anchorDay ?? from.getUTCDate();
  if (!Number.isInteger(targetDay) || targetDay < 1 || targetDay > 31) throw new RangeError('Dzień miesiąca cyklu jest nieprawidłowy.');
  return formatDate(dateForMonth(from.getUTCFullYear(), from.getUTCMonth() + interval, targetDay));
}

export function nextFixedScheduleDate(input: {
  anchorDate: string;
  afterDate: string;
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays?: readonly number[];
  anchorDay?: number | null;
}): string {
  const anchor = parseDate(input.anchorDate);
  const after = parseDate(input.afterDate);
  if (!anchor || !after) throw new RangeError('Data harmonogramu jest nieprawidłowa.');
  if (!Number.isInteger(input.interval) || input.interval < 1 || input.interval > 365) throw new RangeError('Interwał cyklu musi wynosić od 1 do 365.');
  const weekdays = input.weekdays?.length ? new Set(input.weekdays) : new Set([anchor.getUTCDay()]);
  if ([...weekdays].some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw new RangeError('Dni tygodnia cyklu są nieprawidłowe.');

  const start = after.getTime() < anchor.getTime() ? anchor : addDays(after, 1);
  for (let offset = 0; offset <= 3660; offset += 1) {
    const candidate = addDays(start, offset);
    const daysFromAnchor = Math.floor((candidate.getTime() - anchor.getTime()) / DAY_MS);
    let cadenceMatches = false;
    if (input.frequency === 'DAILY') cadenceMatches = daysFromAnchor % input.interval === 0;
    if (input.frequency === 'WEEKLY') {
      const anchorWeekStart = anchor.getTime() - mondayIndex(anchor) * DAY_MS;
      const candidateWeekStart = candidate.getTime() - mondayIndex(candidate) * DAY_MS;
      const weeksFromAnchor = Math.floor((candidateWeekStart - anchorWeekStart) / (7 * DAY_MS));
      cadenceMatches = weeksFromAnchor >= 0 && weeksFromAnchor % input.interval === 0 && weekdays.has(candidate.getUTCDay());
    }
    if (input.frequency === 'MONTHLY') {
      const monthsFromAnchor = monthIndex(candidate) - monthIndex(anchor);
      const day = input.anchorDay ?? anchor.getUTCDate();
      const expected = dateForMonth(candidate.getUTCFullYear(), candidate.getUTCMonth(), day);
      cadenceMatches = monthsFromAnchor >= 0 && monthsFromAnchor % input.interval === 0 && candidate.getTime() === expected.getTime();
    }
    if (cadenceMatches) return formatDate(candidate);
  }
  throw new RangeError('Nie udało się wyznaczyć kolejnego terminu cyklu.');
}

export function firstFixedScheduleDateOnOrAfter(input: {
  anchorDate: string;
  fromDate: string;
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays?: readonly number[];
  anchorDay?: number | null;
}): string {
  const previous = addDays(parseDate(input.fromDate) ?? new Date(Number.NaN), -1);
  if (Number.isNaN(previous.getTime())) throw new RangeError('Data harmonogramu jest nieprawidłowa.');
  return nextFixedScheduleDate({ ...input, afterDate: formatDate(previous) });
}

\n