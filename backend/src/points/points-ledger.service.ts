import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../prisma/contract.d.js';

export type PointsTransactionType =
  | 'TASK_COMPLETION'
  | 'TASK_REVERSAL'
  | 'REWARD_REDEMPTION'
  | 'REWARD_REFUND';

export type NewPointsTransaction = {
  id: string;
  householdId: string;
  userId: string;
  taskCompletionId?: string | null;
  rewardRedemptionId?: string | null;
  amount: number;
  type: PointsTransactionType;
  idempotencyKey: string;
  reversesTransactionId?: string | null;
};

type PrismaTransaction = PostgresTransactionContext<Contract>;

@Injectable()
export class PointsLedgerService {
  record(tx: PrismaTransaction, transaction: NewPointsTransaction) {
    return tx.orm.public.PointsTransaction.create(transaction);
  }

  async creditBalance(
    tx: PrismaTransaction,
    householdId: string,
    userId: string,
    amount: number,
  ): Promise<void> {
    this.validateAmount(amount);
    if (amount === 0) return;
    await tx.execute(
      tx.raw.sql`INSERT INTO "HouseholdPoints" ("id", "householdId", "userId", "points")
        VALUES (${randomUUID()}, ${householdId}, ${userId}, ${amount})
        ON CONFLICT ("householdId", "userId")
        DO UPDATE SET "points" = "HouseholdPoints"."points" + EXCLUDED."points"`
        .affectedCount()
        .build(),
    );
  }

  async debitBalance(
    tx: PrismaTransaction,
    householdId: string,
    userId: string,
    amount: number,
  ): Promise<boolean> {
    this.validateAmount(amount);
    if (amount === 0) return true;
    const result = await tx.execute(
      tx.raw.sql`UPDATE "HouseholdPoints"
        SET "points" = "points" - ${amount}
        WHERE "householdId" = ${householdId}
          AND "userId" = ${userId}
          AND "points" >= ${amount}`
        .affectedCount()
        .build(),
    );
    return result.affectedRows === 1;
  }

  private validateAmount(amount: number) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new RangeError('Points balance changes require a nonnegative safe integer amount.');
    }
  }
}
