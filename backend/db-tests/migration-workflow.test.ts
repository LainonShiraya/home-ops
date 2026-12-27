import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Client } from 'pg';

const backendDirectory = process.cwd();
const postgresImage = 'postgres:16-alpine';
const postgresUser = 'homeops_migration_test';
const postgresPassword = 'homeops_migration_test_only';
const baselineDirectory = '20261227T1712_initial_baseline';
const membershipDirectory = '20261227T1813_add_membership_integrity';
const baselineHash = '234168c43301156ca3e99767672ab4bff1b9bf7f587c47efeaa29e90b3bd1f13';
const membershipHash = 'c162919caface7f58cbedf4802ab1e0878ef6b45f459bc1ee44b4063befdbd49';
const baselineSnapshotDirectory = baselineHash;
const membershipSnapshotDirectory = membershipHash;
type DisposableDatabase = { name: string; url: string };
type FixtureIds = {
  users: string[];
  households: string[];
  memberships: string[];
  tasks: string[];
  rewards: string[];
  points: string[];
};

let temporaryRoot: string;
let temporaryMigrationDirectory: string;
let temporaryConfigPath: string;
let containerName: string;
let containerRunToken: string;
let containerCreationAttempted = false;
let databasePort: number;
const liveDatabases = new Set<string>();

function run(command: string, args: string[], timeout = 30_000, extraEnvironment: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(command, args, {
    cwd: backendDirectory,
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    env: extraEnvironment,
  });
  if (result.error) {
    throw new Error(`${command} ${args[0] ?? ''} failed to start: ${result.error.message}`);
  }
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function dockerEnvironment() {
  const dockerConfig = path.join(temporaryRoot, 'docker-config');
  const dockerEnvironment: NodeJS.ProcessEnv = { ...process.env, DOCKER_CONFIG: dockerConfig };
  delete dockerEnvironment.DOCKER_HOST;
  delete dockerEnvironment.DOCKER_CONTEXT;
  delete dockerEnvironment.DOCKER_CERT_PATH;
  delete dockerEnvironment.DOCKER_TLS_VERIFY;
  return dockerEnvironment;
}

function runDocker(args: string[], timeout = 30_000) {
  const dockerEnvironmentForRun = dockerEnvironment();
  const result = run('docker', args, timeout, dockerEnvironmentForRun);
  if (result.status !== 0) {
    throw new Error(`Docker ${args[0]} failed (exit ${result.status}).\n${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

async function removeOwnedContainer() {
  if (!containerCreationAttempted) return;
  const inspectFormat = `{{.Id}}|{{index .Config.Labels "homeops.test.run"}}`;
  let ownedContainerId: string | undefined;
  let lastError = '';
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const result = run(
      'docker',
      ['inspect', '--format', inspectFormat, containerName],
      10_000,
      dockerEnvironment(),
    );
    if (result.status === 0) {
      const [id, label] = result.stdout.trim().split('|');
      if (label !== containerRunToken) {
        throw new Error(`Refusing to remove container ${containerName}: ownership label did not match this run.`);
      }
      ownedContainerId = id;
      break;
    }
    lastError = result.stderr || result.stdout;
    if (!/no such (container|object)/i.test(lastError)) {
      throw new Error(`Could not inspect the test-owned container ${containerName}: ${lastError}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!ownedContainerId) return;

  const removal = run(
    'docker',
    ['rm', '-f', ownedContainerId],
    30_000,
    dockerEnvironment(),
  );
  if (removal.status !== 0 && !/no such (container|object)/i.test(removal.stderr || removal.stdout)) {
    throw new Error(`Could not remove test-owned container ${containerName}: ${removal.stderr || removal.stdout}`);
  }
  containerCreationAttempted = false;
}

function connectionUrl(databaseName: string) {
  const url = new URL(`postgresql://${postgresUser}:${postgresPassword}@127.0.0.1:${databasePort}/${databaseName}`);
  return url.toString();
}

async function withClient<T>(url: string, action: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 2_000 });
  await client.connect();
  try {
    return await action(client);
  } finally {
    await client.end();
  }
}

