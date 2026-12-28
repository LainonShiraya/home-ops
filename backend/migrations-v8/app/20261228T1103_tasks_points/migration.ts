#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/229dacd6ebacfc7e2fe69856f9935fa43753278047ce51858a6c32124b62ca5e/contract';
import endContract from '../../snapshots/229dacd6ebacfc7e2fe69856f9935fa43753278047ce51858a6c32124b62ca5e/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/c162919caface7f58cbedf4802ab1e0878ef6b45f459bc1ee44b4063befdbd49/contract';
import startContract from '../../snapshots/c162919caface7f58cbedf4802ab1e0878ef6b45f459bc1ee44b4063befdbd49/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'PointsTransaction',
        columns: [
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotencyKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reversesTransactionId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('taskCompletionId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'PointsTransaction_amount_matches_type_04f0e407',
            sql`("type" = 'TASK_COMPLETION' AND "amount" > 0) OR ("type" = 'TASK_REVERSAL' AND "amount" < 0)`,
          ),
          checkExpression(
            'PointsTransaction_type_check_e62364ec',
            sql`"type" IN ('TASK_COMPLETION', 'TASK_REVERSAL')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'TaskCompletion',
        columns: [
          col('awardedTo', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('completedAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('completedBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotencyKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('pointsAwarded', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('reopenIdempotencyKey', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reopenedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-string@1' } }),
          col('reopenedBy', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('taskId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'TaskCompletion_pointsAwarded_nonnegative_654c1e67',
            sql`"pointsAwarded" >= 0`,
          ),
          checkExpression(
            'TaskCompletion_reopen_fields_consistent_981c23a5',
            sql`("reopenedAt" IS NULL AND "reopenedBy" IS NULL AND "reopenIdempotencyKey" IS NULL) OR ("reopenedAt" IS NOT NULL AND "reopenedBy" IS NOT NULL AND "reopenIdempotencyKey" IS NOT NULL)`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_householdId_id_key',
        columns: ['householdId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_householdId_idempotencyKey_key',
        columns: ['householdId', 'idempotencyKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_householdId_reversesTransactionId_key',
        columns: ['householdId', 'reversesTransactionId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_taskCompletionId_type_key',
        columns: ['taskCompletionId', 'type'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Task',
        constraint: 'Task_pointsAwarded_nonnegative_654c1e67',
        expression: sql`"pointsAwarded" >= 0`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'Task',
        constraint: 'Task_householdId_id_key',
        columns: ['householdId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskCompletion',
        constraint: 'TaskCompletion_householdId_id_key',
        columns: ['householdId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskCompletion',
        constraint: 'TaskCompletion_householdId_idempotencyKey_key',
        columns: ['householdId', 'idempotencyKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskCompletion',
        constraint: 'TaskCompletion_householdId_reopenIdempotencyKey_key',
        columns: ['householdId', 'reopenIdempotencyKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PointsTransaction',
        index: 'PointsTransaction_householdId_idx_fb33d798',
        columns: ['householdId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PointsTransaction',
        index: 'PointsTransaction_householdId_taskCompletionId_idx_59260f82',
        columns: ['householdId', 'taskCompletionId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PointsTransaction',
        index: 'PointsTransaction_householdId_userId_createdAt_idx_c58a2fd6',
        columns: ['householdId', 'userId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PointsTransaction',
        index: 'PointsTransaction_householdId_userId_idx_b576ce14',
        columns: ['householdId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PointsTransaction',
        index: 'PointsTransaction_taskCompletionId_idx_eaebae9b',
        columns: ['taskCompletionId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PointsTransaction',
        index: 'PointsTransaction_userId_idx_a489d58a',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Task',
        index: 'Task_householdId_pointsAwardedTo_idx_ceab2bae',
        columns: ['householdId', 'pointsAwardedTo'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletion',
        index: 'TaskCompletion_awardedTo_idx_94b684e9',
        columns: ['awardedTo'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletion',
        index: 'TaskCompletion_completedBy_idx_62c5b60e',
        columns: ['completedBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletion',
        index: 'TaskCompletion_householdId_awardedTo_idx_e3ca0ce4',
        columns: ['householdId', 'awardedTo'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletion',
        index: 'TaskCompletion_householdId_completedAt_idx_0ee67b11',
        columns: ['householdId', 'completedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletion',
        index: 'TaskCompletion_householdId_completedBy_idx_39bec3f7',
        columns: ['householdId', 'completedBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletion',
        index: 'TaskCompletion_householdId_reopenedBy_idx_5e13085f',
        columns: ['householdId', 'reopenedBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletion',
        index: 'TaskCompletion_householdId_taskId_idx_60311162',
        columns: ['householdId', 'taskId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletion',
        index: 'TaskCompletion_one_open_completion_bd018934',
        columns: ['taskId'],
        extras: { where: sql`"reopenedAt" IS NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletion',
        index: 'TaskCompletion_reopenedBy_idx_6f6fde54',
        columns: ['reopenedBy'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PointsTransaction',
        foreignKey: {
          name: 'PointsTransaction_householdId_fkey',
          columns: ['householdId'],
          references: { schema: 'public', table: 'Household', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PointsTransaction',
        foreignKey: {
          name: 'PointsTransaction_householdId_taskCompletionId_fkey',
          columns: ['householdId', 'taskCompletionId'],
          references: { schema: 'public', table: 'TaskCompletion', columns: ['householdId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PointsTransaction',
        foreignKey: {
          name: 'PointsTransaction_householdId_userId_fkey',
          columns: ['householdId', 'userId'],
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
        table: 'PointsTransaction',
        foreignKey: {
          name: 'PointsTransaction_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PointsTransaction',
        foreignKey: {
          name: 'PointsTransaction_householdId_reversesTransactionId_fkey',
          columns: ['householdId', 'reversesTransactionId'],
          references: {
            schema: 'public',
            table: 'PointsTransaction',
            columns: ['householdId', 'id'],
          },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Task',
        foreignKey: {
          name: 'Task_householdId_pointsAwardedTo_fkey',
          columns: ['householdId', 'pointsAwardedTo'],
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
        table: 'TaskCompletion',
        foreignKey: {
          name: 'TaskCompletion_awardedTo_fkey',
          columns: ['awardedTo'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskCompletion',
        foreignKey: {
          name: 'TaskCompletion_completedBy_fkey',
          columns: ['completedBy'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskCompletion',
        foreignKey: {
          name: 'TaskCompletion_householdId_awardedTo_fkey',
          columns: ['householdId', 'awardedTo'],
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
        table: 'TaskCompletion',
        foreignKey: {
          name: 'TaskCompletion_householdId_completedBy_fkey',
          columns: ['householdId', 'completedBy'],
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
        table: 'TaskCompletion',
        foreignKey: {
          name: 'TaskCompletion_householdId_reopenedBy_fkey',
          columns: ['householdId', 'reopenedBy'],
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
        table: 'TaskCompletion',
        foreignKey: {
          name: 'TaskCompletion_householdId_taskId_fkey',
          columns: ['householdId', 'taskId'],
          references: { schema: 'public', table: 'Task', columns: ['householdId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskCompletion',
        foreignKey: {
          name: 'TaskCompletion_reopenedBy_fkey',
          columns: ['reopenedBy'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
