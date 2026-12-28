#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5aab00173af2e30483f7ce90e06260583395cac3dc78f6dcccac70638b055f40/contract';
import endContract from '../../snapshots/5aab00173af2e30483f7ce90e06260583395cac3dc78f6dcccac70638b055f40/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/c389e6008430feb4aea75d7f6fc921dc9afc6fc3529d1751a88dcc75f5c60740/contract';
import startContract from '../../snapshots/c389e6008430feb4aea75d7f6fc921dc9afc6fc3529d1751a88dcc75f5c60740/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_amount_matches_type_04f0e407',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_type_check_e62364ec',
      }),
      this.createTable({
        schema: 'public',
        table: 'RewardRedemption',
        columns: [
          col('costSnapshot', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotencyKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('processedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-string@1' } }),
          col('processedBy', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('requestedAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('requestedBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('rewardId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('RewardRedemption_cost_nonnegative_f3644a02', sql`"costSnapshot" >= 0`),
          checkExpression(
            'RewardRedemption_processed_fields_consistent_e943fa6e',
            sql`("status" = 'PENDING' AND "processedBy" IS NULL AND "processedAt" IS NULL) OR ("status" <> 'PENDING' AND "processedBy" IS NOT NULL AND "processedAt" IS NOT NULL)`,
          ),
          checkExpression(
            'RewardRedemption_status_check_57fe5f48',
            sql`"status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'PointsTransaction',
        column: col('rewardRedemptionId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Reward',
        column: col('archivedAt', 'timestamptz', {
          codecRef: { codecId: 'pg/timestamptz-string@1' },
        }),
      }),
      this.dropNotNull({
        schema: 'public',
        table: 'PointsTransaction',
        column: 'taskCompletionId',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_amount_matches_type_574de472',
        expression: sql`("type" IN ('TASK_COMPLETION', 'REWARD_REFUND') AND "amount" > 0) OR ("type" IN ('TASK_REVERSAL', 'REWARD_REDEMPTION') AND "amount" < 0)`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_source_matches_type_9b06f0fe',
        expression: sql`("type" IN ('TASK_COMPLETION', 'TASK_REVERSAL') AND "taskCompletionId" IS NOT NULL AND "rewardRedemptionId" IS NULL) OR ("type" IN ('REWARD_REDEMPTION', 'REWARD_REFUND') AND "taskCompletionId" IS NULL AND "rewardRedemptionId" IS NOT NULL)`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_type_check_aa23d3da',
        expression: sql`"type" IN ('TASK_COMPLETION', 'TASK_REVERSAL', 'REWARD_REDEMPTION', 'REWARD_REFUND')`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_rewardRedemptionId_type_key',
        columns: ['rewardRedemptionId', 'type'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Reward',
        constraint: 'Reward_cost_nonnegative_f4fe5b8d',
        expression: sql`"cost" >= 0`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'Reward',
        constraint: 'Reward_householdId_id_key',
        columns: ['householdId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RewardRedemption',
        constraint: 'RewardRedemption_householdId_id_key',
        columns: ['householdId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RewardRedemption',
        constraint: 'RewardRedemption_householdId_idempotencyKey_key',
        columns: ['householdId', 'idempotencyKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PointsTransaction',
        index: 'PointsTransaction_householdId_rewardRedemptionId_idx_aee4a225',
        columns: ['householdId', 'rewardRedemptionId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Reward',
        index: 'Reward_createdBy_idx_ba0f792f',
        columns: ['createdBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RewardRedemption',
        index: 'RewardRedemption_householdId_idx_fb33d798',
        columns: ['householdId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RewardRedemption',
        index: 'RewardRedemption_householdId_processedBy_idx_4761882a',
        columns: ['householdId', 'processedBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RewardRedemption',
        index: 'RewardRedemption_householdId_requestedAt_idx_5af6ae2e',
        columns: ['householdId', 'requestedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RewardRedemption',
        index: 'RewardRedemption_householdId_requestedBy_idx_7976d833',
        columns: ['householdId', 'requestedBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RewardRedemption',
        index: 'RewardRedemption_householdId_requestedBy_status_idx_960f3b41',
        columns: ['householdId', 'requestedBy', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RewardRedemption',
        index: 'RewardRedemption_householdId_rewardId_idx_0e05831a',
        columns: ['householdId', 'rewardId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RewardRedemption',
        index: 'RewardRedemption_processedBy_idx_ba432d1d',
        columns: ['processedBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RewardRedemption',
        index: 'RewardRedemption_requestedBy_idx_e2539833',
        columns: ['requestedBy'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Reward',
        foreignKey: {
          name: 'Reward_createdBy_fkey',
          columns: ['createdBy'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RewardRedemption',
        foreignKey: {
          name: 'RewardRedemption_householdId_fkey',
          columns: ['householdId'],
          references: { schema: 'public', table: 'Household', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RewardRedemption',
        foreignKey: {
          name: 'RewardRedemption_householdId_processedBy_fkey',
          columns: ['householdId', 'processedBy'],
          references: {
            schema: 'public',
            table: 'HouseholdMember',
            columns: ['householdId', 'userId'],
          },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RewardRedemption',
        foreignKey: {
          name: 'RewardRedemption_householdId_requestedBy_fkey',
          columns: ['householdId', 'requestedBy'],
          references: {
            schema: 'public',
            table: 'HouseholdMember',
            columns: ['householdId', 'userId'],
          },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RewardRedemption',
        foreignKey: {
          name: 'RewardRedemption_householdId_rewardId_fkey',
          columns: ['householdId', 'rewardId'],
          references: { schema: 'public', table: 'Reward', columns: ['householdId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RewardRedemption',
        foreignKey: {
          name: 'RewardRedemption_processedBy_fkey',
          columns: ['processedBy'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RewardRedemption',
        foreignKey: {
          name: 'RewardRedemption_requestedBy_fkey',
          columns: ['requestedBy'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PointsTransaction',
        foreignKey: {
          name: 'PointsTransaction_householdId_rewardRedemptionId_fkey',
          columns: ['householdId', 'rewardRedemptionId'],
          references: {
            schema: 'public',
            table: 'RewardRedemption',
            columns: ['householdId', 'id'],
          },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