async function createDatabase(): Promise<DisposableDatabase> {
  const suffix = `${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const name = `homeops_phase1b1_migration_${suffix}`;
  await withClient(connectionUrl('postgres'), async (client) => {
    await client.query(`CREATE DATABASE "${name}"`);
  });
  liveDatabases.add(name);
  return { name, url: connectionUrl(name) };
}

async function dropDatabase(name: string) {
  if (!liveDatabases.has(name)) return;
  await withClient(connectionUrl('postgres'), async (client) => {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  });
  liveDatabases.delete(name);
}

async function waitForPostgres() {
  const url = connectionUrl('postgres');
  let lastError = 'no connection attempt made';
  for (let attempt = 0; attempt < 75; attempt += 1) {
    try {
      await withClient(url, async (client) => {
        await client.query('SELECT 1');
      });
      return;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  throw new Error(`The isolated PostgreSQL container did not become ready: ${lastError}`);
}

function runPrisma(args: string[], url: string, timeout = 60_000) {
  const prismaCli = path.join(backendDirectory, 'node_modules', 'prisma', 'dist', 'prisma.js');
  const result = spawnSync(
    process.execPath,
    [prismaCli, ...args, '--db', url, '--config', temporaryConfigPath],
    {
      cwd: backendDirectory,
      encoding: 'utf8',
      timeout,
      windowsHide: true,
      env: { ...process.env, DATABASE_URL: url },
    },
  );
  if (result.error) {
    throw new Error(`Prisma ${args.join(' ')} failed to start: ${result.error.message}`);
  }
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    combined: `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  };
}

function expectPrismaSuccess(result: ReturnType<typeof runPrisma>, action: string) {
  expect(result.status, `${action} failed:\n${result.combined}`).toBe(0);
}

function parseStatus(result: ReturnType<typeof runPrisma>) {
  expectPrismaSuccess(result, 'Prisma migration status');
  let envelope: { result?: { spaces?: Array<{ state?: string; migrations?: Array<{ dirName?: string; status?: string }> }> } };
  try {
    envelope = JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`Could not parse Prisma migration status JSON: ${String(error)}\n${result.combined}`);
  }
  const space = envelope.result?.spaces?.find((candidate) => candidate.migrations !== undefined);
  expect(space, `Migration status did not include the application space:\n${result.combined}`).toBeDefined();
  return space!;
}

function assertMigrationStatus(url: string, state: 'up-to-date' | 'pending', membershipStatus: 'applied' | 'pending') {
  const result = runPrisma(
    ['migration', 'status', '--to', 'phase1b1-test', '--json'],
    url,
  );
  const space = parseStatus(result);
  expect(space.state).toBe(state);
  const baseline = space.migrations?.find((item) => item.dirName === baselineDirectory);
  expect(baseline, 'Migration status omitted the Phase 1A baseline').toBeDefined();
  expect(baseline?.status).toBe('applied');
  const migration = space.migrations?.find((item) => item.dirName === membershipDirectory);
  expect(migration, 'Migration status omitted the Phase 1B.1 migration').toBeDefined();
  expect(migration?.status).toBe(membershipStatus);
}

async function applyBaseline(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'phase1a-test'], url);
  expectPrismaSuccess(result, 'Applying Phase 1A baseline');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'phase1a-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
}

async function applyMembershipMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'phase1b1-test'], url);
  expectPrismaSuccess(result, 'Applying Phase 1B.1 migration');
  assertMigrationStatus(url, 'up-to-date', 'applied');
}

