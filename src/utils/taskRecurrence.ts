import type { TaskRecurrenceMode, TaskRepetition } from '../types/task';

type Frequency = Exclude<TaskRepetition, 'none'>;

const DAY_MS = 86_400_000;
const parse = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};
const format = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;

function addInterval(anchorText: string, frequency: Frequency, interval: number, anchorDay?: number | null) {
  const anchor = parse(anchorText);
  if (frequency === 'daily') return format(new Date(anchor.getTime() + interval * DAY_MS));
  if (frequency === 'weekly') return format(new Date(anchor.getTime() + interval * 7 * DAY_MS));
  const month = anchor.getUTCMonth() + interval;
  const lastDay = new Date(Date.UTC(anchor.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return format(new Date(Date.UTC(anchor.getUTCFullYear(), month, Math.min(anchorDay ?? anchor.getUTCDate(), lastDay))));
}

export function getNextTaskRecurrencePreview(input: {
  anchorDate: string;
  frequency: Frequency;
  interval: number;
  mode: TaskRecurrenceMode;
  weekdays: number[];
  anchorDay?: number | null;
}): string {
  if (input.mode === 'AFTER_COMPLETION' || input.frequency !== 'weekly' || input.weekdays.length === 0) {
    return addInterval(input.anchorDate, input.frequency, input.interval, input.anchorDay);
  }
  const anchor = parse(input.anchorDate);
  for (let offset = 1; offset <= 3660; offset += 1) {
    const candidate = new Date(anchor.getTime() + offset * DAY_MS);
    const weekStart = (date: Date) => date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY_MS;
    const weeks = Math.floor((weekStart(candidate) - weekStart(anchor)) / (7 * DAY_MS));
    if (weeks % input.interval === 0 && input.weekdays.includes(candidate.getUTCDay())) return format(candidate);
  }
  return addInterval(input.anchorDate, input.frequency, input.interval, input.anchorDay);
}

export function describeTaskRecurrence(
  frequency: Frequency,
  interval: number,
  mode: TaskRecurrenceMode,
  weekdays: number[],
  time?: string | null,
): string {
  const withTime = time ? ` o ${time.slice(0, 5)}` : '';
  if (frequency === 'daily') return `${interval === 1 ? 'Codziennie' : `Co ${interval} dni`}${mode === 'AFTER_COMPLETION' ? ' od ukończenia' : ''}${withTime}`;
  if (frequency === 'weekly' && mode === 'FIXED_SCHEDULE' && weekdays.length > 0) {
    const names = ['niedzielę', 'poniedziałek', 'wtorek', 'środę', 'czwartek', 'piątek', 'sobotę'];
    const selectedDays = `w ${weekdays.map((day) => names[day]).join(' i ')}`;
    return `${interval === 1 ? 'W każdy ' : `Co ${interval} ${interval < 5 ? 'tygodnie' : 'tygodni'}: `}${interval === 1 ? weekdays.map((day) => names[day]).join(' i ') : selectedDays}${withTime}`;
  }
  if (frequency === 'weekly') return `${interval === 1 ? 'Co tydzień' : `Co ${interval} ${interval < 5 ? 'tygodnie' : 'tygodni'}`}${mode === 'AFTER_COMPLETION' ? ' od ukończenia' : ''}${withTime}`;
  return `${interval === 1 ? 'Co miesiąc' : `Co ${interval} ${interval < 5 ? 'miesiące' : 'miesięcy'}`}${mode === 'AFTER_COMPLETION' ? ' od ukończenia' : ''}${withTime}`;
}

export function formatRecurrencePreview(date: string): string {
  return parse(date).toLocaleDateString('pl-PL', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
}
