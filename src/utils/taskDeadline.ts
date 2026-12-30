import type { Task } from '../types/task';

export const DEFAULT_HOUSEHOLD_TIME_ZONE = 'Europe/Warsaw';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

function localPartsAt(epochMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, calendar: 'iso8601', numberingSystem: 'latn', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(epochMs));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day), hour: Number(values.hour), minute: Number(values.minute), second: Number(values.second) };
}

export function localDateAt(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, calendar: 'iso8601', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/** Returns the later instant for repeated fall-back wall times and rejects DST gaps. */
export function localDateTimeToEpoch(dateText: string, timeText: string, timeZone: string): number | undefined {
  const date = DATE_PATTERN.exec(dateText);
  const time = TIME_PATTERN.exec(timeText);
  if (!date || !time || Number(time[1]) > 23 || Number(time[2]) > 59 || Number(time[3] ?? 0) > 59) return undefined;
  const year = Number(date[1]), month = Number(date[2]), day = Number(date[3]);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return undefined;
  const expected = { year, month, day, hour: Number(time[1]), minute: Number(time[2]), second: Number(time[3] ?? 0) };
  const targetAsUtc = Date.UTC(year, month - 1, day, expected.hour, expected.minute, expected.second);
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

export function isTaskOverdue(task: Pick<Task, 'dueDate' | 'dueTime' | 'status' | 'skippedAt'>, now: Date, timeZone: string): boolean {
  if (task.status === 'completed' || task.skippedAt || !task.dueDate) return false;
  const today = localDateAt(now, timeZone);
  if (!task.dueTime) return task.dueDate < today;
  const deadline = localDateTimeToEpoch(task.dueDate, task.dueTime, timeZone);
  return deadline !== undefined && now.getTime() >= deadline;
}

export function formatTaskDeadline(task: Pick<Task, 'dueDate' | 'dueTime' | 'status' | 'skippedAt'>, now: Date, timeZone: string): string {
  if (!task.dueDate) return 'Bez terminu';
  if (isTaskOverdue(task, now, timeZone)) return 'Po terminie';
  const today = localDateAt(now, timeZone);
  const tomorrowDate = new Date(`${today}T00:00:00Z`);
  tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
  const tomorrow = tomorrowDate.toISOString().slice(0, 10);
  const dayLabel = task.dueDate === today ? 'Dzisiaj' : task.dueDate === tomorrow ? 'Jutro' : new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${task.dueDate}T00:00:00Z`));
  return task.dueTime ? `${dayLabel}, ${task.dueTime.slice(0, 5)}` : `${dayLabel} — bez godziny`;
}

export type TaskSort = 'due-nearest' | 'due-farthest' | 'priority-high' | 'priority-low' | 'created-newest' | 'created-oldest';

export const taskSortOptions: Array<{ value: TaskSort; label: string }> = [
  { value: 'due-nearest', label: 'Termin — najbliższe' },
  { value: 'due-farthest', label: 'Termin — najdalsze' },
  { value: 'priority-high', label: 'Priorytet — najwyższy' },
  { value: 'priority-low', label: 'Priorytet — najniższy' },
  { value: 'created-newest', label: 'Data utworzenia — najnowsze' },
  { value: 'created-oldest', label: 'Data utworzenia — najstarsze' },
];

const priorityValue: Record<Task['priority'], number> = { high: 0, medium: 1, low: 2 };

function compareDueDate(left: Task, right: Task, timeZone: string, now: Date) {
  const leftDue = left.dueDate;
  const rightDue = right.dueDate;
  if (!leftDue && !rightDue) return 0;
  if (!leftDue) return 1;
  if (!rightDue) return -1;
  const leftOverdue = isTaskOverdue(left, now, timeZone);
  const rightOverdue = isTaskOverdue(right, now, timeZone);
  if (leftOverdue !== rightOverdue) return leftOverdue ? -1 : 1;
  const dayCompare = leftDue.localeCompare(rightDue);
  if (dayCompare !== 0) return dayCompare;
  if (!left.dueTime && !right.dueTime) return 0;
  if (!left.dueTime) return 1;
  if (!right.dueTime) return -1;
  return left.dueTime.localeCompare(right.dueTime);
}

export function getTaskGroup(task: Task, now: Date, timeZone: string): string {
  if (task.skippedAt) return 'Pominięte';
  if (task.status === 'completed') return 'Ukończone';
  if (!task.dueDate) return 'Bez terminu';
  if (isTaskOverdue(task, now, timeZone)) return 'Po terminie';
  const today = localDateAt(now, timeZone);
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (task.dueDate === today) return 'Dzisiaj';
  if (task.dueDate === tomorrow.toISOString().slice(0, 10)) return 'Jutro';
  return 'Nadchodzące';
}

export function sortTasks(tasks: readonly Task[], sort: TaskSort, now: Date, timeZone: string): Task[] {
  return tasks.map((task, index) => ({ task, index })).sort((left, right) => {
    const a = left.task, b = right.task;
    const aCompleted = a.status === 'completed', bCompleted = b.status === 'completed';
    if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
    const aSkipped = Boolean(a.skippedAt), bSkipped = Boolean(b.skippedAt);
    if (aSkipped !== bSkipped) return aSkipped ? 1 : -1;
    let order = 0;
    switch (sort) {
      case 'due-nearest': order = compareDueDate(a, b, timeZone, now); break;
      case 'due-farthest': order = compareDueDate(b, a, timeZone, now); break;
      case 'priority-high': order = priorityValue[a.priority] - priorityValue[b.priority]; break;
      case 'priority-low': order = priorityValue[b.priority] - priorityValue[a.priority]; break;
      case 'created-newest': order = (b.createdAt ?? '').localeCompare(a.createdAt ?? ''); break;
      case 'created-oldest': order = (a.createdAt ?? '').localeCompare(b.createdAt ?? ''); break;
    }
    return order || left.index - right.index;
  }).map(({ task }) => task);
}