async function hasColumn(client: Client, table: string, column: string) {
  const result = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
     ) AS present`,
    [table, column],
  );
  return result.rows[0].present as boolean;
}

async function expectMembershipSchema(client: Client) {
  const expectedColumns = ['status', 'joinedAt', 'endedAt', 'updatedAt'];
  for (const column of expectedColumns) {
    expect(await hasColumn(client, 'HouseholdMember', column), `missing HouseholdMember.${column}`).toBe(true);
  }
  const columnMetadata = await client.query(
    `SELECT column_name, is_nullable, column_default
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'HouseholdMember'
       AND column_name = ANY($1::text[])`,
    [['status', 'joinedAt', 'endedAt', 'updatedAt']],
  );
  const columns = new Map<string, { is_nullable: string; column_default: string | null }>(
    columnMetadata.rows.map((row) => [row.column_name, row]),
  );
  expect(columns.get('status')?.is_nullable).toBe('NO');
  expect(columns.get('status')?.column_default).toContain('ACTIVE');
  expect(columns.get('updatedAt')?.is_nullable).toBe('NO');
  expect(columns.get('updatedAt')?.column_default).toContain('now()');
  expect(columns.get('joinedAt')?.is_nullable).toBe('YES');
  expect(columns.get('joinedAt')?.column_default).toBeNull();
  expect(columns.get('endedAt')?.is_nullable).toBe('YES');
  expect(columns.get('endedAt')?.column_default).toBeNull();

  const indexResult = await client.query(
    `SELECT indexdef FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = 'HouseholdMember_one_active_owner_198734a7'`,
  );
  expect(indexResult.rows).toHaveLength(1);
  expect(indexResult.rows[0].indexdef).toContain('UNIQUE');
  expect(indexResult.rows[0].indexdef).toContain('role');
  expect(indexResult.rows[0].indexdef).toContain('status');
  expect(indexResult.rows[0].indexdef).toContain('ACTIVE');

  const constraints = await client.query(
    `SELECT conname, contype, pg_get_constraintdef(oid) AS definition
     FROM pg_constraint
     WHERE connamespace = 'public'::regnamespace
       AND conrelid = ANY (ARRAY[
         'public."HouseholdMember"'::regclass,
         'public."Task"'::regclass,
         'public."Reward"'::regclass,
         'public."HouseholdPoints"'::regclass
       ])`,
  );
  const byName = new Map<string, { contype: string; definition: string }>(
    constraints.rows.map((row) => [row.conname, { contype: row.contype, definition: row.definition }]),
  );
  const expectedChecks = [
    'HouseholdMember_owner_must_be_active_ca4060e3',
    'HouseholdMember_role_check_50a44636',
    'HouseholdMember_status_check_cb48dcff',
  ];
  for (const name of expectedChecks) {
    expect(byName.has(name), `missing check constraint ${name}`).toBe(true);
    expect(byName.get(name)?.contype).toBe('c');
  }
  const expectedForeignKeys = [
    'HouseholdPoints_householdId_userId_fkey',
    'Reward_householdId_createdBy_fkey',
    'Task_householdId_assigneeId_fkey',
    'Task_householdId_createdBy_fkey',
  ];
  for (const name of expectedForeignKeys) {
    expect(byName.has(name), `missing composite foreign key ${name}`).toBe(true);
    expect(byName.get(name)?.contype).toBe('f');
    expect(byName.get(name)?.definition).toContain('"HouseholdMember"');
    expect(byName.get(name)?.definition).toContain('RESTRICT');
  }
  expect(byName.get('HouseholdMember_householdId_userId_key')?.contype).toBe('u');

  const addedIndexes = await client.query(
    `SELECT indexname FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
    [[
      'Reward_householdId_createdBy_idx_e5d49d58',
      'Task_householdId_assigneeId_idx_f4b676a5',
      'Task_householdId_createdBy_idx_e5d49d58',
    ]],
  );
  expect(addedIndexes.rows.map((row) => row.indexname).sort()).toEqual([
    'Reward_householdId_createdBy_idx_e5d49d58',
    'Task_householdId_assigneeId_idx_f4b676a5',
    'Task_householdId_createdBy_idx_e5d49d58',
  ]);
}

