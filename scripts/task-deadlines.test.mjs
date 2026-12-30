import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTaskDeadline,
  getTaskGroup,
  isTaskOverdue,
  localDateAt,
  localDateTimeToEpoch,
  sortTasks,
} from '../src/utils/taskDeadline.ts';

const zone = 'Europe/Warsaw';
const task = (id, fields = {}) => ({
  id,
  householdId: 'home',
  title: id,
  category: 'Dom',
  status: 'todo',
  priority: 'medium',
  assigneeId: 'user',
  dueDate: null,
  dueTime: null,
  repetition: 'none',
  pointsAwarded: 0,
  createdBy: 'user',
  createdAt: '2027-01-01T00:00:00.000Z',
  ...fields,
});

test('handles no deadline, a calendar date, and a local date-time', () => {
  const now = new Date('2027-01-15T13:00:00Z');
  assert.equal(formatTaskDeadline(task('none'), now, zone), 'Bez terminu');
  assert.equal(formatTaskDeadline(task('today', { dueDate: '2027-01-15' }), now, zone), 'Dzisiaj — bez godziny');
  assert.equal(formatTaskDeadline(task('timed', { dueDate: '2027-01-15', dueTime: '14:30' }), now, zone), 'Dzisiaj, 14:30');
  assert.equal(formatTaskDeadline(task('tomorrow', { dueDate: '2027-01-16', dueTime: '09:00' }), now, zone), 'Jutro, 09:00');
  assert.equal(formatTaskDeadline(task('later', { dueDate: '2027-01-17', dueTime: '18:00' }), now, zone), '17.01.2027, 18:00');
});

test('marks timed and all-day deadlines overdue at their correct local boundaries', () => {
  const timed = task('timed', { dueDate: '2027-01-15', dueTime: '14:30' });
  assert.equal(isTaskOverdue(timed, new Date('2027-01-15T13:29:59Z'), zone), false);
  assert.equal(isTaskOverdue(timed, new Date('2027-01-15T13:30:00Z'), zone), true);
  const allDay = task('all-day', { dueDate: '2027-01-15' });
  assert.equal(isTaskOverdue(allDay, new Date('2027-01-15T22:59:59Z'), zone), false);
  assert.equal(isTaskOverdue(allDay, new Date('2027-01-15T23:00:00Z'), zone), true);
  assert.equal(isTaskOverdue(task('none'), new Date('2030-01-01T00:00:00Z'), zone), false);
  assert.equal(isTaskOverdue({ ...allDay, status: 'completed' }, new Date('2030-01-01T00:00:00Z'), zone), false);
});

test('does not mark skipped tasks overdue and groups them separately from completed tasks', () => {
  const now = new Date('2027-01-15T13:00:00Z');
  const skipped = task('skipped', { dueDate: '2027-01-01', skippedAt: '2027-01-15T12:00:00Z' });
  assert.equal(isTaskOverdue(skipped, now, zone), false);
  assert.notEqual(formatTaskDeadline(skipped, now, zone), 'Po terminie');
  assert.equal(getTaskGroup(skipped, now, zone), 'Pominięte');
  assert.equal(getTaskGroup({ ...skipped, skippedAt: null, status: 'completed' }, now, zone), 'Ukończone');
});

test('resolves Europe/Warsaw DST dates, rejects the spring gap, and handles fall-back overlap', () => {
  assert.equal(localDateTimeToEpoch('2026-03-29', '02:30', zone), undefined);
  const fallBack = localDateTimeToEpoch('2026-10-25', '02:30', zone);
  assert.equal(fallBack, Date.parse('2026-10-25T01:30:00Z'));
  assert.equal(localDateAt(new Date('2026-03-28T23:30:00Z'), zone), '2026-03-29');
});

test('sorts by nearest deadline into overdue, today, future, no-deadline, completed groups', () => {
  const now = new Date('2027-01-15T13:00:00Z');
  const rows = [
    task('completed', { status: 'completed', dueDate: '2027-01-01' }),
    task('no-date'),
    task('future', { dueDate: '2027-01-16' }),
    task('today-all-day', { dueDate: '2027-01-15' }),
    task('today-time', { dueDate: '2027-01-15', dueTime: '15:00' }),
    task('overdue', { dueDate: '2027-01-14' }),
  ];
  assert.deepEqual(sortTasks(rows, 'due-nearest', now, zone).map((row) => row.id), [
    'overdue', 'today-time', 'today-all-day', 'future', 'no-date', 'completed',
  ]);
  assert.equal(getTaskGroup(rows[0], now, zone), 'Ukończone');
});

test('supports every sort mode, keeps completed tasks last, and preserves stable ties', () => {
  const now = new Date('2027-01-15T13:00:00Z');
  const rows = [
    task('same-first', { dueDate: '2027-01-20', priority: 'low', createdAt: '2027-01-01T00:00:00Z' }),
    task('same-second', { dueDate: '2027-01-20', priority: 'low', createdAt: '2027-01-01T00:00:00Z' }),
    task('high', { dueDate: '2027-01-16', priority: 'high', createdAt: '2027-01-03T00:00:00Z' }),
    task('low', { dueDate: '2027-01-18', priority: 'low', createdAt: '2027-01-02T00:00:00Z' }),
    task('done', { status: 'completed', priority: 'high', createdAt: '2030-01-01T00:00:00Z' }),
  ];
  assert.deepEqual(sortTasks(rows, 'due-farthest', now, zone).map((row) => row.id), ['same-first', 'same-second', 'low', 'high', 'done']);
  assert.deepEqual(sortTasks(rows, 'priority-high', now, zone).map((row) => row.id), ['high', 'same-first', 'same-second', 'low', 'done']);
  assert.deepEqual(sortTasks(rows, 'priority-low', now, zone).map((row) => row.id), ['same-first', 'same-second', 'low', 'high', 'done']);
  assert.deepEqual(sortTasks(rows, 'created-newest', now, zone).map((row) => row.id), ['high', 'low', 'same-first', 'same-second', 'done']);
  assert.deepEqual(sortTasks(rows, 'created-oldest', now, zone).map((row) => row.id), ['same-first', 'same-second', 'low', 'high', 'done']);
  const filtered = sortTasks(rows.filter((row) => row.priority === 'high'), 'due-nearest', now, zone);
  assert.deepEqual(filtered.map((row) => row.id), ['high', 'done']);
});
