import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Client } from 'pg';
import { PointsLedgerService } from '../src/points/points-ledger.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TasksService } from '../src/tasks/tasks.service.js';

const databaseUrl = process.env.PHASE1B1_TEST_DATABASE_URL!;
const client = new Client({ connectionString: databaseUrl });
const prisma = new PrismaService();
const tasks = new TasksService(prisma, new PointsLedgerService());

type Fixture = {
  householdId: string;
  userId: string;
  otherUserId: string;
  taskId: string;
};

async function createFixture(initialBalance = 25, pointsAwarded = 10): Promise<Fixture> {
  const ids = {
    householdId: randomUUID(),
    userId: randomUUID(),
    otherUserId: randomUUID(),
    taskId: randomUUID(),
  };
  await client.query('INSERT INTO "User" ("id", "email", "updatedAt") VALUES ($1, $2, now()), ($3, $4, now())', [
    ids.userId,
    `${ids.userId}@example.test`,
    ids.otherUserId,
    `${ids.otherUserId}@example.test`,
  ]);
  await client.query('INSERT INTO "Household" ("id", "name", "updatedAt") VALUES ($1, $2, now())', [
    ids.householdId,
    `Household ${ids.householdId}`,
  ]);
  await client.query(
    'INSERT INTO "HouseholdMember" ("id", "householdId", "userId", "role", "status") VALUES ($1, $2, $3, $4, $5), ($6, $2, $7, $4, $5)',
    [randomUUID(), ids.householdId, ids.userId, 'MEMBER', 'ACTIVE', randomUUID(), ids.otherUserId],
  );
  await client.query(
    `INSERT INTO "Task" (
      "id", "householdId", "title", "category", "dueDate", "createdBy", "assigneeId", "pointsAwarded"
    ) VALUES ($1, $2, 'Test task', 'CHORES', now(), $3, $3, $4)`,
    [ids.taskId, ids.householdId, ids.userId, pointsAwarded],
  );
  await client.query(
    'INSERT INTO "TaskAssignment" ("id", "householdId", "taskId", "userId", "position") VALUES ($1, $2, $3, $4, 0)',
    [randomUUID(), ids.householdId, ids.taskId, ids.userId],
  );
  if (initialBalance > 0) {
    await client.query(
      'INSERT INTO "HouseholdPoints" ("id", "householdId", "userId", "points") VALUES ($1, $2, $3, $4)',
      [randomUUID(), ids.householdId, ids.userId, initialBalance],
    );
  }
  return ids;
}

async function removeFixture(fixture: Fixture) {
  await client.query('DELETE FROM "PointsTransaction" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "TaskCompletionAward" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "TaskCompletion" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "TaskAssignment" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "Task" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "HouseholdPoints" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "HouseholdMember" WHERE "householdId" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "Household" WHERE "id" = $1', [fixture.householdId]);
  await client.query('DELETE FROM "User" WHERE "id" = ANY($1::text[])', [[fixture.userId, fixture.otherUserId]]);
}

async function balance(fixture: Fixture, userId = fixture.userId) {
  const result = await client.query(
    'SELECT "points" FROM "HouseholdPoints" WHERE "householdId" = $1 AND "userId" = $2',
    [fixture.householdId, userId],
  );
  return result.rows[0]?.points ?? 0;
}

