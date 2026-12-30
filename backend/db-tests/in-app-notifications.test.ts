import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { Client } from 'pg';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { InAppNotificationsService } from '../src/notifications/in-app-notifications.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const databaseUrl = process.env.PHASE1B1_TEST_DATABASE_URL!;
const client = new Client({ connectionString: databaseUrl });
const prisma = new PrismaService();
const inApp = new InAppNotificationsService(prisma);

type Fixture = { householdId: string; actorId: string; recipientId: string; otherId: string };

async function createFixture(): Promise<Fixture> {
  const fixture = { householdId: randomUUID(), actorId: randomUUID(), recipientId: randomUUID(), otherId: randomUUID() };
  await client.query(
    'INSERT INTO "User" ("id", "email", "updatedAt") VALUES ($1, $2, now()), ($3, $4, now()), ($5, $6, now())',
    [fixture.actorId, `${fixture.actorId}@example.test`, fixture.recipientId, `${fixture.recipientId}@example.test`, fixture.otherId, `${fixture.otherId}@example.test`],
  );
  await client.query('INSERT INTO "Household" ("id", "name", "updatedAt") VALUES ($1, $2, now())', [fixture.householdId, `Notification ${fixture.householdId}`]);
  await client.query(
    `INSERT INTO "HouseholdMember" ("id", "householdId", "userId", "role", "status")
     VALUES ($1, $2, $3, 'OWNER', 'ACTIVE'), ($4, $2, $5, 'MEMBER', 'ACTIVE'), ($6, $2, $7, 'MEMBER', 'ACTIVE')`,
    [randomUUID(), fixture.householdId, fixture.actorId, randomUUID(), fixture.recipientId, randomUUID(), fixture.otherId],
  );
  return fixture;
}

async function removeFixture(fixture: Fixture) {
  await client.query('DELETE FROM "HouseholdMember" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "Household" WHERE "id" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "User" WHERE "id" = ANY($1::text[])', [[fixture.actorId, fixture.recipientId, fixture.otherId]]);
}

describe('in-app notifications on PostgreSQL', () => {
  beforeAll(async () => { await client.connect(); });
  afterAll(async () => {
    await client.end();
    await prisma.db.close();
  });

  it('creates all event categories without VAPID or Web Push opt-in and deduplicates event keys', async () => {
    const fixture = await createFixture();
    try {
      const push = new NotificationsService(prisma, inApp);
      (push as unknown as { configured: boolean }).configured = false;
      const categories = ['TASK_ASSIGNED', 'TASK_COMPLETED', 'REWARD_REDEEMED', 'REWARD_APPROVED', 'REWARD_REJECTED'] as const;
      for (const [index, category] of categories.entries()) {
        await push.enqueue(prisma.db.orm, `business-${index}`, category, fixture.householdId, fixture.recipientId, fixture.actorId);
      }
      await push.enqueue(prisma.db.orm, 'business-0', 'TASK_ASSIGNED', fixture.householdId, fixture.recipientId, fixture.actorId);

      const result = await client.query(
        'SELECT "category", "title", "message", "navigationPath" FROM "Notification" WHERE "recipientUserId" = $1 ORDER BY "category"',
        [fixture.recipientId],
      );
      expect(result.rows).toHaveLength(5);
      expect(result.rows.map((row) => row.category).sort()).toEqual([...categories].sort());
      expect(result.rows.every((row) => row.title && row.message)).toBe(true);
      expect(result.rows.every((row) => ['/tasks', '/household'].includes(row.navigationPath))).toBe(true);
      const outbox = await client.query('SELECT count(*)::int AS count FROM "PushNotificationOutbox" WHERE "recipientUserId" = $1', [fixture.recipientId]);
      expect(outbox.rows[0].count).toBe(0);
    } finally { await removeFixture(fixture); }
  });

  it('rolls back in-app creation with its business transaction', async () => {
    const fixture = await createFixture();
    try {
      await expect(prisma.db.transaction(async (tx) => {
        await inApp.createForEvent(tx.orm, 'rolled-back-event', 'TASK_ASSIGNED', fixture.householdId, fixture.recipientId, fixture.actorId);
        throw new Error('rollback event test');
      })).rejects.toThrow('rollback event test');
      const result = await client.query('SELECT count(*)::int AS count FROM "Notification" WHERE "recipientUserId" = $1', [fixture.recipientId]);
      expect(result.rows[0].count).toBe(0);
    } finally { await removeFixture(fixture); }
  });

  it('paginates, persists read state, deletes one/all, and isolates recipients and inactive memberships', async () => {
    const fixture = await createFixture();
    try {
      for (let index = 0; index < 5; index += 1) {
        await inApp.createForEvent(prisma.db.orm, `page-${index}`, 'TASK_ASSIGNED', fixture.householdId, fixture.recipientId, fixture.actorId);
      }
      const first = await inApp.list(fixture.recipientId, '2');
      const second = await inApp.list(fixture.recipientId, '2', first.nextCursor ?? undefined);
      const last = await inApp.list(fixture.recipientId, '2', second.nextCursor ?? undefined);
      expect(first.notifications).toHaveLength(2);
      expect(second.notifications).toHaveLength(2);
      expect(last.notifications).toHaveLength(1);
      expect(new Set([...first.notifications, ...second.notifications, ...last.notifications].map((row) => row.id)).size).toBe(5);
      expect((await inApp.unreadCount(fixture.recipientId)).unreadCount).toBe(5);

      const id = first.notifications[0].id;
      await expect(inApp.markRead(fixture.otherId, id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(inApp.remove(fixture.otherId, id)).rejects.toBeInstanceOf(NotFoundException);
      await inApp.markRead(fixture.recipientId, id);
      expect((await inApp.list(fixture.recipientId, '20')).notifications.find((row) => row.id === id)?.readAt).not.toBeNull();
      expect((await inApp.unreadCount(fixture.recipientId)).unreadCount).toBe(4);
      await inApp.markAllRead(fixture.recipientId);
      expect((await inApp.unreadCount(fixture.recipientId)).unreadCount).toBe(0);
      await inApp.remove(fixture.recipientId, id);
      expect((await inApp.list(fixture.recipientId, '20')).notifications).toHaveLength(4);

      await client.query('UPDATE "HouseholdMember" SET "status" = \'LEFT\', "endedAt" = now() WHERE "householdId" = $1 AND "userId" = $2', [fixture.householdId, fixture.recipientId]);
      expect((await inApp.list(fixture.recipientId)).notifications).toHaveLength(0);
      expect((await inApp.unreadCount(fixture.recipientId)).unreadCount).toBe(0);
      await expect(inApp.markRead(fixture.recipientId, second.notifications[0].id)).rejects.toBeInstanceOf(NotFoundException);
      expect((await inApp.clear(fixture.recipientId)).deletedCount).toBe(4);
    } finally { await removeFixture(fixture); }
  });
});