async function insertUser(client: Client, id: string) {
  await client.query(
    'INSERT INTO "User" ("id", "email", "updatedAt") VALUES ($1, $2, now())',
    [id, `${id}@example.test`],
  );
}

async function insertHousehold(client: Client, id: string) {
  await client.query(
    'INSERT INTO "Household" ("id", "name", "updatedAt") VALUES ($1, $2, now())',
    [id, `Household ${id}`],
  );
}

async function insertMember(client: Client, id: string, householdId: string, userId: string, role = 'MEMBER') {
  await client.query(
    'INSERT INTO "HouseholdMember" ("id", "householdId", "userId", "role") VALUES ($1, $2, $3, $4)',
    [id, householdId, userId, role],
  );
}

async function insertTask(client: Client, id: string, householdId: string, createdBy: string, assigneeId: string) {
  await client.query(
    `INSERT INTO "Task" (
       "id", "householdId", "title", "category", "dueDate", "createdBy", "assigneeId"
     ) VALUES ($1, $2, $3, 'CHORES', now(), $4, $5)`,
    [id, householdId, `Task ${id}`, createdBy, assigneeId],
  );
}

async function insertReward(client: Client, id: string, householdId: string, createdBy: string) {
  await client.query(
    'INSERT INTO "Reward" ("id", "householdId", "title", "cost", "createdBy") VALUES ($1, $2, $3, 10, $4)',
    [id, householdId, `Reward ${id}`, createdBy],
  );
}

async function insertPoints(client: Client, id: string, householdId: string, userId: string, points: number) {
  await client.query(
    'INSERT INTO "HouseholdPoints" ("id", "householdId", "userId", "points") VALUES ($1, $2, $3, $4)',
    [id, householdId, userId, points],
  );
}

async function insertConsistentFixture(client: Client): Promise<FixtureIds> {
  const ids: FixtureIds = {
    users: ['user_a_owner', 'user_a_member', 'user_b_owner', 'user_b_member'],
    households: ['household_a', 'household_b'],
    memberships: ['member_a_owner', 'member_a_member', 'member_b_owner', 'member_b_member'],
    tasks: ['task_a', 'task_b'],
    rewards: ['reward_a', 'reward_b'],
    points: ['points_a_owner', 'points_a_member', 'points_b_owner', 'points_b_member'],
  };
  for (const id of ids.users) await insertUser(client, id);
  for (const id of ids.households) await insertHousehold(client, id);
  await insertMember(client, ids.memberships[0], ids.households[0], ids.users[0], 'OWNER');
  await insertMember(client, ids.memberships[1], ids.households[0], ids.users[1]);
  await insertMember(client, ids.memberships[2], ids.households[1], ids.users[2], 'OWNER');
  await insertMember(client, ids.memberships[3], ids.households[1], ids.users[3]);
  await insertTask(client, ids.tasks[0], ids.households[0], ids.users[0], ids.users[1]);
  await insertTask(client, ids.tasks[1], ids.households[1], ids.users[2], ids.users[3]);
  await insertReward(client, ids.rewards[0], ids.households[0], ids.users[0]);
  await insertReward(client, ids.rewards[1], ids.households[1], ids.users[2]);
  await insertPoints(client, ids.points[0], ids.households[0], ids.users[0], 125);
  await insertPoints(client, ids.points[1], ids.households[0], ids.users[1], 80);
  await insertPoints(client, ids.points[2], ids.households[1], ids.users[2], 35);
  await insertPoints(client, ids.points[3], ids.households[1], ids.users[3], 90);
  return ids;
}