describe('task completion and points ledger on PostgreSQL', () => {
  beforeAll(async () => {
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
  });

  it('preserves the prior balance and makes completion retries idempotent', async () => {
    const fixture = await createFixture(25, 10);
    try {
      const key = randomUUID();
      const first = await tasks.complete(fixture.taskId, fixture.userId, key);
      const retry = await tasks.complete(fixture.taskId, fixture.userId, key);

      expect(retry.id).toBe(first.id);
      expect(await balance(fixture)).toBe(35);
      const counts = await client.query(
        `SELECT (SELECT count(*)::int FROM "TaskCompletion" WHERE "taskId" = $1) AS completions,
                (SELECT count(*)::int FROM "PointsTransaction" WHERE "taskCompletionId" = $2) AS transactions`,
        [fixture.taskId, first.id],
      );
      expect(counts.rows[0]).toEqual({ completions: 1, transactions: 1 });
    } finally {
      await removeFixture(fixture);
    }
  });

  it('reverses an award atomically on reopen and permits a later completion as a new event', async () => {
    const fixture = await createFixture(25, 10);
    try {
      await tasks.complete(fixture.taskId, fixture.userId, randomUUID());
      const reopened = await tasks.reopen(fixture.taskId, fixture.userId, randomUUID());
      expect(reopened.reopenedAt).not.toBeNull();
      expect(await balance(fixture)).toBe(25);

      await tasks.complete(fixture.taskId, fixture.userId, randomUUID());
      expect(await balance(fixture)).toBe(35);
      const ledger = await client.query(
        'SELECT "type", "amount" FROM "PointsTransaction" WHERE "householdId" = $1 ORDER BY "createdAt", "type"',
        [fixture.householdId],
      );
      expect(ledger.rows.map((row) => [row.type, row.amount])).toEqual([
        ['TASK_COMPLETION', 10],
        ['TASK_REVERSAL', -10],
        ['TASK_COMPLETION', 10],
      ]);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('refuses reopening if the award has been spent and leaves task, ledger, and balance unchanged', async () => {
    const fixture = await createFixture(0, 12);
    try {
      const completion = await tasks.complete(fixture.taskId, fixture.userId, randomUUID());
      await client.query(
        'UPDATE "HouseholdPoints" SET "points" = 2 WHERE "householdId" = $1 AND "userId" = $2',
        [fixture.householdId, fixture.userId],
      );

      await expect(tasks.reopen(fixture.taskId, fixture.userId, randomUUID())).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(await balance(fixture)).toBe(2);
      const state = await client.query(
        `SELECT t."status", c."reopenedAt",
                (SELECT count(*)::int FROM "PointsTransaction" p
                 WHERE p."taskCompletionId" = c."id" AND p."type" = 'TASK_REVERSAL') AS reversals
         FROM "Task" t JOIN "TaskCompletion" c ON c."taskId" = t."id"
         WHERE t."id" = $1 AND c."id" = $2`,
        [fixture.taskId, completion.id],
      );
      expect(state.rows[0]).toEqual({ status: 'COMPLETED', reopenedAt: null, reversals: 0 });
    } finally {
      await removeFixture(fixture);
    }
  });

  it('serializes simultaneous retries so only one award and completion are stored', async () => {
    const fixture = await createFixture(0, 7);
    try {
      const key = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => tasks.complete(fixture.taskId, fixture.userId, key)),
      );
      expect(new Set(results.map((result) => result.id)).size).toBe(1);
      expect(await balance(fixture)).toBe(7);
      const counts = await client.query(
        `SELECT (SELECT count(*)::int FROM "TaskCompletion" WHERE "taskId" = $1) AS completions,
                (SELECT count(*)::int FROM "PointsTransaction" WHERE "householdId" = $2) AS transactions`,
        [fixture.taskId, fixture.householdId],
      );
      expect(counts.rows[0]).toEqual({ completions: 1, transactions: 1 });
    } finally {
      await removeFixture(fixture);
    }
  });

  it('splits a multi-person award and lets any assigned person complete and reopen it', async () => {
    const fixture = await createFixture(0, 9);
    try {
      await tasks.update(fixture.taskId, { assigneeIds: [fixture.userId, fixture.otherUserId] }, fixture.userId);
      const taskList = await tasks.findAll(fixture.householdId, fixture.userId);
      expect(taskList.find((task) => task.id === fixture.taskId)?.assigneeIds).toEqual([fixture.userId, fixture.otherUserId]);
      await tasks.complete(fixture.taskId, fixture.otherUserId, randomUUID());
      expect(await balance(fixture)).toBe(5);
      expect(await balance(fixture, fixture.otherUserId)).toBe(4);
      const shares = await client.query(
        'SELECT "userId", "pointsAwarded", "position" FROM "TaskCompletionAward" WHERE "householdId" = $1 ORDER BY "position"',
        [fixture.householdId],
      );
      expect(shares.rows).toEqual([
        { userId: fixture.userId, pointsAwarded: 5, position: 0 },
        { userId: fixture.otherUserId, pointsAwarded: 4, position: 1 },
      ]);

      await tasks.reopen(fixture.taskId, fixture.otherUserId, randomUUID());
      expect(await balance(fixture)).toBe(0);
      expect(await balance(fixture, fixture.otherUserId)).toBe(0);
      const reversals = await client.query(
        'SELECT count(*)::int AS count FROM "PointsTransaction" WHERE "householdId" = $1 AND "type" = \'TASK_REVERSAL\'',
        [fixture.householdId],
      );
      expect(reversals.rows[0].count).toBe(2);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('serializes simultaneous completion attempts by different assigned users', async () => {
    const fixture = await createFixture(0, 8);
    try {
      await client.query(
        'INSERT INTO "TaskAssignment" ("id", "householdId", "taskId", "userId", "position") VALUES ($1, $2, $3, $4, 1)',
        [randomUUID(), fixture.householdId, fixture.taskId, fixture.otherUserId],
      );
      const results = await Promise.allSettled([
        tasks.complete(fixture.taskId, fixture.userId, randomUUID()),
        tasks.complete(fixture.taskId, fixture.otherUserId, randomUUID()),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(await balance(fixture) + await balance(fixture, fixture.otherUserId)).toBe(8);
      const completions = await client.query('SELECT count(*)::int AS count FROM "TaskCompletion" WHERE "taskId" = $1', [fixture.taskId]);
      expect(completions.rows[0].count).toBe(1);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('rolls back every recipient reversal when any recipient has spent their share', async () => {
    const fixture = await createFixture(0, 9);
    try {
      await client.query(
        'INSERT INTO "TaskAssignment" ("id", "householdId", "taskId", "userId", "position") VALUES ($1, $2, $3, $4, 1)',
        [randomUUID(), fixture.householdId, fixture.taskId, fixture.otherUserId],
      );
      await tasks.complete(fixture.taskId, fixture.userId, randomUUID());
      await client.query('UPDATE "HouseholdPoints" SET "points" = 1 WHERE "householdId" = $1 AND "userId" = $2', [fixture.householdId, fixture.otherUserId]);

      await expect(tasks.reopen(fixture.taskId, fixture.userId, randomUUID())).rejects.toBeInstanceOf(ConflictException);
      expect(await balance(fixture)).toBe(5);
      expect(await balance(fixture, fixture.otherUserId)).toBe(1);
      const state = await client.query(
        `SELECT t."status", c."reopenedAt",
                (SELECT count(*)::int FROM "PointsTransaction" p WHERE p."taskCompletionId" = c."id" AND p."type" = 'TASK_REVERSAL') AS reversals
         FROM "Task" t JOIN "TaskCompletion" c ON c."taskId" = t."id" WHERE t."id" = $1`,
        [fixture.taskId],
      );
      expect(state.rows[0]).toEqual({ status: 'COMPLETED', reopenedAt: null, reversals: 0 });
    } finally {
      await removeFixture(fixture);
    }
  });

  it('rejects a second concurrent completion with a different key without awarding twice', async () => {
    const fixture = await createFixture(0, 7);
    try {
      const results = await Promise.allSettled([
        tasks.complete(fixture.taskId, fixture.userId, randomUUID()),
        tasks.complete(fixture.taskId, fixture.userId, randomUUID()),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((result) => result.status === 'rejected');
      expect(rejected?.status === 'rejected' ? rejected.reason : undefined).toBeInstanceOf(ConflictException);
      expect(await balance(fixture)).toBe(7);
      const count = await client.query('SELECT count(*)::int AS count FROM "TaskCompletion" WHERE "taskId" = $1', [
        fixture.taskId,
      ]);
      expect(count.rows[0].count).toBe(1);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('does not let a household member who is not assigned complete the task', async () => {
    const fixture = await createFixture(0, 7);
    try {
      await expect(tasks.complete(fixture.taskId, fixture.otherUserId, randomUUID())).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(await balance(fixture)).toBe(0);
      const count = await client.query('SELECT count(*)::int AS count FROM "TaskCompletion" WHERE "taskId" = $1', [
        fixture.taskId,
      ]);
      expect(count.rows[0].count).toBe(0);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('prevents assigning a task to an active member of a different household', async () => {
    const fixture = await createFixture(0, 7);
    const outsiderId = randomUUID();
    const outsiderHouseholdId = randomUUID();
    try {
      await client.query('INSERT INTO "User" ("id", "email", "updatedAt") VALUES ($1, $2, now())', [outsiderId, `${outsiderId}@example.test`]);
      await client.query('INSERT INTO "Household" ("id", "name", "updatedAt") VALUES ($1, $2, now())', [outsiderHouseholdId, `Other ${outsiderHouseholdId}`]);
      await client.query('INSERT INTO "HouseholdMember" ("id", "householdId", "userId", "role", "status") VALUES ($1, $2, $3, \'OWNER\', \'ACTIVE\')', [randomUUID(), outsiderHouseholdId, outsiderId]);

      await expect(tasks.update(fixture.taskId, { assigneeIds: [outsiderId] }, fixture.userId)).rejects.toBeInstanceOf(ForbiddenException);
      const assignments = await client.query('SELECT "userId" FROM "TaskAssignment" WHERE "taskId" = $1', [fixture.taskId]);
      expect(assignments.rows).toEqual([{ userId: fixture.userId }]);
    } finally {
      await client.query('DELETE FROM "HouseholdMember" WHERE "householdId" = $1', [outsiderHouseholdId]);
      await client.query('DELETE FROM "Household" WHERE "id" = $1', [outsiderHouseholdId]);
      await client.query('DELETE FROM "User" WHERE "id" = $1', [outsiderId]);
      await removeFixture(fixture);
    }
  });

  it('supports zero point tasks without creating ledger entries', async () => {
    const fixture = await createFixture(0, 0);
    try {
      await tasks.complete(fixture.taskId, fixture.userId, randomUUID());
      await tasks.reopen(fixture.taskId, fixture.userId, randomUUID());
      expect(await balance(fixture)).toBe(0);
      const count = await client.query(
        `SELECT (SELECT count(*)::int FROM "TaskCompletion" WHERE "taskId" = $1) AS completions,
                (SELECT count(*)::int FROM "PointsTransaction" WHERE "householdId" = $2) AS transactions`,
        [fixture.taskId, fixture.householdId],
      );
      expect(count.rows[0]).toEqual({ completions: 1, transactions: 0 });
    } finally {
      await removeFixture(fixture);
    }
  });

  it('creates optional deadlines, adds and removes time independently, and clears the full deadline', async () => {
    const fixture = await createFixture(0, 0);
    try {
      await expect(tasks.create({
        householdId: fixture.householdId,
        title: 'Invalid time',
        category: 'CHORES',
        priority: 'MEDIUM',
        repetition: 'NONE',
        dueDate: null,
        dueTime: '14:30',
        assigneeIds: [fixture.userId],
      }, fixture.userId)).rejects.toBeInstanceOf(BadRequestException);
      const created = await tasks.create({
        householdId: fixture.householdId,
        title: 'Optional deadline',
        category: 'CHORES',
        priority: 'MEDIUM',
        repetition: 'NONE',
        dueDate: null,
        dueTime: null,
        assigneeIds: [fixture.userId],
      }, fixture.userId);
      expect(created.dueDate).toBeNull();
      expect(created.dueTime).toBeNull();

      await expect(tasks.update(created.id, { dueTime: '14:30' }, fixture.userId)).rejects.toBeInstanceOf(BadRequestException);
      const withTime = await tasks.update(created.id, { dueDate: '2028-02-29', dueTime: '14:30' }, fixture.userId);
      expect(withTime?.dueDate).toBe('2028-02-29');
      expect(withTime?.dueTime).toMatch(/^14:30/);

      const withoutTime = await tasks.update(created.id, { dueTime: null }, fixture.userId);
      expect(withoutTime?.dueDate).toBe('2028-02-29');
      expect(withoutTime?.dueTime).toBeNull();

      await expect(tasks.update(created.id, { dueDate: '2026-03-29', dueTime: '02:30' }, fixture.userId)).rejects.toBeInstanceOf(BadRequestException);
      const afterInvalidTime = await client.query('SELECT to_char("dueDate", \'YYYY-MM-DD\') AS "dueDate", "dueTime" FROM "Task" WHERE "id" = $1', [created.id]);
      expect(afterInvalidTime.rows[0]).toEqual({ dueDate: '2028-02-29', dueTime: null });

      const noDeadline = await tasks.update(created.id, { dueDate: null }, fixture.userId);
      expect(noDeadline?.dueDate).toBeNull();
      expect(noDeadline?.dueTime).toBeNull();

      await tasks.complete(created.id, fixture.userId, randomUUID());
      await expect(tasks.update(created.id, { dueDate: '2028-03-01' }, fixture.userId)).rejects.toBeInstanceOf(ConflictException);
      const history = await client.query('SELECT count(*)::int AS count FROM "TaskCompletion" WHERE "taskId" = $1', [created.id]);
      expect(history.rows[0].count).toBe(1);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('refuses to reopen a legacy completed task with no fabricated completion history', async () => {
    const fixture = await createFixture(14, 6);
    try {
      await client.query('UPDATE "Task" SET "status" = \'COMPLETED\' WHERE "id" = $1', [fixture.taskId]);
      await expect(tasks.reopen(fixture.taskId, fixture.userId, randomUUID())).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(await balance(fixture)).toBe(14);
      const count = await client.query(
        `SELECT (SELECT count(*)::int FROM "TaskCompletion" WHERE "taskId" = $1) AS completions,
                (SELECT count(*)::int FROM "PointsTransaction" WHERE "householdId" = $2) AS transactions`,
        [fixture.taskId, fixture.householdId],
      );
      expect(count.rows[0]).toEqual({ completions: 0, transactions: 0 });
    } finally {
      await removeFixture(fixture);
    }
  });

  it('serializes repeated concurrent reopening with an idempotency key', async () => {
    const fixture = await createFixture(0, 9);
    try {
      await tasks.complete(fixture.taskId, fixture.userId, randomUUID());
      const key = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => tasks.reopen(fixture.taskId, fixture.userId, key)),
      );
      expect(new Set(results.map((result) => result.id)).size).toBe(1);
      expect(await balance(fixture)).toBe(0);
      const reversals = await client.query(
        `SELECT count(*)::int AS count FROM "PointsTransaction"
         WHERE "householdId" = $1 AND "type" = 'TASK_REVERSAL'`,
        [fixture.householdId],
      );
      expect(reversals.rows[0].count).toBe(1);
    } finally {
      await removeFixture(fixture);
    }
  });

  it('keeps task rows that have completion history so ledger references remain valid', async () => {
    const fixture = await createFixture(0, 3);
    try {
      await tasks.complete(fixture.taskId, fixture.userId, randomUUID());
      await tasks.reopen(fixture.taskId, fixture.userId, randomUUID());
      await expect(tasks.remove(fixture.taskId, fixture.userId)).rejects.toBeInstanceOf(ConflictException);
      const task = await client.query('SELECT "id" FROM "Task" WHERE "id" = $1', [fixture.taskId]);
      expect(task.rows).toHaveLength(1);
    } finally {
      await removeFixture(fixture);
    }
  });
});
