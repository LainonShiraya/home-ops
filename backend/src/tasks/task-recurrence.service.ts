import { ConflictException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../prisma/contract.d.js';
import { DEFAULT_HOUSEHOLD_TIME_ZONE, assertValidTaskDeadline, localDateAt } from './task-deadline.js';
import { firstFixedScheduleDateOnOrAfter, nextFixedScheduleDate, nextRecurrenceDate, type RecurrenceFrequency, type RecurrenceMode } from './task-recurrence.js';
import { PrismaService } from '../prisma/prisma.service.js';

type PrismaTransaction = PostgresTransactionContext<Contract>;
type TaskSeriesRow = {
  id: string;
  householdId: string;
  templateTaskId: string;
  mode: RecurrenceMode;
  frequency: 'NONE' | RecurrenceFrequency;
  interval: number;
  weekdays: readonly number[];
  anchorDate: string | null;
  anchorDay: number | null;
};

export type NewRecurrenceConfig = {
  frequency: Exclude<RecurrenceFrequency, never>;
  interval: number;
  mode: RecurrenceMode;
  weekdays: number[];
};

@Injectable()
export class TaskRecurrenceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TaskRecurrenceService.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    void this.syncAll().catch((error: unknown) => this.logger.error('Recurring task startup sync failed', error));
    this.timer = setInterval(() => {
      void this.syncAll().catch((error: unknown) => this.logger.error('Recurring task sync failed', error));
    }, 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async syncAll() {
    const series = await this.prisma.db.orm.public.TaskSeries.where({ active: true, mode: 'FIXED_SCHEDULE' }).all();
    for (const row of series) {
      try { await this.syncSeries(row.id); }
      catch (error) { this.logger.error(`Could not sync task series ${row.id}`, error); }
    }
  }

  async syncHousehold(householdId: string) {
    const series = await this.prisma.db.orm.public.TaskSeries.where({ householdId, active: true, mode: 'FIXED_SCHEDULE' }).all();
    for (const row of series) {
      try { await this.syncSeries(row.id); }
      catch (error) { this.logger.error(`Could not sync task series ${row.id}`, error); }
    }
  }

  async createSeries(tx: PrismaTransaction, taskId: string, householdId: string, createdBy: string, config: NewRecurrenceConfig, anchorDate: string) {
    const id = randomUUID();
    const anchorDay = Number(anchorDate.slice(-2));
    const template = await tx.orm.public.Task.where({ householdId, id: taskId }).first();
    if (!template) throw new ConflictException('Nie można utworzyć serii bez zadania wzorcowego.');
    await tx.orm.public.TaskSeries.create({
      id,
      householdId,
      templateTaskId: taskId,
      templateDescription: template.description,
      templateSnapshot: true,
      mode: config.mode,
      frequency: config.frequency,
      interval: config.interval,
      weekdays: config.weekdays,
      anchorDate,
      anchorDay,
      active: true,
      nextOccurrenceDate: null,
      createdBy,
    });
    const templateItems = (await tx.orm.public.TaskChecklistItem.where({ householdId, taskId }).all())
      .sort((left, right) => left.position - right.position);
    for (const [position, item] of templateItems.entries()) {
      await tx.orm.public.TaskSeriesChecklistItem.create({
        id: randomUUID(), householdId, seriesId: id, content: item.content, position,
      });
    }
    await tx.orm.public.Task.where({ id: taskId }).updateFirst({ seriesId: id, occurrenceDate: anchorDate });
    return id;
  }

  async generateAfterCompletion(tx: PrismaTransaction, taskId: string, completedAt: Date) {
    const task = await tx.orm.public.Task.where({ id: taskId }).first();
    if (!task?.seriesId) return undefined;
    const series = await tx.orm.public.TaskSeries.where({ id: task.seriesId }).forUpdate().first();
    if (!series || !series.active || series.mode !== 'AFTER_COMPLETION') return undefined;
    const laterOccurrences = (await tx.orm.public.Task.where({ seriesId: series.id }).all())
      .filter((occurrence) => occurrence.id !== task.id
        && occurrence.occurrenceDate !== null
        && (task.occurrenceDate === null || occurrence.occurrenceDate > task.occurrenceDate))
      .sort((left, right) => (left.occurrenceDate ?? '').localeCompare(right.occurrenceDate ?? ''));
    // A skipped occurrence may already have created its successor. Preserve it,
    // and do not create a second branch if the skipped occurrence is restored
    // and then completed later.
    if (laterOccurrences[0]?.occurrenceDate) return laterOccurrences[0].occurrenceDate;
    const household = await tx.orm.public.Household.where({ id: task.householdId }).first();
    const timeZone = household?.timeZone ?? DEFAULT_HOUSEHOLD_TIME_ZONE;
    const completedDate = localDateAt(completedAt, timeZone);
    const recurrenceBaseDate = task.occurrenceDate && task.occurrenceDate > completedDate ? task.occurrenceDate : completedDate;
    const nextDate = await this.nextSafeAfterCompletionDate(tx, series, recurrenceBaseDate, timeZone);
    await this.createOccurrence(tx, { id: series.id, householdId: series.householdId, templateTaskId: series.templateTaskId, frequency: series.frequency }, nextDate);
    await tx.orm.public.TaskSeries.where({ id: series.id }).updateFirst({ nextOccurrenceDate: nextDate });
    return nextDate;
  }

  async skipOccurrence(tx: PrismaTransaction, taskId: string, skippedAt: Date) {
    const task = await tx.orm.public.Task.where({ id: taskId }).forUpdate().first();
    if (!task?.seriesId) return undefined;
    const series = await tx.orm.public.TaskSeries.where({ id: task.seriesId }).forUpdate().first();
    if (!series || !series.active || series.mode !== 'AFTER_COMPLETION') return undefined;
    const household = await tx.orm.public.Household.where({ id: task.householdId }).first();
    const skippedDate = localDateAt(skippedAt, household?.timeZone ?? DEFAULT_HOUSEHOLD_TIME_ZONE);
    const recurrenceBaseDate = task.occurrenceDate && task.occurrenceDate > skippedDate ? task.occurrenceDate : skippedDate;
    const nextDate = await this.nextSafeAfterCompletionDate(
      tx,
      series,
      recurrenceBaseDate,
      household?.timeZone ?? DEFAULT_HOUSEHOLD_TIME_ZONE,
    );
    await this.createOccurrence(tx, { id: series.id, householdId: series.householdId, templateTaskId: series.templateTaskId, frequency: series.frequency }, nextDate);
    await tx.orm.public.TaskSeries.where({ id: series.id }).updateFirst({ nextOccurrenceDate: nextDate });
    return nextDate;
  }

  private async syncSeries(seriesId: string) {
    await this.prisma.db.transaction(async (tx) => {
      const series = await tx.orm.public.TaskSeries.where({ id: seriesId }).forUpdate().first();
      if (!series || !series.active || series.mode !== 'FIXED_SCHEDULE') return;
      const household = await tx.orm.public.Household.where({ id: series.householdId }).first();
      const timeZone = household?.timeZone ?? DEFAULT_HOUSEHOLD_TIME_ZONE;
      const today = localDateAt(new Date(), timeZone);
      let anchorDate = series.anchorDate;
      if (!anchorDate) {
        anchorDate = today;
        await tx.orm.public.TaskSeries.where({ id: series.id }).updateFirst({ anchorDate, anchorDay: Number(today.slice(-2)) });
      }
      let nextDate = series.nextOccurrenceDate;
      if (!nextDate) {
        nextDate = nextFixedScheduleDate({
          anchorDate,
          afterDate: anchorDate,
          frequency: series.frequency as RecurrenceFrequency,
          interval: series.interval,
          weekdays: series.weekdays,
          anchorDay: series.anchorDay,
        });
      }
      if (nextDate < today) {
        nextDate = firstFixedScheduleDateOnOrAfter({
          anchorDate,
          fromDate: today,
          frequency: series.frequency as RecurrenceFrequency,
          interval: series.interval,
          weekdays: series.weekdays,
          anchorDay: series.anchorDay,
        });
      }
      if (nextDate === today) {
        const template = await tx.orm.public.Task.where({ householdId: series.householdId, id: series.templateTaskId }).first();
        if (template?.dueTime) {
          try {
            assertValidTaskDeadline(today, template.dueTime, timeZone);
          } catch {
            const following = nextFixedScheduleDate({
              anchorDate,
              afterDate: today,
              frequency: series.frequency as RecurrenceFrequency,
              interval: series.interval,
              weekdays: series.weekdays,
              anchorDay: series.anchorDay,
            });
            await tx.orm.public.TaskSeries.where({ id: series.id }).updateFirst({ nextOccurrenceDate: following });
            return;
          }
        }
        await this.createOccurrence(tx, { id: series.id, householdId: series.householdId, templateTaskId: series.templateTaskId, frequency: series.frequency }, nextDate);
        nextDate = nextFixedScheduleDate({
          anchorDate,
          afterDate: today,
          frequency: series.frequency as RecurrenceFrequency,
          interval: series.interval,
          weekdays: series.weekdays,
          anchorDay: series.anchorDay,
        });
      }
      await tx.orm.public.TaskSeries.where({ id: series.id }).updateFirst({ nextOccurrenceDate: nextDate });
    });
  }

  private async createOccurrence(
    tx: PrismaTransaction,
    series: Pick<TaskSeriesRow, 'id' | 'householdId' | 'templateTaskId' | 'frequency'>,
    occurrenceDate: string,
  ) {
    const existing = await tx.orm.public.Task.where({ seriesId: series.id, occurrenceDate }).first();
    if (existing) return existing;
    const template = await tx.orm.public.Task.where({ householdId: series.householdId, id: series.templateTaskId }).first();
    if (!template) throw new ConflictException('Nie można utworzyć kolejnego zadania, ponieważ brakuje wzorca serii.');
    const assignments = await tx.orm.public.TaskAssignment.where({ householdId: series.householdId, taskId: template.id }).all();
    if (assignments.length === 0) throw new ConflictException('Nie można utworzyć kolejnego zadania bez przypisanych domowników.');
    const seriesTemplate = await tx.orm.public.TaskSeries.where({ id: series.id, householdId: series.householdId }).first();
    const templateChecklist = seriesTemplate?.templateSnapshot
      ? (await tx.orm.public.TaskSeriesChecklistItem.where({ householdId: series.householdId, seriesId: series.id }).all())
        .sort((left, right) => left.position - right.position)
      : (await tx.orm.public.TaskChecklistItem.where({ householdId: series.householdId, taskId: template.id }).all())
        .sort((left, right) => left.position - right.position);
    const task = await tx.orm.public.Task.create({
      id: randomUUID(),
      householdId: series.householdId,
      title: template.title,
      description: seriesTemplate?.templateSnapshot ? seriesTemplate.templateDescription : template.description,
      category: template.category,
      status: 'TODO',
      priority: template.priority,
      repetition: series.frequency,
      createdAt: new Date().toISOString(),
      dueDate: template.dueDate ? occurrenceDate : null,
      dueTime: template.dueDate ? template.dueTime : null,
      seriesId: series.id,
      occurrenceDate,
      skippedAt: null,
      pointsAwarded: template.pointsAwarded,
      pointsAwardedTo: template.pointsAwardedTo,
      createdBy: template.createdBy,
      assigneeId: assignments.sort((left, right) => left.position - right.position)[0].userId,
    });
    for (const [position, assignment] of assignments.sort((left, right) => left.position - right.position).entries()) {
      await tx.orm.public.TaskAssignment.create({
        id: randomUUID(),
        householdId: series.householdId,
        taskId: task.id,
        userId: assignment.userId,
        position,
      });
    }
    for (const [position, item] of templateChecklist.entries()) {
      await tx.orm.public.TaskChecklistItem.create({
        id: randomUUID(),
        householdId: series.householdId,
        taskId: task.id,
        content: item.content,
        completed: false,
        position,
        completedBy: null,
        completedAt: null,
      });
    }
    return task;
  }

  private async nextSafeAfterCompletionDate(tx: PrismaTransaction, series: TaskSeriesRow, fromDate: string, timeZone: string) {
    const template = await tx.orm.public.Task.where({ householdId: series.householdId, id: series.templateTaskId }).first();
    let nextDate = nextRecurrenceDate(fromDate, series.frequency as RecurrenceFrequency, series.interval, series.anchorDay);
    for (let attempt = 0; attempt < 8 && template?.dueDate && template.dueTime; attempt += 1) {
      try {
        assertValidTaskDeadline(nextDate, template.dueTime, timeZone);
        return nextDate;
      } catch {
        nextDate = nextRecurrenceDate(nextDate, series.frequency as RecurrenceFrequency, series.interval, series.anchorDay);
      }
    }
    return nextDate;
  }
}
