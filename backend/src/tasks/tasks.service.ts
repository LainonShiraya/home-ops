import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PointsLedgerService } from '../points/points-ledger.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { UpdateTaskDto } from './dto/update-task.dto.js';
import { splitTaskPoints } from './task-points.js';
import { DEFAULT_HOUSEHOLD_TIME_ZONE, assertValidTaskDeadline } from './task-deadline.js';
import { TaskRecurrenceService, type NewRecurrenceConfig } from './task-recurrence.service.js';
import { localDateAt } from './task-deadline.js';
import { NotificationsService } from '../notifications/notifications.service.js';

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pointsLedger: PointsLedgerService,
    private readonly recurrence: TaskRecurrenceService,
    private readonly notifications: NotificationsService,
  ) {}

  async findAll(householdId: string, actorId: string) {
    if (!householdId) throw new BadRequestException('householdId is required.');
    await this.requireActiveMember(householdId, actorId);
    await this.recurrence.syncHousehold(householdId);
    const orm = this.prisma.db.orm.public;
    const [tasks, assignments, completions, awards, members, series, checklistItems] = await Promise.all([
      orm.Task.where({ householdId }).all(),
      orm.TaskAssignment.where({ householdId }).all(),
      orm.TaskCompletion.where({ householdId, reopenedAt: null }).all(),
      orm.TaskCompletionAward.where({ householdId }).all(),
      orm.HouseholdMember.where({ householdId })
        .include('user', (user) => user.select('id', 'name', 'username', 'email'))
        .all(),
      orm.TaskSeries.where({ householdId }).all(),
      orm.TaskChecklistItem.where({ householdId }).all(),
    ]);
    const memberById = new Map(members.map((member) => [member.userId, member]));
    const memberName = (userId: string) => {
      const user = memberById.get(userId)?.user;
      return user?.name ?? user?.username ?? user?.email ?? 'Čłonek domu';
    };
    const completionByTask = new Map(completions.map((completion) => [completion.taskId, completion]));
    const seriesById = new Map(series.map((row) => [row.id, row]));
    return tasks.map((task) => {
      const taskAssignments = assignments
        .filter((assignment) => assignment.taskId === task.id)
        .sort((left, right) => left.position - right.position);
      const completion = completionByTask.get(task.id);
      return {
        ...task,
        recurrence: task.seriesId ? (() => {
          const row = seriesById.get(task.seriesId);
          return row ? {
            frequency: row.frequency,
            interval: row.interval,
            mode: row.mode,
            weekdays: row.weekdays,
            anchorDay: row.anchorDay,
            active: row.active,
          } : null;
        })() : null,
        assigneeIds: taskAssignments.map((assignment) => assignment.userId),
        assignees: taskAssignments.map((assignment) => ({
          id: assignment.userId,
          name: memberName(assignment.userId),
          active: memberById.get(assignment.userId)?.status === 'ACTIVE',
        })),
        completion: completion ? {
          completedBy: completion.completedBy,
          completedByName: memberName(completion.completedBy),
          awards: awards
            .filter((award) => award.taskCompletionId === completion.id)
            .sort((left, right) => left.position - right.position)
            .map(({ userId, pointsAwarded, position }) => ({ userId, name: memberName(userId), pointsAwarded, position })),
        } : null,
        checklistItems: checklistItems
          .filter((item) => item.taskId === task.id)
          .sort((left, right) => left.position - right.position)
          .map((item) => ({
            id: item.id,
            content: item.content,
            completed: item.completed,
            position: item.position,
            createdAt: item.createdAt,
            completedBy: item.completedBy,
            completedByName: item.completedBy ? memberName(item.completedBy) : null,
            completedAt: item.completedAt,
          })),
      };
    });
  }

  async create(dto: CreateTaskDto, actorId: string) {
    if (dto.description !== undefined && dto.description !== null) this.validateDescription(dto.description);
    const assigneeIds = this.resolveAssigneeIds(dto.assigneeIds, dto.assigneeId);
    return this.prisma.db.transaction(async (tx) => {
      await this.requireActiveMember(dto.householdId, actorId, tx.orm);
      const household = await tx.orm.public.Household.where({ id: dto.householdId }).first();
      if (!household) throw new NotFoundException('Household not found.');
      this.validateTaskDeadline(dto.dueDate, dto.dueTime, household.timeZone);
      const repetition = dto.repetition ?? 'NONE';
      const recurrence = repetition === 'NONE' ? undefined : this.resolveRecurrence(repetition, dto.recurrenceInterval, dto.recurrenceMode, dto.recurrenceWeekdays);
      await this.requireActiveAssignments(dto.householdId, assigneeIds, tx.orm);
      const pointsAwardedTo = dto.pointsAwardedTo ?? null;
      if (pointsAwardedTo) await this.requireActiveMember(dto.householdId, pointsAwardedTo, tx.orm);

      const task = await tx.orm.public.Task.create({
        id: randomUUID(),
        householdId: dto.householdId,
        title: dto.title,
        description: dto.description ?? null,
        category: dto.category,
        priority: dto.priority,
        repetition,
        createdAt: new Date().toISOString(),
        dueDate: dto.dueDate ?? null,
        dueTime: dto.dueTime ?? null,
        assigneeId: assigneeIds[0],
        createdBy: actorId,
        pointsAwarded: dto.pointsAwarded ?? 0,
        pointsAwardedTo,
      });
      await this.replaceAssignments(tx.orm, dto.householdId, task.id, assigneeIds);
      for (const recipientId of assigneeIds) {
        await this.notifications.enqueue(tx.orm, `task-assigned:${task.id}`, 'TASK_ASSIGNED', dto.householdId, recipientId, actorId);
      }
      if (dto.checklistItems !== undefined) await this.replaceChecklistItems(tx.orm, dto.householdId, task.id, dto.checklistItems);
      if (recurrence) {
        const anchorDate = dto.dueDate ?? localDateAt(new Date(), household.timeZone);
        const seriesId = await this.recurrence.createSeries(tx, task.id, dto.householdId, actorId, recurrence, anchorDate);
        return { ...task, seriesId, occurrenceDate: anchorDate };
      }
      return task;
    });
  }

  async update(id: string, dto: UpdateTaskDto, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const task = await tx.orm.public.Task.where({ id }).forUpdate().first();
      if (!task) throw new NotFoundException('Task not found.');
      const membership = await this.requireActiveMember(task.householdId, actorId, tx.orm);
      if (task.createdBy !== actorId && membership.role === 'MEMBER') {
        throw new ForbiddenException('Only the task creator or a household admin can edit this task.');
      }
      if (task.status === 'COMPLETED') {
        throw new ConflictException('A completed task cannot be edited. Reopen it first.');
      }
      if (task.skippedAt) throw new ConflictException('Nie można edytować pominiętego wystąpienia.');
      if (dto.description !== undefined && dto.description !== null) this.validateDescription(dto.description);

      const {
        assigneeId: legacyAssigneeId,
        assigneeIds: requestedAssigneeIds,
        dueDate: requestedDueDate,
        dueTime: requestedDueTime,
        repetition: requestedRepetition,
        recurrenceInterval,
        recurrenceMode,
        recurrenceWeekdays,
        recurrenceScope,
        checklistItems: requestedChecklistItems,
        ...taskFields
      } = dto;
      const assignmentsChanged = requestedAssigneeIds !== undefined || legacyAssigneeId !== undefined;
      const assigneeIds = assignmentsChanged
        ? this.resolveAssigneeIds(requestedAssigneeIds, legacyAssigneeId)
        : undefined;
      const assignmentChangeId = assigneeIds ? randomUUID() : undefined;
      const priorAssignments = assignmentsChanged
        ? await tx.orm.public.TaskAssignment.where({ householdId: task.householdId, taskId: task.id }).all()
        : [];
      if (assigneeIds) await this.requireActiveAssignments(task.householdId, assigneeIds, tx.orm);
      if (dto.pointsAwardedTo) await this.requireActiveMember(task.householdId, dto.pointsAwardedTo, tx.orm);

      const household = await tx.orm.public.Household.where({ id: task.householdId }).first();
      if (!household) throw new NotFoundException('Household not found.');
      const dueDate = requestedDueDate === undefined ? task.dueDate : requestedDueDate;
      const dueTime = requestedDueDate === null ? null : requestedDueTime === undefined ? task.dueTime : requestedDueTime;
      this.validateTaskDeadline(dueDate, dueTime, household.timeZone);

      const updated = await tx.orm.public.Task.where({ id }).updateFirst({
        ...taskFields,
        ...(requestedRepetition !== undefined && (!task.seriesId || recurrenceScope === 'THIS_AND_FUTURE') ? { repetition: requestedRepetition } : {}),
        ...(requestedDueDate !== undefined ? { dueDate: requestedDueDate } : {}),
        ...(requestedDueDate === null ? { dueTime: null } : requestedDueTime !== undefined ? { dueTime: requestedDueTime } : {}),
        ...(assigneeIds ? { assigneeId: assigneeIds[0] } : {}),
      });
      if (assigneeIds) {
        const previouslyAssigned = new Set(priorAssignments.map((assignment) => assignment.userId));
        await this.replaceAssignments(tx.orm, task.householdId, task.id, assigneeIds);
        for (const recipientId of assigneeIds) {
          if (!previouslyAssigned.has(recipientId)) {
            await this.notifications.enqueue(tx.orm, `task-assigned:${task.id}:${assignmentChangeId}`, 'TASK_ASSIGNED', task.householdId, recipientId, actorId);
          }
        }
      }
      if (requestedChecklistItems !== undefined) {
        await this.replaceChecklistItems(tx.orm, task.householdId, task.id, requestedChecklistItems);
      }
      if (task.seriesId && recurrenceScope === 'THIS_AND_FUTURE') {
        const series = await tx.orm.public.TaskSeries.where({ id: task.seriesId }).forUpdate().first();
        const editedTask = updated ?? task;
        if (series) {
          if (dto.description !== undefined) {
            await tx.orm.public.TaskSeries.where({ id: series.id }).updateFirst({ templateDescription: editedTask.description, templateSnapshot: true });
          }
          if (requestedChecklistItems !== undefined) {
            await this.replaceSeriesChecklistItems(tx.orm, task.householdId, series.id, requestedChecklistItems);
          }
          const nextFrequency = dto.repetition ?? series.frequency;
          if (nextFrequency === 'NONE') {
            await tx.orm.public.TaskSeries.where({ id: series.id }).updateFirst({ active: false });
          } else {
            const config = this.resolveRecurrence(nextFrequency, recurrenceInterval ?? series.interval, recurrenceMode ?? series.mode, recurrenceWeekdays ?? series.weekdays);
            await tx.orm.public.TaskSeries.where({ id: series.id }).updateFirst({
              frequency: config.frequency,
              interval: config.interval,
              mode: config.mode,
              weekdays: config.weekdays,
              templateTaskId: task.id,
              anchorDate: requestedDueDate === undefined ? series.anchorDate : requestedDueDate ?? localDateAt(new Date(), household.timeZone),
              anchorDay: requestedDueDate === undefined ? series.anchorDay : Number((requestedDueDate ?? localDateAt(new Date(), household.timeZone)).slice(-2)),
              nextOccurrenceDate: null,
              active: true,
            });
            const future = await tx.orm.public.Task.where({ seriesId: series.id }).all();
            const templateAssignments = (await tx.orm.public.TaskAssignment.where({ householdId: task.householdId, taskId: task.id }).all())
              .sort((left, right) => left.position - right.position);
            const templateAssigneeIds = templateAssignments.map((assignment) => assignment.userId);
            for (const occurrence of future) {
              if (occurrence.id === task.id || occurrence.status === 'COMPLETED' || occurrence.skippedAt) continue;
              if (task.occurrenceDate && occurrence.occurrenceDate && occurrence.occurrenceDate < task.occurrenceDate) continue;
              await tx.orm.public.Task.where({ id: occurrence.id }).updateFirst({
                title: editedTask.title,
                description: editedTask.description,
                category: editedTask.category,
                priority: editedTask.priority,
                repetition: config.frequency,
                dueDate: editedTask.dueDate ? occurrence.occurrenceDate : null,
                dueTime: editedTask.dueDate ? editedTask.dueTime : null,
                pointsAwarded: editedTask.pointsAwarded,
                pointsAwardedTo: editedTask.pointsAwardedTo,
                assigneeId: templateAssigneeIds[0] ?? task.assigneeId,
              });
              if (requestedChecklistItems !== undefined) {
                await this.replaceChecklistItems(tx.orm, task.householdId, occurrence.id, requestedChecklistItems);
              }
              if (templateAssigneeIds.length > 0) {
                const oldAssignments = await tx.orm.public.TaskAssignment.where({ householdId: task.householdId, taskId: occurrence.id }).all();
                const oldAssigneeIds = new Set(oldAssignments.map((assignment) => assignment.userId));
                await this.replaceAssignments(tx.orm, task.householdId, occurrence.id, templateAssigneeIds);
                if (assignmentsChanged) {
                  for (const recipientId of templateAssigneeIds) {
                    if (!oldAssigneeIds.has(recipientId)) {
                      await this.notifications.enqueue(tx.orm, `task-assigned:${occurrence.id}:${assignmentChangeId}`, 'TASK_ASSIGNED', task.householdId, recipientId, actorId);
                    }
                  }
                }
              }
            }
          }
        }
      } else if (!task.seriesId && (dto.repetition ?? task.repetition) !== 'NONE') {
        const frequency = dto.repetition ?? task.repetition;
        if (frequency !== 'NONE') {
          const config = this.resolveRecurrence(frequency, recurrenceInterval, recurrenceMode, recurrenceWeekdays);
          await this.recurrence.createSeries(tx, task.id, task.householdId, actorId, config, updated?.dueDate ?? localDateAt(new Date(), household.timeZone));
        }
      }
      return updated;
    });
  }

  async remove(id: string, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const task = await tx.orm.public.Task.where({ id }).forUpdate().first();
      if (!task) throw new NotFoundException('Task not found.');
      const membership = await this.requireActiveMember(task.householdId, actorId, tx.orm);
      if (task.createdBy !== actorId && membership.role === 'MEMBER') {
        throw new ForbiddenException('Only the task creator or a household admin can delete this task.');
      }
      if (task.status === 'COMPLETED') {
        throw new ConflictException('A completed task cannot be deleted. Reopen it first.');
      }
      if (task.seriesId) throw new ConflictException('Zadania z serii nie można usunąć. Zakończ powtarzanie, aby zachować historię cyklu.');
      const history = await tx.orm.public.TaskCompletion.where({
        householdId: task.householdId,
        taskId: task.id,
      }).first();
      if (history) throw new ConflictException('A task with completion history cannot be deleted.');
      const assignments = await tx.orm.public.TaskAssignment.where({ householdId: task.householdId, taskId: task.id }).all();
      for (const assignment of assignments) {
        await tx.orm.public.TaskAssignment.where({ id: assignment.id }).deleteFirst();
      }
      const checklistItems = await tx.orm.public.TaskChecklistItem.where({ householdId: task.householdId, taskId: task.id }).all();
      for (const item of checklistItems) await tx.orm.public.TaskChecklistItem.where({ id: item.id }).deleteFirst();
      return tx.orm.public.Task.where({ id }).deleteFirst();
    });
  }

  async complete(taskId: string, actorId: string, idempotencyKey: string | undefined) {
    const requestKey = this.validateIdempotencyKey(idempotencyKey);
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const task = await tx.orm.public.Task.where({ id: taskId }).forUpdate().first();
        if (!task) throw new NotFoundException('Task not found.');
        await this.requireActiveMember(task.householdId, actorId, tx.orm);

        const priorRequest = await tx.orm.public.TaskCompletion.where({
          householdId: task.householdId,
          idempotencyKey: requestKey,
        }).first();
        if (priorRequest) {
          if (priorRequest.taskId !== task.id || priorRequest.completedBy !== actorId) {
            throw new ConflictException('This idempotency key was already used for a different operation.');
          }
          return priorRequest;
        }
        if (task.status === 'COMPLETED') throw new ConflictException('Task is already completed.');
        if (task.skippedAt) throw new ConflictException('Pominiętego wystąpienia nie można ukończyć.');

        const assignments = await tx.orm.public.TaskAssignment.where({
          householdId: task.householdId,
          taskId: task.id,
        }).all();
        const activeMemberships = await tx.orm.public.HouseholdMember
          .where({ householdId: task.householdId, status: 'ACTIVE' })
          .forUpdate()
          .all();
        const activeMemberIds = new Set(activeMemberships.map((member) => member.userId));
        const activeAssignments = assignments
          .filter((assignment) => activeMemberIds.has(assignment.userId))
          .sort((left, right) => left.position - right.position);
        if (!activeAssignments.some((assignment) => assignment.userId === actorId)) {
          throw new ForbiddenException('Only an active assigned household member can complete this task.');
        }
        if (activeAssignments.length === 0) {
          throw new ConflictException('This task has no active assigned household members.');
        }

        const shares = splitTaskPoints(task.pointsAwarded, activeAssignments.map((assignment) => assignment.userId));
        const completionId = randomUUID();
        const completion = await tx.orm.public.TaskCompletion.create({
          id: completionId,
          householdId: task.householdId,
          taskId: task.id,
          completedBy: actorId,
          awardedTo: shares[0].userId,
          pointsAwarded: task.pointsAwarded,
          idempotencyKey: requestKey,
        });

        for (const share of shares) {
          await tx.orm.public.TaskCompletionAward.create({
            id: randomUUID(),
            householdId: task.householdId,
            taskCompletionId: completionId,
            userId: share.userId,
            pointsAwarded: share.pointsAwarded,
            position: share.position,
          });
          if (share.pointsAwarded === 0) continue;
          await this.pointsLedger.record(tx, {
            id: randomUUID(),
            householdId: task.householdId,
            userId: share.userId,
            taskCompletionId: completionId,
            amount: share.pointsAwarded,
            type: 'TASK_COMPLETION',
            idempotencyKey: `${requestKey}:${share.userId}`,
          });
          await this.pointsLedger.creditBalance(tx, task.householdId, share.userId, share.pointsAwarded);
        }

        await tx.orm.public.Task.where({ id: task.id }).updateFirst({ status: 'COMPLETED' });
        await this.notifications.enqueue(tx.orm, `task-completed:${completion.id}`, 'TASK_COMPLETED', task.householdId, task.createdBy, actorId);
        await this.recurrence.generateAfterCompletion(tx, task.id, new Date());
        return completion;
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('This task operation has already been processed.');
      }
      throw error;
    }
  }

  async reopen(taskId: string, actorId: string, idempotencyKey: string | undefined) {
    const requestKey = this.validateIdempotencyKey(idempotencyKey);
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const task = await tx.orm.public.Task.where({ id: taskId }).forUpdate().first();
        if (!task) throw new NotFoundException('Task not found.');
        await this.requireActiveMember(task.householdId, actorId, tx.orm);

        const priorRequest = await tx.orm.public.TaskCompletion.where({
          householdId: task.householdId,
          reopenIdempotencyKey: requestKey,
        }).first();
        if (priorRequest) {
          if (priorRequest.taskId !== task.id || priorRequest.reopenedBy !== actorId) {
            throw new ConflictException('This idempotency key was already used for a different operation.');
          }
          return priorRequest;
        }
        if (task.status !== 'COMPLETED') {
          throw new ConflictException('Only a completed task can be reopened.');
        }
        if (task.seriesId) {
          const seriesTasks = await tx.orm.public.Task.where({ seriesId: task.seriesId }).all();
          const hasSuccessor = seriesTasks.some((candidate) => candidate.id !== task.id
            && candidate.occurrenceDate !== null
            && task.occurrenceDate !== null
            && candidate.occurrenceDate > task.occurrenceDate);
          if (hasSuccessor) throw new ConflictException('Nie można ponownie otworzyć tego wystąpienia, ponieważ w serii istnieje już kolejne zadanie.');
        }

        const assignments = await tx.orm.public.TaskAssignment.where({
          householdId: task.householdId,
          taskId: task.id,
        }).all();
        if (!assignments.some((assignment) => assignment.userId === actorId)) {
          throw new ForbiddenException('Only an active assigned household member can reopen this task.');
        }
        const completion = await tx.orm.public.TaskCompletion.where({
          householdId: task.householdId,
          taskId: task.id,
          reopenedAt: null,
        }).first();
        if (!completion) throw new ConflictException('This task has no tracked completion to reverse.');

        const savedAwards = await tx.orm.public.TaskCompletionAward.where({
          householdId: task.householdId,
          taskCompletionId: completion.id,
        }).all();
        const awards = savedAwards.length > 0
          ? savedAwards.sort((left, right) => left.position - right.position)
          : [{ userId: completion.awardedTo, pointsAwarded: completion.pointsAwarded, position: 0 }];
        for (const award of awards) {
          if (award.pointsAwarded === 0) continue;
          const transaction = await tx.orm.public.PointsTransaction.where({
            taskCompletionId: completion.id,
            userId: award.userId,
            type: 'TASK_COMPLETION',
          }).first();
          if (!transaction) throw new ConflictException('A task award is missing its ledger transaction.');
          const debited = await this.pointsLedger.debitBalance(
            tx,
            task.householdId,
            award.userId,
            award.pointsAwarded,
          );
          if (!debited) {
            throw new ConflictException('One or more recipients no longer have enough points to reverse the task award.');
          }
          await this.pointsLedger.record(tx, {
            id: randomUUID(),
            householdId: task.householdId,
            userId: award.userId,
            taskCompletionId: completion.id,
            amount: -award.pointsAwarded,
            type: 'TASK_REVERSAL',
            idempotencyKey: `${requestKey}:${award.userId}`,
            reversesTransactionId: transaction.id,
          });
        }

        const reopened = await tx.orm.public.TaskCompletion.where({ id: completion.id }).updateFirst({
          reopenedAt: new Date().toISOString(),
          reopenedBy: actorId,
          reopenIdempotencyKey: requestKey,
        });
        if (!reopened) throw new ConflictException('The completion changed before it could be reopened.');
        await tx.orm.public.Task.where({ id: task.id }).updateFirst({ status: 'TODO' });
        return reopened;
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('This task operation has already been processed.');
      }
      throw error;
    }
  }

  async skip(taskId: string, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const task = await tx.orm.public.Task.where({ id: taskId }).forUpdate().first();
      if (!task) throw new NotFoundException('Task not found.');
      await this.requireActiveMember(task.householdId, actorId, tx.orm);
      if (!task.seriesId) throw new ConflictException('Pominięcie jest dostępne tylko dla wystąpienia zadania cyklicznego.');
      if (task.status === 'COMPLETED' || task.skippedAt) throw new ConflictException('To wystąpienie zostało już zakończone lub pominięte.');
      const assignments = await tx.orm.public.TaskAssignment.where({ householdId: task.householdId, taskId }).all();
      if (!assignments.some((assignment) => assignment.userId === actorId)) throw new ForbiddenException('Tylko przypisana osoba może pominąć to wystąpienie.');
      const skippedAt = new Date();
      const updated = await tx.orm.public.Task.where({ id: task.id }).updateFirst({ skippedAt: skippedAt.toISOString() });
      await this.recurrence.skipOccurrence(tx, task.id, skippedAt);
      return updated;
    });
  }

  async restoreSkipped(taskId: string, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const task = await tx.orm.public.Task.where({ id: taskId }).forUpdate().first();
      if (!task) throw new NotFoundException('Task not found.');
      await this.requireActiveMember(task.householdId, actorId, tx.orm);
      if (!task.seriesId) throw new ConflictException('Przywrócić można tylko pominięte wystąpienie zadania cyklicznego.');
      if (task.status === 'COMPLETED') throw new ConflictException('Ukończonego zadania nie można przywrócić jako pominiętego.');
      if (!task.skippedAt) throw new ConflictException('To wystąpienie nie jest pominięte.');
      const assignments = await tx.orm.public.TaskAssignment.where({ householdId: task.householdId, taskId }).all();
      if (!assignments.some((assignment) => assignment.userId === actorId)) {
        throw new ForbiddenException('Tylko przypisana osoba może przywrócić to wystąpienie.');
      }
      const series = await tx.orm.public.TaskSeries.where({ id: task.seriesId }).forUpdate().first();
      if (!series || series.householdId !== task.householdId) throw new ConflictException('Nie można przywrócić wystąpienia, ponieważ seria już nie istnieje.');
      // Keep every existing successor. AFTER_COMPLETION completion checks for
      // later occurrences before generating another one, so restoration cannot
      // duplicate a successor created when this task was skipped.
      return tx.orm.public.Task.where({ id: task.id }).updateFirst({ skippedAt: null });
    });
  }

  async stopRecurrence(taskId: string, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const task = await tx.orm.public.Task.where({ id: taskId }).forUpdate().first();
      if (!task) throw new NotFoundException('Task not found.');
      const membership = await this.requireActiveMember(task.householdId, actorId, tx.orm);
      if (task.createdBy !== actorId && membership.role === 'MEMBER') throw new ForbiddenException('Only the task creator or a household admin can edit this task.');
      if (!task.seriesId) throw new ConflictException('To zadanie nie należy do aktywnej serii.');
      return tx.orm.public.TaskSeries.where({ id: task.seriesId }).updateFirst({ active: false });
    });
  }

  async addChecklistItem(taskId: string, content: string, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const task = await this.requireChecklistTask(tx.orm, taskId, actorId);
      await this.requireTaskEditor(task, actorId, tx.orm);
      const normalized = this.validateChecklistContent(content);
      const items = await tx.orm.public.TaskChecklistItem.where({ householdId: task.householdId, taskId }).all();
      if (items.length >= 50) throw new BadRequestException('Lista może zawierać najwyżej 50 pozycji.');
      const position = items.reduce((max, item) => Math.max(max, item.position), -1) + 1;
      return tx.orm.public.TaskChecklistItem.create({
        id: randomUUID(), householdId: task.householdId, taskId, content: normalized,
        completed: false, position,
      });
    });
  }

  async updateChecklistItem(taskId: string, itemId: string, dto: { content?: string; completed?: boolean; position?: number }, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const task = await this.requireChecklistTask(tx.orm, taskId, actorId);
      const item = await tx.orm.public.TaskChecklistItem.where({ householdId: task.householdId, taskId, id: itemId }).forUpdate().first();
      if (!item) throw new NotFoundException('Pozycja checklisty nie istnieje.');
      if (dto.completed !== undefined && dto.completed === item.completed && dto.content === undefined && dto.position === undefined) return item;
      const editing = dto.content !== undefined || dto.position !== undefined;
      if (editing) await this.requireTaskEditor(task, actorId, tx.orm);
      if (dto.completed !== undefined) await this.requireTaskAssignee(task, actorId, tx.orm);
      if (dto.content !== undefined) this.validateChecklistContent(dto.content);
      if (dto.position !== undefined && (!Number.isInteger(dto.position) || dto.position < 0 || dto.position >= 50)) {
        throw new BadRequestException('Nieprawidłowa kolejność pozycji checklisty.');
      }
      return tx.orm.public.TaskChecklistItem.where({ id: itemId }).updateFirst({
        ...(dto.content !== undefined ? { content: this.validateChecklistContent(dto.content) } : {}),
        ...(dto.position !== undefined ? { position: dto.position } : {}),
        ...(dto.completed !== undefined ? {
          completed: dto.completed,
          completedBy: dto.completed ? actorId : null,
          completedAt: dto.completed ? new Date().toISOString() : null,
        } : {}),
      });
    });
  }

  async removeChecklistItem(taskId: string, itemId: string, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const task = await this.requireChecklistTask(tx.orm, taskId, actorId);
      await this.requireTaskEditor(task, actorId, tx.orm);
      const item = await tx.orm.public.TaskChecklistItem.where({ householdId: task.householdId, taskId, id: itemId }).forUpdate().first();
      if (!item) throw new NotFoundException('Pozycja checklisty nie istnieje.');
      return tx.orm.public.TaskChecklistItem.where({ id: itemId }).deleteFirst();
    });
  }

  async getBalance(householdId: string, actorId: string) {
    await this.requireActiveMember(householdId, actorId);
    const balance = await this.prisma.db.orm.public.HouseholdPoints.where({
      householdId,
      userId: actorId,
    }).first();
    return { householdId, userId: actorId, points: balance?.points ?? 0 };
  }

  private resolveAssigneeIds(assigneeIds?: string[], legacyAssigneeId?: string): string[] {
    const ids = assigneeIds ?? (legacyAssigneeId ? [legacyAssigneeId] : []);
    if (ids.length === 0) throw new BadRequestException('Assign this task to at least one active household member.');
    if (ids.length > 50) throw new BadRequestException('A task can have at most 50 assignees.');
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Duplicate task assignments are not allowed.');
    return ids;
  }

  private resolveRecurrence(
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY',
    interval = 1,
    mode: 'FIXED_SCHEDULE' | 'AFTER_COMPLETION' = 'FIXED_SCHEDULE',
    weekdays: readonly number[] = [],
  ): NewRecurrenceConfig {
    if (!Number.isInteger(interval) || interval < 1 || interval > 365) throw new BadRequestException('Interwał powtarzania musi wynosić od 1 do 365.');
    if (new Set(weekdays).size !== weekdays.length || weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
      throw new BadRequestException('Wybierz prawidłowe, niepowtarzające się dni tygodnia.');
    }
    if (weekdays.length > 0 && frequency !== 'WEEKLY') throw new BadRequestException('Dni tygodnia można wybrać tylko dla cyklu tygodniowego.');
    if (mode === 'AFTER_COMPLETION' && weekdays.length > 0) throw new BadRequestException('Dni tygodnia są dostępne tylko w stałym harmonogramie.');
    return { frequency, interval, mode, weekdays: [...weekdays] };
  }

  private validateTaskDeadline(date: string | null | undefined, time: string | null | undefined, timeZone?: string) {
    try {
      assertValidTaskDeadline(date, time, timeZone || DEFAULT_HOUSEHOLD_TIME_ZONE);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Task deadline is invalid.');
    }
  }

  private async requireActiveAssignments(
    householdId: string,
    userIds: string[],
    orm: typeof this.prisma.db.orm = this.prisma.db.orm,
  ) {
    for (const userId of userIds) await this.requireActiveMember(householdId, userId, orm);
  }

  private async replaceAssignments(
    orm: typeof this.prisma.db.orm,
    householdId: string,
    taskId: string,
    userIds: string[],
  ) {
    const existing = await orm.public.TaskAssignment.where({ householdId, taskId }).all();
    for (const assignment of existing) {
      await orm.public.TaskAssignment.where({ id: assignment.id }).deleteFirst();
    }
    const assignedAt = new Date().toISOString();
    for (const [position, userId] of userIds.entries()) {
      await orm.public.TaskAssignment.create({
        id: randomUUID(),
        householdId,
        taskId,
        userId,
        position,
        assignedAt,
      });
    }
  }

  private async replaceChecklistItems(
    orm: typeof this.prisma.db.orm,
    householdId: string,
    taskId: string,
    contents: string[],
  ) {
    if (contents.length > 50) throw new BadRequestException('Lista może zawierać najwyżej 50 pozycji.');
    const normalized = contents.map((content) => this.validateChecklistContent(content));
    const existing = (await orm.public.TaskChecklistItem.where({ householdId, taskId }).all())
      .sort((left, right) => left.position - right.position);
    const matches: Array<(typeof existing)[number] | undefined> = [];
    const unused = new Set(existing.map((item) => item.id));
    for (const [position, content] of normalized.entries()) {
      const exact = existing.find((item) => unused.has(item.id) && item.content === content);
      const match = exact ?? (existing[position] && unused.has(existing[position].id) ? existing[position] : undefined);
      matches.push(match);
      if (match) unused.delete(match.id);
    }
    // Move existing rows out of the visible position range first so reordering
    // cannot collide with the per-task unique position constraint.
    for (const [index, item] of existing.entries()) {
      await orm.public.TaskChecklistItem.where({ id: item.id }).updateFirst({ position: 50 + index });
    }
    for (const [position, content] of normalized.entries()) {
      const match = matches[position];
      if (match) {
        await orm.public.TaskChecklistItem.where({ id: match.id }).updateFirst({ content, position });
      } else {
        await orm.public.TaskChecklistItem.create({
          id: randomUUID(), householdId, taskId, content, position,
          completed: false, completedBy: null, completedAt: null,
        });
      }
    }
    for (const item of existing) if (unused.has(item.id)) await orm.public.TaskChecklistItem.where({ id: item.id }).deleteFirst();
  }

  private async replaceSeriesChecklistItems(
    orm: typeof this.prisma.db.orm,
    householdId: string,
    seriesId: string,
    contents: string[],
  ) {
    if (contents.length > 50) throw new BadRequestException('Lista może zawierać najwyżej 50 pozycji.');
    const normalized = contents.map((content) => this.validateChecklistContent(content));
    const existing = await orm.public.TaskSeriesChecklistItem.where({ householdId, seriesId }).all();
    for (const item of existing) await orm.public.TaskSeriesChecklistItem.where({ id: item.id }).deleteFirst();
    for (const [position, content] of normalized.entries()) {
      await orm.public.TaskSeriesChecklistItem.create({ id: randomUUID(), householdId, seriesId, content, position });
    }
  }

  private validateChecklistContent(content: string) {
    if (typeof content !== 'string') throw new BadRequestException('Treść pozycji musi być tekstem.');
    const normalized = content.trim();
    if (normalized.length < 1 || normalized.length > 300) {
      throw new BadRequestException('Treść pozycji checklisty musi mieć od 1 do 300 znaków.');
    }
    return normalized;
  }

  private validateDescription(description: string) {
    if (description.length > 10_000) throw new BadRequestException('Notatka może mieć maksymalnie 10 000 znaków.');
  }

  private async requireChecklistTask(orm: typeof this.prisma.db.orm, taskId: string, actorId: string) {
    const task = await orm.public.Task.where({ id: taskId }).forUpdate().first();
    if (!task) throw new NotFoundException('Task not found.');
    await this.requireActiveMember(task.householdId, actorId, orm);
    if (task.status === 'COMPLETED' || task.skippedAt) {
      throw new ConflictException('Checklistę można zmieniać tylko w aktywnym wystąpieniu.');
    }
    return task;
  }

  private async requireTaskEditor(task: { createdBy: string; householdId: string }, actorId: string, orm: typeof this.prisma.db.orm) {
    const member = await this.requireActiveMember(task.householdId, actorId, orm);
    if (task.createdBy !== actorId && member.role === 'MEMBER') {
      throw new ForbiddenException('Tylko autor zadania lub administrator może edytować checklistę.');
    }
    return member;
  }

  private async requireTaskAssignee(task: { id: string; householdId: string }, actorId: string, orm: typeof this.prisma.db.orm) {
    const assignment = await orm.public.TaskAssignment.where({ householdId: task.householdId, taskId: task.id, userId: actorId }).first();
    if (!assignment) throw new ForbiddenException('Checklistę może odhaczać tylko przypisana osoba.');
  }

  private async requireActiveMember(
    householdId: string,
    userId: string,
    orm: typeof this.prisma.db.orm = this.prisma.db.orm,
  ) {
    const membership = await orm.public.HouseholdMember.where({
      householdId,
      userId,
      status: 'ACTIVE',
    }).forUpdate().first();
    if (!membership) throw new ForbiddenException('An active household membership is required.');
    return membership;
  }

  private validateIdempotencyKey(key: string | undefined): string {
    if (!key || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
      throw new BadRequestException('Idempotency-Key must be a UUID.');
    }
    return key;
  }

  private isUniqueViolation(error: unknown) {
    if (!error || typeof error !== 'object') return false;
    const candidate = error as {
      code?: string;
      sqlState?: string;
      cause?: { code?: string };
      meta?: { code?: string; sqlState?: string };
      message?: string;
    };
    return [candidate.code, candidate.sqlState, candidate.cause?.code, candidate.meta?.code, candidate.meta?.sqlState].includes('23505') ||
      candidate.message?.includes('23505') === true;
  }
}
