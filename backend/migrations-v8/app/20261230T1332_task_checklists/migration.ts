#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5b4d6f462286495337cdc1f72f4cacd47fd31b7ff283099fb9f698fd4c2d54cf/contract';
import endContract from '../../snapshots/5b4d6f462286495337cdc1f72f4cacd47fd31b7ff283099fb9f698fd4c2d54cf/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/964498e6f7ebb2a44c936a2093d574ca523e92b9d0adca9a654eea70e02ea1aa/contract';
import startContract from '../../snapshots/964498e6f7ebb2a44c936a2093d574ca523e92b9d0adca9a654eea70e02ea1aa/contract.json' with { type: 'json' };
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
      this.createTable({
        schema: 'public',
        table: 'TaskChecklistItem',
        columns: [
          col('completed', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('completedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-string@1' } }),
          col('completedBy', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('position', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('taskId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'TaskChecklistItem_completion_consistent_d3927182',
            sql`("completed" = false AND "completedBy" IS NULL AND "completedAt" IS NULL) OR ("completed" = true AND "completedBy" IS NOT NULL AND "completedAt" IS NOT NULL)`,
          ),
          checkExpression(
            'TaskChecklistItem_content_length_31944469',
            sql`length(btrim("content")) BETWEEN 1 AND 300`,
          ),
          checkExpression('TaskChecklistItem_position_nonnegative_f43e8efc', sql`"position" >= 0`),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TaskChecklistItem',
        constraint: 'TaskChecklistItem_householdId_taskId_position_key',
        columns: ['householdId', 'taskId', 'position'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskChecklistItem',
        index: 'TaskChecklistItem_householdId_completedBy_idx_39bec3f7',
        columns: ['householdId', 'completedBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TaskChecklistItem',
        index: 'TaskChecklistItem_householdId_taskId_idx_60311162',
        columns: ['householdId', 'taskId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TaskChecklistItem',
        foreignKey: {
          name: 'TaskChecklistItem_householdId_completedBy_fkey',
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
        table: 'TaskChecklistItem',
        foreignKey: {
          name: 'TaskChecklistItem_householdId_taskId_fkey',
          columns: ['householdId', 'taskId'],
          references: { schema: 'public', table: 'Task', columns: ['householdId', 'id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
