import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

const connectionString = process.env.PHASE1B1_TEST_DATABASE_URL!;
const client = new Client({ connectionString });

beforeAll(async () => {
  await client.connect();
});

beforeEach(async () => {
  await client.query('BEGIN');
});

afterEach(async () => {
  await client.query('ROLLBACK');
});

afterAll(async () => {
  await client.end();
});

async function createUser() {
  const id = randomUUID();
  await client.query(
    'INSERT INTO "User" ("id", "email", "updatedAt") VALUES ($1, $2, now())',
    [id, `${id}@example.test`],
  );
  return id;
}

async function createHousehold() {
  const id = randomUUID();
  await client.query('INSERT INTO "Household" ("id", "name", "updatedAt") VALUES ($1, $2, now())', [
    id,
    `Household ${id}`,
  ]);
  return id;
}

async function createMember(
  householdId: string,
  userId: string,
  role: 'OWNER' | 'ADMIN' | 'MEMBER' = 'MEMBER',
) {
  const id = randomUUID();
  await client.query(
    'INSERT INTO "HouseholdMember" ("id", "householdId", "userId", "role") VALUES ($1, $2, $3, $4)',
    [id, householdId, userId, role],
  );
  return id;
}

async function expectConstraintFailure(
  savepoint: string,
  run: () => Promise<unknown>,
  code: string,
) {
  await client.query(`SAVEPOINT ${savepoint}`);
  await expect(run()).rejects.toMatchObject({ code });
  await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
  await client.query(`RELEASE SAVEPOINT ${savepoint}`);
}

async function createTask(householdId: string, createdBy: string, assigneeId: string) {
  await client.query(
    `INSERT INTO "Task" (
      "id", "householdId", "title", "category", "dueDate", "createdBy", "assigneeId"
    ) VALUES ($1, $2, 'Test task', 'CHORES', now(), $3, $4)`,
    [randomUUID(), householdId, createdBy, assigneeId],
  );
}

describe('household membership constraints', () => {
  it('allows one user in multiple households and prevents duplicate membership rows', async () => {
    const userId = await createUser();
    const firstHouseholdId = await createHousehold();
    const secondHouseholdId = await createHousehold();
    await createMember(firstHouseholdId, userId, 'OWNER');
    await createMember(secondHouseholdId, userId, 'MEMBER');

    await expectConstraintFailure(
      'duplicate_membership',
      () => createMember(firstHouseholdId, userId),
      '23505',
    );
  });

  it('allows non-owner members and rejects a second active owner', async () => {
    const householdId = await createHousehold();
    const firstOwnerId = await createUser();
    const secondOwnerId = await createUser();
    const memberId = await createUser();
    await createMember(householdId, firstOwnerId, 'OWNER');
    await createMember(householdId, memberId, 'MEMBER');

    await expectConstraintFailure(
      'second_active_owner',
      () => createMember(householdId, secondOwnerId, 'OWNER'),
      '23505',
    );

    await expectConstraintFailure(
      'suspend_owner',
      () => client.query(
        'UPDATE "HouseholdMember" SET "status" = $1 WHERE "householdId" = $2 AND "userId" = $3',
        ['SUSPENDED', householdId, firstOwnerId],
      ),
      '23514',
    );
  });

  it('supports membership lifecycle transitions and reactivates the retained row', async () => {
    const userId = await createUser();
    const householdId = await createHousehold();
    const membershipId = await createMember(householdId, userId);

    for (const status of ['SUSPENDED', 'LEFT', 'REMOVED', 'ACTIVE']) {
      await client.query(
        'UPDATE "HouseholdMember" SET "status" = $1, "endedAt" = CASE WHEN $1 = \'ACTIVE\' THEN NULL ELSE now() END WHERE "id" = $2',
        [status, membershipId],
      );
    }

    const rows = await client.query(
      'SELECT "id", "status" FROM "HouseholdMember" WHERE "householdId" = $1 AND "userId" = $2',
      [householdId, userId],
    );
    expect(rows.rows).toEqual([{ id: membershipId, status: 'ACTIVE' }]);
  });
});

describe('household-scoped foreign keys', () => {
  it('requires task creators and assignees to be members of the task household', async () => {
    const householdId = await createHousehold();
    const otherHouseholdId = await createHousehold();
    const creatorId = await createUser();
    const assigneeId = await createUser();
    await createMember(householdId, creatorId, 'OWNER');
    await createMember(householdId, assigneeId);
    await createMember(otherHouseholdId, await createUser(), 'OWNER');

    await createTask(householdId, creatorId, assigneeId);

    const outsiderId = await createUser();
    await createMember(otherHouseholdId, outsiderId);
    await expectConstraintFailure(
      'foreign_task_creator',
      () => createTask(householdId, outsiderId, assigneeId),
      '23503',
    );
    await expectConstraintFailure(
      'foreign_task_assignee',
      () => createTask(householdId, creatorId, outsiderId),
      '23503',
    );
  });

  it('requires reward creators and point accounts to belong to the same household', async () => {
    const householdId = await createHousehold();
    const otherHouseholdId = await createHousehold();
    const ownerId = await createUser();
    const outsiderId = await createUser();
    await createMember(householdId, ownerId, 'OWNER');
    await createMember(otherHouseholdId, outsiderId, 'OWNER');

    await expectConstraintFailure(
      'foreign_reward_creator',
      () => client.query(
        `INSERT INTO "Reward" ("id", "householdId", "title", "cost", "createdBy")
         VALUES ($1, $2, 'Test reward', 10, $3)`,
        [randomUUID(), householdId, outsiderId],
      ),
      '23503',
    );

    await expectConstraintFailure(
      'foreign_points_member',
      () => client.query(
        `INSERT INTO "HouseholdPoints" ("id", "householdId", "userId", "points")
         VALUES ($1, $2, $3, 125)`,
        [randomUUID(), householdId, outsiderId],
      ),
      '23503',
    );
  });

  it('prevents physical membership deletion while referenced records exist', async () => {
    const householdId = await createHousehold();
    const ownerId = await createUser();
    const memberId = await createUser();
    await createMember(householdId, ownerId, 'OWNER');
    await createMember(householdId, memberId);
    await client.query(
      'INSERT INTO "HouseholdPoints" ("id", "householdId", "userId", "points") VALUES ($1, $2, $3, 80)',
      [randomUUID(), householdId, memberId],
    );

    await expectConstraintFailure(
      'protected_membership',
      () => client.query(
        'DELETE FROM "HouseholdMember" WHERE "householdId" = $1 AND "userId" = $2',
        [householdId, memberId],
      ),
      '23503',
    );
  });
});
