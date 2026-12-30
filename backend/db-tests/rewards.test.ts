import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Client } from 'pg';
import { PointsLedgerService } from '../src/points/points-ledger.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { RewardsService } from '../src/rewards/rewards.service.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';

const databaseUrl = process.env.PHASE1B1_TEST_DATABASE_URL!;
const client = new Client({ connectionString: databaseUrl });
const prisma = new PrismaService();
const notifications = new NotificationsService(prisma);
(notifications as unknown as { configured: boolean }).configured = true;
const rewards = new RewardsService(prisma, new PointsLedgerService(), notifications);

type Fixture = {
  householdId: string;
  ownerId: string;
  requesterId: string;
  otherMemberId: string;
  rewardId: string;
};

async function createFixture(balance = 30, cost = 12): Promise<Fixture> {
  const fixture = {
    householdId: randomUUID(),
    ownerId: randomUUID(),
    requesterId: randomUUID(),
    otherMemberId: randomUUID(),
    rewardId: randomUUID(),
  };
  const users = [fixture.ownerId, fixture.requesterId, fixture.otherMemberId];
  await client.query(
    'INSERT INTO "User" ("id", "email", "updatedAt") VALUES ($1, $2, now()), ($3, $4, now()), ($5, $6, now())',
    users.flatMap((id) => [id, `${id}@example.test`]),
  );
  await client.query('INSERT INTO "Household" ("id", "name", "updatedAt") VALUES ($1, $2, now())', [
    fixture.householdId,
    `Reward household ${fixture.householdId}`,
  ]);
  await client.query(
    `INSERT INTO "HouseholdMember" ("id", "householdId", "userId", "role", "status")
     VALUES ($1, $2, $3, 'OWNER', 'ACTIVE'), ($4, $2, $5, 'MEMBER', 'ACTIVE'),
            ($6, $2, $7, 'MEMBER', 'ACTIVE')`,
    [randomUUID(), fixture.householdId, fixture.ownerId, randomUUID(), fixture.requesterId, randomUUID(), fixture.otherMemberId],
  );
  await client.query(
    `INSERT INTO "Reward" ("id", "householdId", "title", "cost", "createdBy")
     VALUES ($1, $2, 'Movie night', $3, $4)`,
    [fixture.rewardId, fixture.householdId, cost, fixture.ownerId],
  );
  if (balance > 0) {
    await client.query(
      'INSERT INTO "HouseholdPoints" ("id", "householdId", "userId", "points") VALUES ($1, $2, $3, $4)',
      [randomUUID(), fixture.householdId, fixture.requesterId, balance],
    );
  }
  return fixture;
}

async function currentBalance(fixture: Fixture) {
  const result = await client.query(
    'SELECT "points" FROM "HouseholdPoints" WHERE "householdId" = $1 AND "userId" = $2',
    [fixture.householdId, fixture.requesterId],
  );
  return result.rows[0]?.points ?? 0;
}

async function removeFixture(fixture: Fixture) {
  await client.query('DELETE FROM "PointsTransaction" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "RewardRedemption" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "Reward" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "HouseholdPoints" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "HouseholdMember" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "Household" WHERE "id" = $1', [fixture.householdId]);
  await client.query(
    'DELETE FROM "User" WHERE "id" = ANY($1::text[])',
    [[fixture.ownerId, fixture.requesterId, fixture.otherMemberId]],
  );
}

