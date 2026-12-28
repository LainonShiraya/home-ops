#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/234168c43301156ca3e99767672ab4bff1b9bf7f587c47efeaa29e90b3bd1f13/contract';
import startContract from '../../snapshots/234168c43301156ca3e99767672ab4bff1b9bf7f587c47efeaa29e90b3bd1f13/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c162919caface7f58cbedf4802ab1e0878ef6b45f459bc1ee44b4063befdbd49/contract';
import endContract from '../../snapshots/c162919caface7f58cbedf4802ab1e0878ef6b45f459bc1ee44b4063befdbd49/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'HouseholdMember',
        constraint: 'HouseholdMember_role_check_bbc4be0d',
      }),
      this.addColumn({
        schema: 'public',
        table: 'HouseholdMember',
        column: col('endedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-string@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'HouseholdMember',
        column: col('joinedAt', 'timestamptz', {
          codecRef: { codecId: 'pg/timestamptz-string@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'HouseholdMember',
        column: col('status', 'text', {
          notNull: true,
          default: lit('ACTIVE'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'HouseholdMember',
        column: col('updatedAt', 'timestamptz', {
          notNull: true,
          default: fn(sql`now()`),
          codecRef: { codecId: 'pg/timestamptz-string@1' },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'HouseholdMember',
        constraint: 'HouseholdMember_owner_must_be_active_ca4060e3',
        expression: sql`"role" <> 'OWNER' OR "status" = 'ACTIVE'`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'HouseholdMember',
        constraint: 'HouseholdMember_role_check_50a44636',
        expression: sql`"role" IN ('OWNER', 'ADMIN', 'MEMBER')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'HouseholdMember',
        constraint: 'HouseholdMember_status_check_cb48dcff',
        expression: sql`"status" IN ('ACTIVE', 'SUSPENDED', 'LEFT', 'REMOVED')`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'HouseholdMember',
        index: 'HouseholdMember_one_active_owner_198734a7',
        columns: ['householdId'],
        extras: { where: sql`"role" = 'OWNER' AND "status" = 'ACTIVE'`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'Reward',
        index: 'Reward_householdId_createdBy_idx_e5d49d58',
        columns: ['householdId', 'createdBy'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Task',
        index: 'Task_householdId_assigneeId_idx_f4b676a5',
        columns: ['householdId', 'assigneeId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Task',
        index: 'Task_householdId_createdBy_idx_e5d49d58',
        columns: ['householdId', 'createdBy'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'HouseholdPoints',
        foreignKey: {
          name: 'HouseholdPoints_householdId_userId_fkey',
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
        table: 'Reward',
        foreignKey: {
          name: 'Reward_householdId_createdBy_fkey',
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
        table: 'Task',
        foreignKey: {
          name: 'Task_householdId_assigneeId_fkey',
          columns: ['householdId', 'assigneeId'],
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
        table: 'Task',
        foreignKey: {
          name: 'Task_householdId_createdBy_fkey',
          columns: ['householdId', 'createdBy'],
          references: {
            schema: 'public',
            table: 'HouseholdMember',
            columns: ['householdId', 'userId'],
          },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