async function dataSnapshotForComparison(client: Client) {
  const queries = {
    User: 'SELECT "id", "email", "name", "username" FROM "User" ORDER BY "id"',
    Household: 'SELECT "id", "name" FROM "Household" ORDER BY "id"',
    HouseholdMember: 'SELECT "id", "householdId", "userId", "role" FROM "HouseholdMember" ORDER BY "id"',
    Task: 'SELECT "id", "householdId", "title", "category", "status", "priority", "repetition", "dueDate", "pointsAwarded", "pointsAwardedTo", "createdBy", "assigneeId" FROM "Task" ORDER BY "id"',
    Reward: 'SELECT "id", "householdId", "title", "description", "cost", "createdBy" FROM "Reward" ORDER BY "id"',
    HouseholdPoints: 'SELECT "id", "householdId", "userId", "points" FROM "HouseholdPoints" ORDER BY "id"',
  } as const;
  const snapshot: Record<string, unknown[]> = {};
  for (const [table, query] of Object.entries(queries)) {
    snapshot[table] = (await client.query(query)).rows;
  }
  return snapshot;
}

async function insertInvalidFixture(client: Client, scenario: string) {
  const ids = await insertConsistentFixture(client);
  if (scenario === 'owner') {
    await insertUser(client, 'user_a_second_owner');
    await insertMember(client, 'member_a_second_owner', ids.households[0], 'user_a_second_owner', 'OWNER');
  } else {
    const invalidUser = `outsider_${scenario}`;
    await insertUser(client, invalidUser);
    await insertHousehold(client, 'household_outsider');
    await insertMember(client, `member_outsider_${scenario}`, 'household_outsider', invalidUser, 'OWNER');
    if (scenario === 'task_creator') {
      await insertTask(client, 'invalid_task_creator', ids.households[0], invalidUser, ids.users[1]);
    } else if (scenario === 'task_assignee') {
      await insertTask(client, 'invalid_task_assignee', ids.households[0], ids.users[0], invalidUser);
    } else if (scenario === 'reward_creator') {
      await insertReward(client, 'invalid_reward_creator', ids.households[0], invalidUser);
    } else if (scenario === 'points_user') {
      await insertPoints(client, 'invalid_points_user', ids.households[0], invalidUser, 75);
    }
  }
}