describe('reward redemptions and shared points ledger on PostgreSQL', () => {
  beforeAll(async () => {
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
    await prisma.db.close();
  });

  it('debits atomically, snapshots the historical cost, and refunds that snapshot on rejection', async () => {
    const fixture = await createFixture(30, 12);
    try {
      await client.query(
        `INSERT INTO "PushNotificationPreference" ("id", "userId", "enabled", "rewardRedeemed", "rewardRejected", "updatedAt")
         VALUES ($1, $2, true, true, true, now()), ($3, $4, true, false, true, now())`,
        [randomUUID(), fixture.ownerId, randomUUID(), fixture.requesterId],
      );
      const key = randomUUID();
      const redemption = await rewards.redeem(fixture.rewardId, fixture.requesterId, key);
      const retry = await rewards.redeem(fixture.rewardId, fixture.requesterId, key);
      expect(retry.id).toBe(redemption.id);
      expect(await currentBalance(fixture)).toBe(18);

      await rewards.update(fixture.rewardId, { cost: 20 }, fixture.ownerId);
      const rejected = await rewards.reject(redemption.id, fixture.ownerId);
      expect(rejected.status).toBe('REJECTED');
      const queued = await client.query('SELECT "category", "recipientUserId" FROM "PushNotificationOutbox" WHERE "householdId" = $1 ORDER BY "category"', [fixture.householdId]);
      expect(queued.rows).toEqual([
        { category: 'REWARD_REDEEMED', recipientUserId: fixture.ownerId },
        { category: 'REWARD_REJECTED', recipientUserId: fixture.requesterId },
      ]);
      expect(rejected.costSnapshot).toBe(12);
      expect(await currentBalance(fixture)).toBe(30);

      const ledger = await client.query(
        `SELECT "id", "type", "amount", "reversesTransactionId"
         FROM "PointsTransaction" WHERE "rewardRedemptionId" = $1 ORDER BY "type"`,
        [redemption.id],
      );
      expect(ledger.rows.map((row) => [row.type, row.amount])).toEqual([
        ['REWARD_REDEMPTION', -12],
        ['REWARD_REFUND', 12],
      ]);
      const debitId = ledger.rows.find((row) => row.type === 'REWARD_REDEMPTION')?.id;
      expect(ledger.rows.find((row) => row.type === 'REWARD_REFUND')?.reversesTransactionId).toBe(debitId);
      expect(debitId).toBeDefined();
    } finally {
      await removeFixture(fixture);
    }
  });

  it('queues an approval for the requester only after the redemption is approved', async () => {
    const fixture = await createFixture(20, 5);
    try {
      await client.query(
        `INSERT INTO "PushNotificationPreference" ("id", "userId", "enabled", "rewardApproved", "updatedAt")
         VALUES ($1, $2, true, true, now())`,
        [randomUUID(), fixture.requesterId],
      );
      const redemption = await rewards.redeem(fixture.rewardId, fixture.requesterId, randomUUID());
      await rewards.approve(redemption.id, fixture.ownerId);
      const queued = await client.query('SELECT "category", "recipientUserId" FROM "PushNotificationOutbox" WHERE "householdId" = $1', [fixture.householdId]);
      expect(queued.rows).toEqual([{ category: 'REWARD_APPROVED', recipientUserId: fixture.requesterId }]);
    } finally { await removeFixture(fixture); }
  });

  it('keeps the debit after approval and rejects a second settlement', async () => {
    const fixture = await createFixture(30, 10);
    try {
      const redemption = await rewards.redeem(fixture.rewardId, fixture.requesterId, randomUUID());
      await rewards.approve(redemption.id, fixture.ownerId);
      expect(await currentBalance(fixture)).toBe(20);
      await expect(rewards.reject(redemption.id, fixture.ownerId)).rejects.toBeInstanceOf(ConflictException);
      const count = await client.query(
        'SELECT count(*)::int AS count FROM "PointsTransaction" WHERE "rewardRedemptionId" = $1',
        [redemption.id],
      );
      expect(count.rows[0].count).toBe(1);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('allows the requester to cancel and refunds once; another member cannot cancel', async () => {
    const fixture = await createFixture(25, 8);
    try {
      const redemption = await rewards.redeem(fixture.rewardId, fixture.requesterId, randomUUID());
      await expect(rewards.cancel(redemption.id, fixture.otherMemberId)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await rewards.cancel(redemption.id, fixture.requesterId);
      await expect(rewards.cancel(redemption.id, fixture.requesterId)).rejects.toBeInstanceOf(ConflictException);
      expect(await currentBalance(fixture)).toBe(25);
      const count = await client.query(
        `SELECT count(*)::int AS count FROM "PointsTransaction"
         WHERE "rewardRedemptionId" = $1 AND "type" = 'REWARD_REFUND'`,
        [redemption.id],
      );
      expect(count.rows[0].count).toBe(1);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('refuses redemption without enough points and leaves no redemption or ledger row', async () => {
    const fixture = await createFixture(4, 10);
    try {
      await expect(rewards.redeem(fixture.rewardId, fixture.requesterId, randomUUID())).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(await currentBalance(fixture)).toBe(4);
      const count = await client.query(
        `SELECT (SELECT count(*)::int FROM "RewardRedemption" WHERE "householdId" = $1) AS redemptions,
                (SELECT count(*)::int FROM "PointsTransaction" WHERE "householdId" = $1) AS transactions`,
        [fixture.householdId],
      );
      expect(count.rows[0]).toEqual({ redemptions: 0, transactions: 0 });
    } finally {
      await removeFixture(fixture);
    }
  });

  it('serializes simultaneous retries so a redemption is debited once', async () => {
    const fixture = await createFixture(30, 9);
    try {
      const key = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => rewards.redeem(fixture.rewardId, fixture.requesterId, key)),
      );
      expect(new Set(results.map((result) => result.id)).size).toBe(1);
      expect(await currentBalance(fixture)).toBe(21);
      const count = await client.query(
        `SELECT (SELECT count(*)::int FROM "RewardRedemption" WHERE "householdId" = $1) AS redemptions,
                (SELECT count(*)::int FROM "PointsTransaction" WHERE "householdId" = $1) AS transactions`,
        [fixture.householdId],
      );
      expect(count.rows[0]).toEqual({ redemptions: 1, transactions: 1 });
    } finally {
      await removeFixture(fixture);
    }
  });

  it('serializes separate simultaneous purchases so the balance cannot be overdrawn', async () => {
    const fixture = await createFixture(10, 7);
    try {
      const results = await Promise.allSettled([
        rewards.redeem(fixture.rewardId, fixture.requesterId, randomUUID()),
        rewards.redeem(fixture.rewardId, fixture.requesterId, randomUUID()),
      ]);
      expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((item) => item.status === 'rejected')).toHaveLength(1);
      expect(await currentBalance(fixture)).toBe(3);
      const count = await client.query('SELECT count(*)::int AS count FROM "PointsTransaction" WHERE "householdId" = $1 AND "type" = \'REWARD_REDEMPTION\'', [fixture.householdId]);
      expect(count.rows[0].count).toBe(1);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('isolates reward browsing and purchases between households', async () => {
    const fixture = await createFixture(10, 4);
    const otherHousehold = await createFixture(10, 4);
    try {
      await expect(rewards.findAll(fixture.householdId, otherHousehold.requesterId)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(rewards.redeem(fixture.rewardId, otherHousehold.requesterId, randomUUID())).rejects.toBeInstanceOf(ForbiddenException);
    } finally {
      await removeFixture(fixture);
      await removeFixture(otherHousehold);
    }
  });

  it('restricts reward management to admins and archives rewards without deleting history', async () => {
    const fixture = await createFixture(20, 6);
    try {
      const personal = await rewards.create({ householdId: fixture.householdId, title: 'Member reward', cost: 2 }, fixture.requesterId);
      expect(personal.createdBy).toBe(fixture.requesterId);
      await rewards.update(personal.id, { title: 'Edited by author' }, fixture.requesterId);
      await expect(rewards.update(fixture.rewardId, { title: 'Not mine' }, fixture.requesterId)).rejects.toBeInstanceOf(ForbiddenException);
      await client.query('UPDATE "HouseholdMember" SET "role" = \'ADMIN\' WHERE "householdId" = $1 AND "userId" = $2', [fixture.householdId, fixture.otherMemberId]);
      await rewards.update(fixture.rewardId, { title: 'Admin edit' }, fixture.otherMemberId);
      await rewards.archive(personal.id, fixture.requesterId);
      const redemption = await rewards.redeem(fixture.rewardId, fixture.requesterId, randomUUID());
      await rewards.archive(fixture.rewardId, fixture.ownerId);
      await expect(rewards.findAll(fixture.householdId, fixture.requesterId)).resolves.toHaveLength(0);
      await expect(rewards.update(fixture.rewardId, { title: 'Archived' }, fixture.ownerId)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      const history = await rewards.findRedemptions(fixture.householdId, fixture.requesterId);
      expect(history.map((item) => item.id)).toContain(redemption.id);
      const row = await client.query('SELECT "archivedAt" FROM "Reward" WHERE "id" = $1', [fixture.rewardId]);
      expect(row.rows[0].archivedAt).toBeInstanceOf(Date);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('allows an active member to sell to another member and settle only another person’s purchase', async () => {
    const fixture = await createFixture(20, 6);
    try {
      const reward = await rewards.create({ householdId: fixture.householdId, title: 'Member reward', cost: 5 }, fixture.requesterId);
      await client.query('INSERT INTO "HouseholdPoints" ("id", "householdId", "userId", "points") VALUES ($1, $2, $3, 10)', [randomUUID(), fixture.householdId, fixture.otherMemberId]);
      await expect(rewards.redeem(reward.id, fixture.requesterId, randomUUID())).rejects.toBeInstanceOf(ForbiddenException);
      const redemption = await rewards.redeem(reward.id, fixture.otherMemberId, randomUUID());
      const visibleToAuthor = await rewards.findRedemptions(fixture.householdId, fixture.requesterId);
      expect(visibleToAuthor.map((row) => row.id)).toContain(redemption.id);
      await expect(rewards.approve(redemption.id, fixture.otherMemberId)).rejects.toBeInstanceOf(ForbiddenException);
      const approved = await rewards.approve(redemption.id, fixture.requesterId);
      expect(approved.status).toBe('APPROVED');
      expect((await rewards.findRedemptions(fixture.householdId, fixture.requesterId)).find((row) => row.id === redemption.id)?.reward.createdBy).toBe(fixture.requesterId);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('blocks inactive reward authors and prevents an administrator from approving their own legacy purchase', async () => {
    const fixture = await createFixture(20, 6);
    try {
      const reward = await rewards.create({ householdId: fixture.householdId, title: 'Member reward', cost: 5 }, fixture.requesterId);
      await client.query('UPDATE "HouseholdMember" SET "status" = \'SUSPENDED\' WHERE "householdId" = $1 AND "userId" = $2', [fixture.householdId, fixture.requesterId]);
      await expect(rewards.update(reward.id, { cost: 7 }, fixture.requesterId)).rejects.toBeInstanceOf(ForbiddenException);
      const redemptionId = randomUUID();
      await client.query(
        `INSERT INTO "RewardRedemption" ("id", "householdId", "rewardId", "requestedBy", "costSnapshot", "status", "idempotencyKey")
         VALUES ($1, $2, $3, $4, 5, 'PENDING', $5)`,
        [redemptionId, fixture.householdId, fixture.rewardId, fixture.ownerId, randomUUID()],
      );
      await expect(rewards.approve(redemptionId, fixture.ownerId)).rejects.toBeInstanceOf(ForbiddenException);
    } finally {
      await removeFixture(fixture);
    }
  });
});
