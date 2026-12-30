#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5b4d6f462286495337cdc1f72f4cacd47fd31b7ff283099fb9f698fd4c2d54cf/contract';
import startContract from '../../snapshots/5b4d6f462286495337cdc1f72f4cacd47fd31b7ff283099fb9f698fd4c2d54cf/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ed818fe38e6f6e42062ef388fadccbbf7735c53f061ae94dc7f69f26ba2c08e5/contract';
import endContract from '../../snapshots/ed818fe38e6f6e42062ef388fadccbbf7735c53f061ae94dc7f69f26ba2c08e5/contract.json' with { type: 'json' };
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
        table: 'TaskSeriesChecklistItem',
        columns: [
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('position', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('seriesId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'TaskSeriesChecklistItem_content_length_31944469',
            sql`length(btrim("content")) BETWEEN 1 AND 300`,
          ),
          checkExpression(
            'TaskSeriesChecklistItem_position_nonnegative_f43e8efc',
            sql`"position" >= 0`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'TaskSeries',
        column: col('templateDescription', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'TaskSeries',
        column: col('templateSnapshot', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskSeriesChecklistItem',
        constraint: 'TaskSeriesChecklistItem_householdId_seriesId_position_key',
        columns: ['householdId', 'seriesId', 'position'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskSeriesChecklistItem',
        index: 'TaskSeriesChecklistItem_householdId_seriesId_idx_15ca1608',
        columns: ['householdId', 'seriesId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskSeriesChecklistItem',
        foreignKey: {
          name: 'TaskSeriesChecklistItem_householdId_seriesId_fkey',
          columns: ['householdId', 'seriesId'],
          references: { schema: 'public', table: 'TaskSeries', columns: ['householdId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.dataTransform(this.endContract, 'snapshot-existing-task-series-template', {
        check: () => migrationDb.raw.sql`SELECT 1 AS "pending"
          FROM "public"."TaskSeries" s
          WHERE s."templateSnapshot" = false
          LIMIT 1`.returnsRow({ pending: 'pg/int4@1' }).build(),
        run: [
          () => migrationDb.raw.sql`UPDATE "public"."TaskSeries" s
            SET "templateDescription" = t."description", "templateSnapshot" = true
            FROM "public"."Task" t
            WHERE t."householdId" = s."householdId"
              AND t."id" = s."templateTaskId"
              AND s."templateSnapshot" = false`.affectedCount().build(),
          () => migrationDb.raw.sql`INSERT INTO "public"."TaskSeriesChecklistItem"
              ("id", "householdId", "seriesId", "content", "position", "createdAt")
            SELECT 'series-checklist:' || i."id", i."householdId", s."id", i."content", i."position", i."createdAt"
            FROM "public"."TaskSeries" s
            JOIN "public"."TaskChecklistItem" i
              ON i."householdId" = s."householdId" AND i."taskId" = s."templateTaskId"
            WHERE s."templateSnapshot" = true
              AND NOT EXISTS (
                SELECT 1 FROM "public"."TaskSeriesChecklistItem" saved
                WHERE saved."householdId" = s."householdId"
                  AND saved."seriesId" = s."id" AND saved."position" = i."position"
              )
            ON CONFLICT ("id") DO NOTHING`.affectedCount().build(),
        ],
      }),
      this.dataTransform(this.endContract, 'snapshot-existing-task-series-template', {
        check: () => migrationDb.raw.sql`SELECT 1 AS "pending"
          FROM "public"."TaskSeries" s
          WHERE s."templateSnapshot" = false
          LIMIT 1`.returnsRow({ pending: 'pg/int4@1' }).build(),
        run: [
          () => migrationDb.raw.sql`UPDATE "public"."TaskSeries" s
            SET "templateDescription" = t."description", "templateSnapshot" = true
            FROM "public"."Task" t
            WHERE t."householdId" = s."householdId"
              AND t."id" = s."templateTaskId"
              AND s."templateSnapshot" = false`.affectedCount().build(),
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
