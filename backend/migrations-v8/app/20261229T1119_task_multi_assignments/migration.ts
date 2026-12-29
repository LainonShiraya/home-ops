#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1a437fbe7f7c4e4d301f3696b0559008aa6de1668c20ef893a5ae679224db1ce/contract';
import startContract from '../../snapshots/1a437fbe7f7c4e4d301f3696b0559008aa6de1668c20ef893a5ae679224db1ce/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/4f067e6ad0fa9a6abeb53ac7b44e82c7c57465a4e750ecdf27d45de70a356414/contract';
import endContract from '../../snapshots/4f067e6ad0fa9a6abeb53ac7b44e82c7c57465a4e750ecdf27d45de70a356414/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

const migrationDb = postgres({ contract: contractFromJson<End>(endContract) });

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_taskCompletionId_type_key',
      }),
      this.createTable({
        schema: 'public',
        table: 'TaskAssignment',
        columns: [
          col('assignedAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('position', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('taskId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('TaskAssignment_position_nonnegative_f43e8efc', sql`"position" >= 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'TaskCompletionAward',
        columns: [
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('pointsAwarded', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('position', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('taskCompletionId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'TaskCompletionAward_points_nonnegative_654c1e67',
            sql`"pointsAwarded" >= 0`,
          ),
          checkExpression(
            'TaskCompletionAward_position_nonnegative_f43e8efc',
            sql`"position" >= 0`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PointsTransaction',
        constraint: 'PointsTransaction_taskCompletionId_userId_type_key',
        columns: ['taskCompletionId', 'userId', 'type'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskAssignment',
        constraint: 'TaskAssignment_householdId_taskId_position_key',
        columns: ['householdId', 'taskId', 'position'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskAssignment',
        constraint: 'TaskAssignment_householdId_taskId_userId_key',
        columns: ['householdId', 'taskId', 'userId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskCompletionAward',
        constraint: 'TaskCompletionAward_householdId_taskCompletionId_position_key',
        columns: ['householdId', 'taskCompletionId', 'position'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskCompletionAward',
        constraint: 'TaskCompletionAward_householdId_taskCompletionId_userId_key',
        columns: ['householdId', 'taskCompletionId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskAssignment',
        index: 'TaskAssignment_householdId_taskId_idx_60311162',
        columns: ['householdId', 'taskId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskAssignment',
        index: 'TaskAssignment_householdId_userId_idx_b576ce14',
        columns: ['householdId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletionAward',
        index: 'TaskCompletionAward_householdId_taskCompletionId_idx_59260f82',
        columns: ['householdId', 'taskCompletionId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskCompletionAward',
        index: 'TaskCompletionAward_householdId_userId_idx_b576ce14',
        columns: ['householdId', 'userId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskAssignment',
        foreignKey: {
          name: 'TaskAssignment_householdId_taskId_fkey',
          columns: ['householdId', 'taskId'],
          references: { schema: 'public', table: 'Task', columns: ['householdId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskAssignment',
        foreignKey: {
          name: 'TaskAssignment_householdId_userId_fkey',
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
        table: 'TaskCompletionAward',
        foreignKey: {
          name: 'TaskCompletionAward_householdId_taskCompletionId_fkey',
          columns: ['householdId', 'taskCompletionId'],
          references: { schema: 'public', table: 'TaskCompletion', columns: ['householdId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskCompletionAward',
        foreignKey: {
          name: 'TaskCompletionAward_householdId_userId_fkey',
          columns: ['householdId', 'userId'],
          references: {
            schema: 'public',
            table: 'HouseholdMember',
            columns: ['householdId', 'userId'],
          },
          onDelete: 'restrict',
        },
      }),
      this.dataTransform(this.endContract, 'backfill-task-assignments-and-completion-awards', {
        // The Prisma SQL builder cannot express INSERT ... SELECT (issue #30488).
        // This authorized raw-SQL transform is idempotent and only mirrors facts
        // already recorded by Task / TaskCompletion and the matching award ledger.
        check: () => migrationDb.raw.sql`SELECT 'task-assignment' AS "kind"
          WHERE EXISTS (
            SELECT 1 FROM "public"."Task" t
            WHERE NOT EXISTS (
              SELECT 1 FROM "public"."TaskAssignment" a
              WHERE a."householdId" = t."householdId"
                AND a."taskId" = t."id"
                AND a."userId" = t."assigneeId"
            )
          )
          UNION ALL
          SELECT 'completion-award' AS "kind"
          WHERE EXISTS (
            SELECT 1
            FROM "public"."TaskCompletion" c
            JOIN "public"."PointsTransaction" p
              ON p."taskCompletionId" = c."id"
             AND p."userId" = c."awardedTo"
             AND p."type" = 'TASK_COMPLETION'
             AND p."amount" = c."pointsAwarded"
            WHERE c."pointsAwarded" > 0
              AND NOT EXISTS (
                SELECT 1 FROM "public"."TaskCompletionAward" a
                WHERE a."householdId" = c."householdId"
                  AND a."taskCompletionId" = c."id"
                  AND a."userId" = c."awardedTo"
              )
          ) LIMIT 1`.returnsRow({ kind: 'pg/text@1' }).build(),
        run: [
          () => migrationDb.raw.sql`INSERT INTO "public"."TaskAssignment"
              ("id", "householdId", "taskId", "userId", "position")
            SELECT gen_random_uuid()::text, t."householdId", t."id", t."assigneeId", 0
            FROM "public"."Task" t
            WHERE NOT EXISTS (
              SELECT 1 FROM "public"."TaskAssignment" a
              WHERE a."householdId" = t."householdId"
                AND a."taskId" = t."id"
                AND a."userId" = t."assigneeId"
            )`.affectedCount().build(),
          () => migrationDb.raw.sql`INSERT INTO "public"."TaskCompletionAward"
              ("id", "householdId", "taskCompletionId", "userId", "pointsAwarded", "position")
            SELECT gen_random_uuid()::text, c."householdId", c."id", c."awardedTo", c."pointsAwarded", 0
            FROM "public"."TaskCompletion" c
            JOIN "public"."PointsTransaction" p
              ON p."taskCompletionId" = c."id"
             AND p."userId" = c."awardedTo"
             AND p."type" = 'TASK_COMPLETION'
             AND p."amount" = c."pointsAwarded"
            WHERE c."pointsAwarded" > 0
              AND NOT EXISTS (
              SELECT 1 FROM "public"."TaskCompletionAward" a
              WHERE a."householdId" = c."householdId"
                AND a."taskCompletionId" = c."id"
                AND a."userId" = c."awardedTo"
            )`.affectedCount().build(),
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
