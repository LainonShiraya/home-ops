#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1a437fbe7f7c4e4d301f3696b0559008aa6de1668c20ef893a5ae679224db1ce/contract';
import endContract from '../../snapshots/1a437fbe7f7c4e4d301f3696b0559008aa6de1668c20ef893a5ae679224db1ce/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/5aab00173af2e30483f7ce90e06260583395cac3dc78f6dcccac70638b055f40/contract';
import startContract from '../../snapshots/5aab00173af2e30483f7ce90e06260583395cac3dc78f6dcccac70638b055f40/contract.json' with { type: 'json' };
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
        table: 'HouseholdInvitation',
        columns: [
          col('acceptedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-string@1' } }),
          col('acceptedById', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('createdById', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('expiresAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('householdId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('revokedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-string@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('tokenHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'HouseholdInvitation_expiry_after_creation_ba6ba4ee',
            sql`"expiresAt" > "createdAt"`,
          ),
          checkExpression(
            'HouseholdInvitation_state_consistent_7ea1b54c',
            sql`("status" = 'PENDING' AND "acceptedAt" IS NULL AND "acceptedById" IS NULL AND "revokedAt" IS NULL) OR ("status" = 'ACCEPTED' AND "acceptedAt" IS NOT NULL AND "acceptedById" IS NOT NULL AND "revokedAt" IS NULL) OR ("status" = 'REVOKED' AND "acceptedAt" IS NULL AND "acceptedById" IS NULL AND "revokedAt" IS NOT NULL) OR ("status" = 'EXPIRED' AND "acceptedAt" IS NULL AND "acceptedById" IS NULL AND "revokedAt" IS NULL)`,
          ),
          checkExpression(
            'HouseholdInvitation_status_check_c603248a',
            sql`"status" IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'UserSettings',
        columns: [
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('notificationsMuted', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('updatedAt', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'User',
        column: col('clerkId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'HouseholdInvitation',
        constraint: 'HouseholdInvitation_tokenHash_key',
        columns: ['tokenHash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'User',
        constraint: 'User_clerkId_key',
        columns: ['clerkId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'UserSettings',
        constraint: 'UserSettings_userId_key',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'HouseholdInvitation',
        index: 'HouseholdInvitation_acceptedById_idx_718fa3c6',
        columns: ['acceptedById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'HouseholdInvitation',
        index: 'HouseholdInvitation_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'HouseholdInvitation',
        index: 'HouseholdInvitation_householdId_email_status_idx_50b812d3',
        columns: ['householdId', 'email', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'HouseholdInvitation',
        index: 'HouseholdInvitation_householdId_idx_fb33d798',
        columns: ['householdId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'HouseholdInvitation',
        index: 'HouseholdInvitation_householdId_status_expiresAt_idx_1a7ccb8f',
        columns: ['householdId', 'status', 'expiresAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'HouseholdInvitation',
        index: 'HouseholdInvitation_one_pending_email_ee7067c4',
        columns: ['householdId', 'email'],
        extras: { where: sql`"status" = 'PENDING'`, unique: true },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'HouseholdInvitation',
        foreignKey: {
          name: 'HouseholdInvitation_acceptedById_fkey',
          columns: ['acceptedById'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'HouseholdInvitation',
        foreignKey: {
          name: 'HouseholdInvitation_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'HouseholdInvitation',
        foreignKey: {
          name: 'HouseholdInvitation_householdId_fkey',
          columns: ['householdId'],
          references: { schema: 'public', table: 'Household', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'UserSettings',
        foreignKey: {
          name: 'UserSettings_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
