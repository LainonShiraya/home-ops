#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/4e76bfc4a2ca07be666431be18c76b697bbe8c12ac019bfe45bb3e0cdef7932e/contract';
import startContract from '../../snapshots/4e76bfc4a2ca07be666431be18c76b697bbe8c12ac019bfe45bb3e0cdef7932e/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a195105bc8c41565414f468460ce70b2f0c0d35dfc76ff81fc95749d4b06cd0c/contract';
import endContract from '../../snapshots/a195105bc8c41565414f468460ce70b2f0c0d35dfc76ff81fc95749d4b06cd0c/contract.json' with { type: 'json' };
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
        table: 'Notification',
        columns: [
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('deletedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-string@1' } }),
          col('eventKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('message', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('navigationPath', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('readAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-string@1' } }),
          col('recipientUserId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'Notification_category_valid_5b953e69',
            sql`"category" IN ('TASK_ASSIGNED', 'TASK_COMPLETED', 'REWARD_REDEEMED', 'REWARD_APPROVED', 'REWARD_REJECTED')`,
          ),
          checkExpression(
            'Notification_navigation_safe_a37d1bf4',
            sql`("category" IN ('TASK_ASSIGNED', 'TASK_COMPLETED') AND "navigationPath" = '/tasks') OR ("category" IN ('REWARD_REDEEMED', 'REWARD_APPROVED', 'REWARD_REJECTED') AND "navigationPath" = '/household')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Notification',
        constraint: 'Notification_eventKey_key',
        columns: ['eventKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Notification',
        index: 'Notification_created_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Notification',
        index: 'Notification_householdId_idx_fb33d798',
        columns: ['householdId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Notification',
        index: 'Notification_recipientUserId_idx_fd367dfa',
        columns: ['recipientUserId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Notification',
        index: 'Notification_user_house_created_077bd406',
        columns: ['recipientUserId', 'householdId', 'createdAt', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Notification',
        index: 'Notification_user_house_read_2c2ee95e',
        columns: ['recipientUserId', 'householdId', 'readAt', 'createdAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Notification',
        foreignKey: {
          name: 'Notification_householdId_fkey',
          columns: ['householdId'],
          references: { schema: 'public', table: 'Household', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Notification',
        foreignKey: {
          name: 'Notification_recipientUserId_fkey',
          columns: ['recipientUserId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
