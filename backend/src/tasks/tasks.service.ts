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

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pointsLedger: PointsLedgerService,
  ) {}

  async findAll(householdId: string, actorId: string) {
    if (!householdId) throw new BadRequestException('householdId is required.');
    await this.requireActiveMember(householdId, actorId);
    const orm = this.prisma.db.orm.public;
    const [tasks, assignments, completions, awards, members] = await Promise.all([
      orm.Task.where({ householdId }).all(),
      orm.TaskAssignment.where({ householdId }).all(),
      orm.TaskCompletion.where({ householdId, reopenedAt: null }).all(),
      orm.TaskCompletionAward.where({ householdId }).all(),
      orm.HouseholdMember.where({ householdId })
        .include('user', (user) => user.select('id', 'name', 'username', 'email'))
        .all(),
    ]);
    const memberById = new Map(members.map((member) => [member.userId, member]));
    const memberName = (userId: string) => {
      const user = memberById.get(userId)?.user;
      return user?.name ?? user?.username ?? user?.email ?? 'Čłonek domu';
    };
    const completionByTask = new Map(completions.map((completion) => [completion.taskId, completion]));
    return tasks.map((task) => {
      const taskAssignments = assignments
        .filter((assignment) => assignment.taskId === task.id)
        .sort((left, right) => left.position - right.position);
      const completion = completionByTask.get(task.id);
      return {
        ...task,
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
      };
    });
  }

  async create(dto: CreateTaskDto, actorId: string) {
    const assigneeIds = this.resolveAssigneeIds(dto.assigneeIds, dto.assigneeId);
    return this.prisma.db.transaction(async (tx) => {
      await this.requireActiveMember(dto.householdId, actorId, tx.orm);
      const household = await tx.orm.public.Household.where({ id: dto.householdId }).first();
      if (!household) throw new NotFoundException('Household not found.');
      this.validateTaskDeadline(dto.dueDate, dto.dueTime, household.timeZone);
      await this.requireActiveAssignments(dto.householdId, assigneeIds, tx.orm);
      const pointsAwardedTo = dto.pointsAwardedTo ?? null;
      if (pointsAwardedTo) await this.requireActiveMember(dto.householdId, pointsAwardedTo, tx.orm);

      const task = await tx.orm.public.Task.create({
        id: randomUUID(),
        householdId: dto.householdId,
        title: dto.title,
        category: dto.category,
        priority: dto.priority,
        repetition: dto.repetition,
        createdAt: new Date().toISOString(),
        dueDate: dto.dueDate ?? null,
        dueTime: dto.dueTime ?? null,
        assigneeId: assigneeIds[0],
        createdBy: actorId,
        pointsAwarded: dto.pointsAwarded ?? 0,
        pointsAwardedTo,
      });
      await this.replaceAssignments(tx.orm, dto.householdId, task.id, assigneeIds);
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

      const {
        assigneeId: legacyAssigneeId,
        assigneeIds: requestedAssigneeIds,
        dueDate: requestedDueDate,
        dueTime: requestedDueTime,
        ...taskFields
      } = dto;
      const assignmentsChanged = requestedAssigneeIds !== undefined || legacyAssigneeId !== undefined;
      const assigneeIds = assignmentsChanged
        ? this.resolveAssigneeIds(requestedAssigneeIds, legacyAssigneeId)
        : undefined;
      if (assigneeIds) await this.requireActiveAssignments(task.householdId, assigneeIds, tx.orm);
      if (dto.pointsAwardedTo) await this.requireActiveMember(task.householdId, dto.pointsAwardedTo, tx.orm);

      const household = await tx.orm.public.Household.where({ id: task.householdId }).first();
      if (!household) throw new NotFoundException('Household not found.');
      const dueDate = requestedDueDate === undefined ? task.dueDate : requestedDueDate;
      const dueTime = requestedDueDate === null ? null : requestedDueTime === undefined ? task.dueTime : requestedDueTime;
      this.validateTaskDeadline(dueDate, dueTime, household.timeZone);

      const updated = await tx.orm.public.Task.where({ id }).updateFirst({
        ...taskFields,
        ...(requestedDueDate !== undefined ? { dueDate: requestedDueDate } : {}),
        ...(requestedDueDate === null ? { dueTime: null } : requestedDueTime !== undefined ? { dueTime: requestedDueTime } : {}),
        ...(assigneeIds ? { assigneeId: assigneeIds[0] } : {}),
      });
      if (assigneeIds) await this.replaceAssignments(tx.orm, task.householdId, task.id, assigneeIds);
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
      const history = await tx.orm.public.TaskCompletion.where({
        householdId: task.householdId,
        taskId: task.id,
      }).first();
      if (history) throw new ConflictException('A task with completion history cannot be deleted.');
      const assignments = await tx.orm.public.TaskAssignment.where({ householdId: task.householdId, taskId: task.id }).all();
      for (const assignment of assignments) {
        await tx.orm.public.TaskAssignment.where({ id: assignment.id }).deleteFirst();
      }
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
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Duplicate task assignments are not allowed.');
    return ids;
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
