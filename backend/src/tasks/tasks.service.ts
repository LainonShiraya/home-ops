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

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pointsLedger: PointsLedgerService,
  ) {}

  async findAll(householdId: string, actorId: string) {
    if (!householdId) throw new BadRequestException('householdId is required.');
    await this.requireActiveMember(householdId, actorId);
    return this.prisma.db.orm.public.Task.where({ householdId }).all();
  }

  async create(dto: CreateTaskDto, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      await this.requireActiveMember(dto.householdId, actorId, tx.orm);
      await this.requireActiveMember(dto.householdId, dto.assigneeId, tx.orm);
      const pointsAwardedTo = dto.pointsAwardedTo ?? null;
      if (pointsAwardedTo) await this.requireActiveMember(dto.householdId, pointsAwardedTo, tx.orm);

      return tx.orm.public.Task.create({
        id: randomUUID(),
        householdId: dto.householdId,
        title: dto.title,
        category: dto.category,
        priority: dto.priority,
        repetition: dto.repetition,
        dueDate: dto.dueDate,
        assigneeId: dto.assigneeId,
        createdBy: actorId,
        pointsAwarded: dto.pointsAwarded ?? 0,
        pointsAwardedTo,
      });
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
      if (dto.assigneeId) await this.requireActiveMember(task.householdId, dto.assigneeId, tx.orm);
      if (dto.pointsAwardedTo) await this.requireActiveMember(task.householdId, dto.pointsAwardedTo, tx.orm);
      return tx.orm.public.Task.where({ id }).updateFirst(dto);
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
        if (task.assigneeId !== actorId) {
          throw new ForbiddenException('Only the assigned household member can complete this task.');
        }
        if (task.status === 'COMPLETED') {
          throw new ConflictException('Task is already completed.');
        }

        const awardedTo = task.pointsAwardedTo ?? task.assigneeId;
        const completionId = randomUUID();
        const completion = await tx.orm.public.TaskCompletion.create({
          id: completionId,
          householdId: task.householdId,
          taskId: task.id,
          completedBy: actorId,
          awardedTo,
          pointsAwarded: task.pointsAwarded,
          idempotencyKey: requestKey,
        });

        if (task.pointsAwarded > 0) {
          await this.pointsLedger.record(tx, {
            id: randomUUID(),
            householdId: task.householdId,
            userId: awardedTo,
            taskCompletionId: completionId,
            amount: task.pointsAwarded,
            type: 'TASK_COMPLETION',
            idempotencyKey: requestKey,
          });
          await this.pointsLedger.creditBalance(tx, task.householdId, awardedTo, task.pointsAwarded);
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
        if (task.assigneeId !== actorId) {
          throw new ForbiddenException('Only the assigned household member can reopen this task.');
        }
        if (task.status !== 'COMPLETED') {
          throw new ConflictException('Only a completed task can be reopened.');
        }

        const completion = await tx.orm.public.TaskCompletion.where({
          householdId: task.householdId,
          taskId: task.id,
          reopenedAt: null,
        }).first();
        if (!completion) {
          throw new ConflictException('This task has no tracked completion to reverse.');
        }
        if (completion.completedBy !== actorId) {
          throw new ForbiddenException('Only the member who completed this task can reopen it.');
        }

        if (completion.pointsAwarded > 0) {
          const award = await tx.orm.public.PointsTransaction.where({
            taskCompletionId: completion.id,
            type: 'TASK_COMPLETION',
          }).first();
          if (!award) throw new ConflictException('The completion has no points award to reverse.');

          const debited = await this.pointsLedger.debitBalance(
            tx,
            task.householdId,
            completion.awardedTo,
            completion.pointsAwarded,
          );
          if (!debited) {
            throw new ConflictException('The points have already been spent; the task cannot be reopened.');
          }

          await this.pointsLedger.record(tx, {
            id: randomUUID(),
            householdId: task.householdId,
            userId: completion.awardedTo,
            taskCompletionId: completion.id,
            amount: -completion.pointsAwarded,
            type: 'TASK_REVERSAL',
            idempotencyKey: requestKey,
            reversesTransactionId: award.id,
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