async function expectMigrationFailureIsAtomic(database: DisposableDatabase, constraintName: string) {
  const before = await withClient(database.url, dataSnapshotForComparison);
  const result = runPrisma(['db', 'migrate', '--to', 'phase1b1-test'], database.url);
  expect(result.status, `Migration unexpectedly succeeded.\n${result.combined}`).not.toBe(0);
  expect(result.combined, `Failure did not name expected constraint ${constraintName}.\n${result.combined}`).toContain(
    constraintName,
  );

  await withClient(database.url, async (client) => {
    for (const column of ['status', 'joinedAt', 'endedAt', 'updatedAt']) {
      expect(await hasColumn(client, 'HouseholdMember', column), `partial column ${column} remained`).toBe(false);
    }
    const newConstraint = await client.query(
      `SELECT count(*)::int AS count FROM pg_constraint
       WHERE conname = ANY($1::text[])`,
      [[
        'HouseholdMember_owner_must_be_active_ca4060e3',
        'HouseholdMember_role_check_50a44636',
        'HouseholdMember_status_check_cb48dcff',
        'HouseholdPoints_householdId_userId_fkey',
        'Reward_householdId_createdBy_fkey',
        'Task_householdId_assigneeId_fkey',
        'Task_householdId_createdBy_fkey',
      ]],
    );
    expect(newConstraint.rows[0].count).toBe(0);
    const newIndexes = await client.query(
      `SELECT count(*)::int AS count FROM pg_indexes
       WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
      [[
        'HouseholdMember_one_active_owner_198734a7',
        'Reward_householdId_createdBy_idx_e5d49d58',
        'Task_householdId_assigneeId_idx_f4b676a5',
        'Task_householdId_createdBy_idx_e5d49d58',
      ]],
    );
    expect(newIndexes.rows[0].count).toBe(0);
    const previousRoleCheck = await client.query(
      `SELECT count(*)::int AS count FROM pg_constraint
       WHERE conname = 'HouseholdMember_role_check_bbc4be0d'`,
    );
    expect(previousRoleCheck.rows[0].count).toBe(1);
    expect(await dataSnapshotForComparison(client)).toEqual(before);
  });
  assertMigrationStatus(database.url, 'pending', 'pending');
}

describe('Prisma 8 migration workflow on isolated PostgreSQL', () => {
  beforeAll(async () => {
    containerRunToken = randomUUID().replaceAll('-', '');
    const containerNameSuffix = containerRunToken.slice(0, 16);
    containerName = `homeops-phase1b1-migrations-${process.pid}-${containerNameSuffix}`;
    temporaryRoot = await mkdtemp(path.join(backendDirectory, '.phase1b1-migrations-'));
    await mkdir(path.join(temporaryRoot, 'docker-config'), { recursive: true });
    temporaryMigrationDirectory = path.join(temporaryRoot, 'migrations-v8');
    const sourceMigrations = path.join(backendDirectory, 'migrations-v8');
    const sourceApp = path.join(sourceMigrations, 'app');
    const targetApp = path.join(temporaryMigrationDirectory, 'app');
    await mkdir(path.join(targetApp, 'refs'), { recursive: true });
    for (const migration of [baselineDirectory, membershipDirectory]) {
      await cp(path.join(sourceApp, migration), path.join(targetApp, migration), { recursive: true });
    }
    for (const snapshot of [baselineSnapshotDirectory, membershipSnapshotDirectory]) {
      await cp(
        path.join(sourceMigrations, 'snapshots', snapshot),
        path.join(temporaryMigrationDirectory, 'snapshots', snapshot),
        { recursive: true },
      );
    }
    await writeFile(
      path.join(targetApp, 'refs', 'phase1a-test.json'),
      JSON.stringify({ formatVersion: 1, hash: baselineHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'phase1b1-test.json'),
      JSON.stringify({ formatVersion: 1, hash: membershipHash, invariants: [] }, null, 2),
    );

    temporaryConfigPath = path.join(temporaryRoot, 'prisma.migration-test.config.ts');
    const contractPath = path.join(backendDirectory, 'src', 'prisma', 'contract.prisma');
    await writeFile(
      temporaryConfigPath,
      `import { definePrismaConfig } from 'prisma/config';\n` +
        `import { defineConfig as ormConfig } from '@prisma/orm-postgres/config';\n` +
        `export default definePrismaConfig({ orm: ormConfig({\n` +
        `  contract: ${JSON.stringify(contractPath)},\n` +
        `  migrations: { dir: ${JSON.stringify(temporaryMigrationDirectory)} },\n` +
        `  db: { connection: process.env.DATABASE_URL! },\n` +
        `}) });\n`,
    );

    containerCreationAttempted = true;
    try {
      runDocker([
        'run',
        '--rm',
        '-d',
        '--name',
        containerName,
        '--label',
        `homeops.test.run=${containerRunToken}`,
        '-e',
        `POSTGRES_USER=${postgresUser}`,
        '-e',
        `POSTGRES_PASSWORD=${postgresPassword}`,
        '-e',
        'POSTGRES_DB=postgres',
        '-p',
        '127.0.0.1::5432',
        postgresImage,
      ], 120_000);
    } catch (error) {
      try {
        await removeOwnedContainer();
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Docker startup failed and the test container cleanup also failed.');
      }
      throw error;
    }
    const portText = runDocker(['port', containerName, '5432/tcp']);
    const portMatch = portText.match(/127\.0\.0\.1:(\d+)/);
    if (!portMatch) throw new Error(`Could not determine isolated PostgreSQL host port: ${portText}`);
    databasePort = Number(portMatch[1]);
    await waitForPostgres();
  }, 180_000);

  afterAll(async () => {
    const errors: string[] = [];
    for (const name of liveDatabases) {
      try {
        await dropDatabase(name);
      } catch (error) {
        errors.push(`Could not remove disposable database ${name}: ${String(error)}`);
      }
    }
    if (containerCreationAttempted) {
      try {
        await removeOwnedContainer();
      } catch (error) {
        errors.push(`Could not remove disposable PostgreSQL container ${containerName}: ${String(error)}`);
      }
    }
    if (temporaryRoot) await rm(temporaryRoot, { recursive: true, force: true });
    if (errors.length > 0) throw new Error(errors.join('\n'));
  }, 60_000);

  it('initializes an empty database through Phase 1A and Phase 1B.1 and verifies the final schema', async () => {
    const database = await createDatabase();
    try {
      const empty = await withClient(database.url, async (client) =>
        client.query("SELECT to_regclass('public.\"Household\"') AS household"),
      );
      expect(empty.rows[0].household).toBeNull();
      const baseline = runPrisma(['db', 'migrate', '--to', 'phase1a-test'], database.url);
      expectPrismaSuccess(baseline, 'Applying Phase 1A baseline to an empty database');
      const baselineState = parseStatus(
        runPrisma(['migration', 'status', '--to', 'phase1a-test', '--json'], database.url),
      );
      expect(baselineState.state).toBe('up-to-date');
      await applyMembershipMigration(database.url);
      await withClient(database.url, expectMembershipSchema);
    } finally {
      await dropDatabase(database.name);
    }
  });

  it('upgrades a consistent legacy fixture without changing rows, IDs, relationships, or point balances', async () => {
    const database = await createDatabase();
    try {
      await applyBaseline(database.url);
      let before: Record<string, unknown[]>;
      let ids: FixtureIds;
      await withClient(database.url, async (client) => {
        ids = await insertConsistentFixture(client);
        before = await dataSnapshotForComparison(client);
      });
      await applyMembershipMigration(database.url);
      await withClient(database.url, async (client) => {
        expect(await dataSnapshotForComparison(client)).toEqual(before!);
        const memberships = await client.query(
          `SELECT "id", "householdId", "userId", "status", "joinedAt", "endedAt", "updatedAt"
           FROM "HouseholdMember" ORDER BY "id"`,
        );
        expect(memberships.rows).toHaveLength(ids!.memberships.length);
        for (const member of memberships.rows) {
          expect(member.status).toBe('ACTIVE');
          expect(member.joinedAt).toBeNull();
          expect(member.endedAt).toBeNull();
          expect(member.updatedAt).toBeInstanceOf(Date);
        }
        const points = await client.query(
          'SELECT "id", "points" FROM "HouseholdPoints" ORDER BY "id"',
        );
        expect(points.rows).toEqual([
          { id: 'points_a_member', points: 80 },
          { id: 'points_a_owner', points: 125 },
          { id: 'points_b_member', points: 90 },
          { id: 'points_b_owner', points: 35 },
        ]);
        await expectMembershipSchema(client);
      });
    } finally {
      await dropDatabase(database.name);
    }
  });

  const invalidScenarios = [
    ['two active owners', 'owner', 'HouseholdMember_one_active_owner_198734a7'],
    ['cross-household task creator', 'task_creator', 'Task_householdId_createdBy_fkey'],
    ['cross-household task assignee', 'task_assignee', 'Task_householdId_assigneeId_fkey'],
    ['cross-household reward creator', 'reward_creator', 'Reward_householdId_createdBy_fkey'],
    ['cross-household points account', 'points_user', 'HouseholdPoints_householdId_userId_fkey'],
  ] as const;

  it.each(invalidScenarios)(
    'rejects %s and rolls back every Phase 1B.1 operation',
    async (_label, scenario, expectedConstraint) => {
      const database = await createDatabase();
      try {
        await applyBaseline(database.url);
        await withClient(database.url, (client) => insertInvalidFixture(client, scenario));
        await expectMigrationFailureIsAtomic(database, expectedConstraint);
      } finally {
        await dropDatabase(database.name);
      }
    },
  );
});
