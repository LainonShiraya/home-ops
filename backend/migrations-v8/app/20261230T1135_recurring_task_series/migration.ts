#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/8ffdbc4e732970ca0948dd368bda5a0df281661e1e78f005fd406f749292568b/contract';
import startContract from '../../snapshots/8ffdbc4e732970ca0948dd368bda5a0df281661e1e78f005fd406f749292568b/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/964498e6f7ebb2a44c936a2093d574ca523e92b9d0adca9a654eea70e02ea1aa/contract';
import endContract from '../../snapshots/964498e6f7ebb2a44c936a2093d574ca523e92b9d0adca9a654eea70e02ea1aa/contract.json' with { type: 'json' };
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
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

const migrationDb = postgres({ contract: contractFromJson<End>(endContract) });

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'TaskSeries',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('anchorDate', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('anchorDay', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('frequency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('interval', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('mode', 'text', {
            notNull: true,
            default: lit('FIXED_SCHEDULE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('nextOccurrenceDate', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('templateTaskId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('weekdays', 'int4[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/int4@1', many: true },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'TaskSeries_anchorDay_valid_5c2e3a1b',
            sql`"anchorDay" IS NULL OR ("anchorDay" >= 1 AND "anchorDay" <= 31)`,
          ),
          checkExpression(
            'TaskSeries_frequency_check_14af01f6',
            sql`"frequency" IN ('NONE', 'DAILY', 'WEEKLY', 'MONTHLY')`,
          ),
          checkExpression('TaskSeries_frequency_non_none_93853265', sql`"frequency" <> 'NONE'`),
          checkExpression(
            'TaskSeries_interval_valid_7a200ae6',
            sql`"interval" >= 1 AND "interval" <= 365`,
          ),
          checkExpression(
            'TaskSeries_mode_check_22bb6dbd',
            sql`"mode" IN ('FIXED_SCHEDULE', 'AFTER_COMPLETION')`,
          ),
          checkExpression(
            'TaskSeries_weekdays_elem_not_null_08b1e3ec',
            sql`array_position("weekdays", NULL) IS NULL`,
          ),
          checkExpression('TaskSeries_weekdays_max_7b465e46', sql`cardinality("weekdays") <= 7`),
          checkExpression(
            'TaskSeries_weekdays_mode_db254a71',
            sql`cardinality("weekdays") = 0 OR ("frequency" = 'WEEKLY' AND "mode" = 'FIXED_SCHEDULE')`,
          ),
          checkExpression(
            'TaskSeries_weekdays_range_3943ecd3',
            sql`0 <= ALL("weekdays") AND 6 >= ALL("weekdays")`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Task',
        column: col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Task',
        column: col('occurrenceDate', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Task',
        column: col('seriesId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Task',
        column: col('skippedAt', 'timestamptz', {
          codecRef: { codecId: 'pg/timestamptz-string@1' },
        }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'Task',
        constraint: 'Task_seriesId_occurrenceDate_key',
        columns: ['seriesId', 'occurrenceDate'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskSeries',
        constraint: 'TaskSeries_householdId_id_key',
        columns: ['householdId', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Task',
        index: 'Task_householdId_seriesId_idx_15ca1608',
        columns: ['householdId', 'seriesId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskSeries',
        index: 'TaskSeries_householdId_active_nextOccurrenceDate_idx_d64b75cf',
        columns: ['householdId', 'active', 'nextOccurrenceDate'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskSeries',
        index: 'TaskSeries_householdId_createdBy_idx_e5d49d58',
        columns: ['householdId', 'createdBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskSeries',
        index: 'TaskSeries_householdId_idx_fb33d798',
        columns: ['householdId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskSeries',
        index: 'TaskSeries_householdId_templateTaskId_idx_9f481e60',
        columns: ['householdId', 'templateTaskId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskSeries',
        foreignKey: {
          name: 'TaskSeries_householdId_createdBy_fkey',
          columns: ['householdId', 'createdBy'],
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
        table: 'TaskSeries',
        foreignKey: {
          name: 'TaskSeries_householdId_fkey',
          columns: ['householdId'],
          references: { schema: 'public', table: 'Household', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskSeries',
        foreignKey: {
          name: 'TaskSeries_householdId_templateTaskId_fkey',
          columns: ['householdId', 'templateTaskId'],
          references: { schema: 'public', table: 'Task', columns: ['householdId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Task',
        foreignKey: {
          name: 'Task_householdId_seriesId_fkey',
          columns: ['householdId', 'seriesId'],
          references: { schema: 'public', table: 'TaskSeries', columns: ['householdId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.dataTransform(this.endContract, 'backfill-existing-repeating-tasks', {
        // Prisma's current builder cannot express the INSERT ... SELECT needed
        // to preserve legacy repetition settings without fabricating occurrences.
        check: () => migrationDb.raw.sql`SELECT 1 AS "pending"
          FROM "public"."Task" t
          WHERE t."repetition" <> 'NONE' AND t."seriesId" IS NULL
          LIMIT 1`.returnsRow({ pending: 'pg/int4@1' }).build(),
        run: [
          () => migrationDb.raw.sql`INSERT INTO "public"."TaskSeries"
              ("id", "householdId", "templateTaskId", "mode", "frequency", "interval", "weekdays",
               "anchorDate", "anchorDay", "active", "nextOccurrenceDate", "createdBy", "createdAt", "updatedAt")
            SELECT 'series:' || t."id", t."householdId", t."id", 'FIXED_SCHEDULE', t."repetition", 1, '{}',
              COALESCE(t."dueDate", (t."createdAt" AT TIME ZONE h."timeZone")::date),
              EXTRACT(DAY FROM COALESCE(t."dueDate", (t."createdAt" AT TIME ZONE h."timeZone")::date))::int,
              true, NULL, t."createdBy", now(), now()
            FROM "public"."Task" t
            JOIN "public"."Household" h ON h."id" = t."householdId"
            WHERE t."repetition" <> 'NONE' AND t."seriesId" IS NULL
            ON CONFLICT ("id") DO NOTHING`.affectedCount().build(),
          () => migrationDb.raw.sql`UPDATE "public"."Task" t
            SET "seriesId" = s."id", "occurrenceDate" = s."anchorDate"
            FROM "public"."TaskSeries" s
            WHERE s."templateTaskId" = t."id"
              AND s."householdId" = t."householdId"
              AND t."repetition" <> 'NONE'
              AND t."seriesId" IS NULL`.affectedCount().build(),
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
