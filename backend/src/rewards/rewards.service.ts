import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PointsLedgerService } from '../points/points-ledger.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateRewardDto } from './dto/create-reward.dto.js';
import { UpdateRewardDto } from './dto/update-reward.dto.js';
import { NotificationsService } from '../notifications/notifications.service.js';

type TerminalStatus = 'APPROVED' | 'REJECTED' | 'CANCELLED';

@Injectable()
export class RewardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pointsLedger: PointsLedgerService,
    private readonly notifications: NotificationsService,
  ) {}

  async findAll(householdId: string, actorId: string) {
    if (!householdId) throw new BadRequestException('householdId is required.');
    await this.requireActiveMember(householdId, actorId);
    return this.prisma.db.orm.public.Reward.where({ householdId, archivedAt: null }).all();
  }

  async create(dto: CreateRewardDto, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      await this.requireActiveMember(dto.householdId, actorId, tx.orm);
      return tx.orm.public.Reward.create({
        id: randomUUID(),
        householdId: dto.householdId,
        title: dto.title,
        description: dto.description ?? null,
        cost: dto.cost,
        createdBy: actorId,
        archivedAt: null,
      });
    });
  }

  async update(id: string, dto: UpdateRewardDto, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const reward = await tx.orm.public.Reward.where({ id }).forUpdate().first();
      if (!reward || reward.archivedAt !== null) throw new NotFoundException('Reward not found.');
      const member = await this.requireActiveMember(reward.householdId, actorId, tx.orm);
      if (reward.createdBy !== actorId && member.role !== 'OWNER' && member.role !== 'ADMIN') {
        throw new ForbiddenException('Możesz edytować tylko własne nagrody.');
      }
      const updated = await tx.orm.public.Reward.where({ id }).updateFirst(dto);
      if (!updated) throw new NotFoundException('Reward not found.');
      return updated;
    });
  }

  async archive(id: string, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      const reward = await tx.orm.public.Reward.where({ id }).forUpdate().first();
      if (!reward) throw new NotFoundException('Reward not found.');
      const member = await this.requireActiveMember(reward.householdId, actorId, tx.orm);
      if (reward.createdBy !== actorId && member.role !== 'OWNER' && member.role !== 'ADMIN') {
        throw new ForbiddenException('Możesz archiwizować tylko własne nagrody.');
      }
      if (reward.archivedAt !== null) return reward;
      const archived = await tx.orm.public.Reward.where({ id }).updateFirst({
        archivedAt: new Date().toISOString(),
      });
      if (!archived) throw new NotFoundException('Reward not found.');
      return archived;
    });
  }

  async redeem(rewardId: string, actorId: string, idempotencyKey: string | undefined) {
    const requestKey = this.validateIdempotencyKey(idempotencyKey);
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const reward = await tx.orm.public.Reward.where({ id: rewardId }).forUpdate().first();
        if (!reward) throw new NotFoundException('Reward not found.');
        await this.requireActiveMember(reward.householdId, actorId, tx.orm);

        const previous = await tx.orm.public.RewardRedemption.where({
          householdId: reward.householdId,
          idempotencyKey: requestKey,
        }).first();
        if (previous) {
          if (previous.rewardId !== reward.id || previous.requestedBy !== actorId) {
            throw new ConflictException('This idempotency key was already used for a different operation.');
          }
          return previous;
        }
        if (reward.archivedAt !== null) throw new NotFoundException('Reward not found.');
        if (reward.createdBy === actorId) throw new ForbiddenException('Nie możesz kupić własnej nagrody.');

        const redemptionId = randomUUID();
        if (reward.cost > 0) {
          const debited = await this.pointsLedger.debitBalance(
            tx,
            reward.householdId,
            actorId,
            reward.cost,
          );
          if (!debited) throw new ConflictException('Insufficient points for this reward.');
        }

        const redemption = await tx.orm.public.RewardRedemption.create({
          id: redemptionId,
          householdId: reward.householdId,
          rewardId: reward.id,
          requestedBy: actorId,
          costSnapshot: reward.cost,
          status: 'PENDING',
          idempotencyKey: requestKey,
        });
        if (reward.cost > 0) {
          await this.pointsLedger.record(tx, {
            id: randomUUID(),
            householdId: reward.householdId,
            userId: actorId,
            rewardRedemptionId: redemptionId,
            amount: -reward.cost,
            type: 'REWARD_REDEMPTION',
            idempotencyKey: `reward-redemption:${redemptionId}:debit`,
          });
        }
        await this.notifications.enqueue(tx.orm, `reward-redeemed:${redemptionId}`, 'REWARD_REDEEMED', reward.householdId, reward.createdBy, actorId);
        return redemption;
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('This reward redemption has already been processed.');
      }
      throw error;
    }
  }

  async findRedemptions(householdId: string, actorId: string) {
    const member = await this.requireActiveMember(householdId, actorId);
    const rows = await this.prisma.db.orm.public.RewardRedemption
      .where({ householdId })
      .include('reward', (reward) => reward.select('id', 'title', 'description', 'createdBy'))
      .all();
    if (member.role === 'OWNER' || member.role === 'ADMIN') return rows;
    return rows.filter((row) => row.requestedBy === actorId || row.reward?.createdBy === actorId);
  }

  approve(id: string, actorId: string) {
    return this.process(id, actorId, 'APPROVED');
  }

  reject(id: string, actorId: string) {
    return this.process(id, actorId, 'REJECTED');
  }

  cancel(id: string, actorId: string) {
    return this.process(id, actorId, 'CANCELLED');
  }

  private async process(id: string, actorId: string, status: TerminalStatus) {
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const redemption = await tx.orm.public.RewardRedemption.where({ id }).forUpdate().first();
        if (!redemption) throw new NotFoundException('Reward redemption not found.');
        const member = await this.requireActiveMember(redemption.householdId, actorId, tx.orm);
        const manager = member.role === 'OWNER' || member.role === 'ADMIN';
        const reward = await tx.orm.public.Reward.where({ householdId: redemption.householdId, id: redemption.rewardId }).first();
        if (!reward) throw new NotFoundException('Reward not found.');
        if (status === 'CANCELLED') {
          if (actorId !== redemption.requestedBy && !manager) {
            throw new ForbiddenException('Only the requester or a household admin can cancel this redemption.');
          }
        } else {
          if (actorId === redemption.requestedBy) throw new ForbiddenException('Nie możesz zatwierdzić ani odrzucić własnego zakupu.');
          if (!manager && reward.createdBy !== actorId) {
            throw new ForbiddenException('Tylko autor nagrody albo administrator może rozliczyć tę realizację.');
          }
        }
        if (redemption.status !== 'PENDING') {
          throw new ConflictException('This redemption has already been processed.');
        }

        if (status === 'REJECTED' || status === 'CANCELLED') {
          if (redemption.costSnapshot > 0) {
            const debit = await tx.orm.public.PointsTransaction.where({
              householdId: redemption.householdId,
              rewardRedemptionId: redemption.id,
              type: 'REWARD_REDEMPTION',
            }).first();
            if (!debit) throw new ConflictException('The redemption has no points debit to refund.');
            await this.pointsLedger.creditBalance(
              tx,
              redemption.householdId,
              redemption.requestedBy,
              redemption.costSnapshot,
            );
            await this.pointsLedger.record(tx, {
              id: randomUUID(),
              householdId: redemption.householdId,
              userId: redemption.requestedBy,
              rewardRedemptionId: redemption.id,
              amount: redemption.costSnapshot,
              type: 'REWARD_REFUND',
              idempotencyKey: `reward-redemption:${redemption.id}:refund`,
              reversesTransactionId: debit.id,
            });
          }
        }

        const processed = await tx.orm.public.RewardRedemption.where({ id }).updateFirst({
          status,
          processedBy: actorId,
          processedAt: new Date().toISOString(),
        });
        if (!processed) throw new ConflictException('The redemption changed before it could be processed.');
        if (status === 'APPROVED' || status === 'REJECTED') {
          await this.notifications.enqueue(
            tx.orm,
            `reward-${status.toLowerCase()}:${redemption.id}`,
            status === 'APPROVED' ? 'REWARD_APPROVED' : 'REWARD_REJECTED',
            redemption.householdId,
            redemption.requestedBy,
            actorId,
          );
        }
        return processed;
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('This redemption has already been settled.');
      }
      throw error;
    }
  }

  private async requireActiveMember(
    householdId: string,
    userId: string,
    orm: typeof this.prisma.db.orm = this.prisma.db.orm,
  ) {
    const member = await orm.public.HouseholdMember.where({
      householdId,
      userId,
      status: 'ACTIVE',
    }).forUpdate().first();
    if (!member) throw new ForbiddenException('An active household membership is required.');
    return member;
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
