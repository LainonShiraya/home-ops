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
const tasksPointsDirectory = '20261228T1103_tasks_points';
const nonnegativePointsDirectory = '20261228T1121_prevent_negative_points';
const rewardsDirectory = '20261228T1217_rewards_redemptions';
const authHouseholdsDirectory = '20261228T1306_auth_households';
const taskEnhancementsDirectory = '20261229T1119_task_multi_assignments';
const taskDueDateDirectory = '20261229T1205_task_due_date_time';
const taskCreatedAtDirectory = '20261229T1221_task_creation_time';
const taskRecurrenceDirectory = '20261230T1135_recurring_task_series';
const taskChecklistsDirectory = '20261230T1332_task_checklists';
const taskSeriesChecklistTemplateDirectory = '20261230T1350_task_series_checklist_template';
const pushNotificationsDirectory = '20261230T1702_push_notifications';
const inAppNotificationsDirectory = '20261230T1845_in_app_notifications';
const baselineHash = '234168c43301156ca3e99767672ab4bff1b9bf7f587c47efeaa29e90b3bd1f13';
const membershipHash = 'c162919caface7f58cbedf4802ab1e0878ef6b45f459bc1ee44b4063befdbd49';
const tasksPointsHash = '229dacd6ebacfc7e2fe69856f9935fa43753278047ce51858a6c32124b62ca5e';
const finalHash = 'c389e6008430feb4aea75d7f6fc921dc9afc6fc3529d1751a88dcc75f5c60740';
const rewardsHash = '5aab00173af2e30483f7ce90e06260583395cac3dc78f6dcccac70638b055f40';
const authHouseholdsHash = '1a437fbe7f7c4e4d301f3696b0559008aa6de1668c20ef893a5ae679224db1ce';
const taskEnhancementsHash = '4f067e6ad0fa9a6abeb53ac7b44e82c7c57465a4e750ecdf27d45de70a356414';
const taskDueDateHash = '80e5050ca10f67c4c4804fa78071106d86f8111812ed7725caede5223ca531ff';
const taskCreatedAtHash = '8ffdbc4e732970ca0948dd368bda5a0df281661e1e78f005fd406f749292568b';
const taskRecurrenceHash = '964498e6f7ebb2a44c936a2093d574ca523e92b9d0adca9a654eea70e02ea1aa';
const taskChecklistsHash = '5b4d6f462286495337cdc1f72f4cacd47fd31b7ff283099fb9f698fd4c2d54cf';
const taskSeriesChecklistTemplateHash = 'ed818fe38e6f6e42062ef388fadccbbf7735c53f061ae94dc7f69f26ba2c08e5';
const pushNotificationsHash = '4e76bfc4a2ca07be666431be18c76b697bbe8c12ac019bfe45bb3e0cdef7932e';
const inAppNotificationsHash = 'a195105bc8c41565414f468460ce70b2f0c0d35dfc76ff81fc95749d4b06cd0c';
const baselineSnapshotDirectory = baselineHash;
const membershipSnapshotDirectory = membershipHash;
const tasksPointsSnapshotDirectory = tasksPointsHash;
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

async function applyTasksPointsMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'phase1b2-schema-test'], url);
  expectPrismaSuccess(result, 'Applying Phase 1B.2 task and points schema migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'phase1b2-schema-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  const migration = status.migrations?.find((item) => item.dirName === tasksPointsDirectory);
  expect(migration?.status).toBe('applied');
}

async function applyFinalPointsMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'phase1b2-test'], url);
  expectPrismaSuccess(result, 'Applying Phase 1B.2 nonnegative-balance migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'phase1b2-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === nonnegativePointsDirectory)?.status).toBe('applied');
}

async function applyRewardsMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'phase1b3-test'], url);
  expectPrismaSuccess(result, 'Applying Phase 1B.3 rewards migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'phase1b3-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === rewardsDirectory)?.status).toBe('applied');
}

async function applyAuthHouseholdsMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'phase1c-test'], url);
  expectPrismaSuccess(result, 'Applying Phase 1C auth and household migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'phase1c-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === authHouseholdsDirectory)?.status).toBe('applied');
}

async function applyTaskEnhancementsMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'task-enhancements-test'], url);
  expectPrismaSuccess(result, 'Applying multi-assignee task migration and historical backfill');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'task-enhancements-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === taskEnhancementsDirectory)?.status).toBe('applied');
}

async function applyTaskDueDateMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'task-due-date-test'], url);
  expectPrismaSuccess(result, 'Applying optional local date and time migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'task-due-date-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === taskDueDateDirectory)?.status).toBe('applied');
}

async function applyTaskCreatedAtMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'task-created-at-test'], url);
  expectPrismaSuccess(result, 'Applying optional task creation timestamp migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'task-created-at-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === taskCreatedAtDirectory)?.status).toBe('applied');
}

async function applyTaskRecurrenceMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'task-recurrence-test'], url);
  expectPrismaSuccess(result, 'Applying recurring task series migration and legacy backfill');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'task-recurrence-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === taskRecurrenceDirectory)?.status).toBe('applied');
}

async function applyTaskChecklistsMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'task-checklists-test'], url);
  expectPrismaSuccess(result, 'Applying task checklist migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'task-checklists-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === taskChecklistsDirectory)?.status).toBe('applied');
}

async function applyTaskSeriesChecklistTemplateMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'task-series-checklist-template-test'], url);
  expectPrismaSuccess(result, 'Applying task series template snapshot migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'task-series-checklist-template-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === taskSeriesChecklistTemplateDirectory)?.status).toBe('applied');
}

async function applyPushNotificationsMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'push-notifications-test'], url);
  expectPrismaSuccess(result, 'Applying additive Web Push data migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'push-notifications-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === pushNotificationsDirectory)?.status).toBe('applied');
}

async function applyInAppNotificationsMigration(url: string) {
  const result = runPrisma(['db', 'migrate', '--to', 'in-app-notifications-test'], url);
  expectPrismaSuccess(result, 'Applying additive in-app notifications migration');
  const status = parseStatus(runPrisma(['migration', 'status', '--to', 'in-app-notifications-test', '--json'], url));
  expect(status.state).toBe('up-to-date');
  expect(status.migrations?.find((item) => item.dirName === inAppNotificationsDirectory)?.status).toBe('applied');
}

async function expectInAppNotificationSchema(client: Client) {
  const table = await client.query(
    `SELECT column_name, is_nullable FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'Notification'`,
  );
  expect(new Set(table.rows.map((row) => row.column_name))).toEqual(new Set([
    'id', 'eventKey', 'category', 'recipientUserId', 'householdId', 'title', 'message', 'navigationPath', 'createdAt', 'readAt', 'deletedAt',
  ]));
  const constraints = await client.query(
    `SELECT conname FROM pg_constraint WHERE conrelid = 'public."Notification"'::regclass ORDER BY conname`,
  );
  expect(constraints.rows.map((row) => row.conname)).toEqual(expect.arrayContaining([
    'Notification_category_valid_5b953e69', 'Notification_eventKey_key', 'Notification_householdId_fkey',
    'Notification_navigation_safe_a37d1bf4', 'Notification_recipientUserId_fkey',
  ]));
  const indexes = await client.query(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'Notification'`);
  expect(indexes.rows.map((row) => row.indexname)).toEqual(expect.arrayContaining([
    'Notification_user_house_created_077bd406', 'Notification_user_house_read_2c2ee95e',
  ]));
  const rows = await client.query('SELECT count(*)::int AS count FROM "Notification"');
  expect(rows.rows[0].count).toBe(0);
}

async function expectPushNotificationSchema(client: Client) {
  const tables = await client.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
     AND table_name IN ('PushSubscription', 'PushNotificationPreference', 'PushNotificationOutbox', 'PushNotificationDelivery') ORDER BY table_name`,
  );
  expect(tables.rows.map((row) => row.table_name)).toEqual([
    'PushNotificationDelivery', 'PushNotificationOutbox', 'PushNotificationPreference', 'PushSubscription',
  ]);
  const endpointUnique = await client.query(
    `SELECT count(*)::int AS count FROM pg_indexes WHERE schemaname = 'public'
       AND tablename = 'PushSubscription' AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND indexdef LIKE '%endpoint%'`,
  );
  expect(endpointUnique.rows[0].count).toBe(1);
  const deliveryUnique = await client.query(
    `SELECT count(*)::int AS count FROM pg_indexes WHERE schemaname = 'public'
       AND tablename = 'PushNotificationDelivery' AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND indexdef LIKE '%outboxId%subscriptionId%'`,
  );
  expect(deliveryUnique.rows[0].count).toBe(1);
  const defaults = await client.query(
    `SELECT column_name, column_default FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'PushNotificationPreference' AND column_name IN ('enabled', 'taskAssigned', 'taskCompleted', 'rewardRedeemed', 'rewardApproved', 'rewardRejected')`,
  );
  expect(defaults.rows).toHaveLength(6);
  expect(defaults.rows.every((row) => row.column_default === 'false')).toBe(true);
  const rows = await client.query(
    `SELECT (SELECT count(*)::int FROM "PushSubscription") AS subscriptions,
            (SELECT count(*)::int FROM "PushNotificationPreference") AS preferences,
            (SELECT count(*)::int FROM "PushNotificationOutbox") AS outbox,
            (SELECT count(*)::int FROM "PushNotificationDelivery") AS deliveries`,
  );
  expect(rows.rows[0]).toEqual({ subscriptions: 0, preferences: 0, outbox: 0, deliveries: 0 });
}

async function expectTaskSeriesSchema(client: Client) {
  const tables = await client.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
     AND table_name = 'TaskSeries'`,
  );
  expect(tables.rows).toHaveLength(1);
  const indexes = await client.query(
    `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'
       AND tablename = 'Task' AND indexdef LIKE '%seriesId%occurrenceDate%'`,
  );
  expect(indexes.rows).toHaveLength(1);
  expect(indexes.rows[0].indexdef).toContain('UNIQUE');
  const check = await client.query(
    `SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint
     WHERE conrelid = 'public."TaskSeries"'::regclass AND conname LIKE 'TaskSeries_interval_valid%'`,
  );
  expect(check.rows).toHaveLength(1);
  expect(check.rows[0].definition).toContain('interval');
  const template = await client.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public'
     AND table_name = 'TaskSeries' AND column_name = ANY($1::text[])`,
    [['templateDescription', 'templateSnapshot']],
  );
  expect(template.rows.map((row) => row.column_name).sort()).toEqual(['templateDescription', 'templateSnapshot'].sort());
}

async function expectTaskDueDateSchema(client: Client) {
  const fields = await client.query(
    `SELECT table_name, column_name, data_type, is_nullable, column_default
     FROM information_schema.columns WHERE table_schema = 'public'
       AND ((table_name = 'Task' AND column_name = ANY($1::text[])) OR (table_name = 'Household' AND column_name = 'timeZone'))`,
    [['dueDate', 'dueTime', 'createdAt']],
  );
  const byName = new Map(fields.rows.map((field) => [`${field.table_name}.${field.column_name}`, field]));
  expect(byName.get('Task.dueDate')).toMatchObject({ data_type: 'date', is_nullable: 'YES' });
  expect(byName.get('Task.dueTime')).toMatchObject({ data_type: 'time without time zone', is_nullable: 'YES' });
  expect(byName.get('Household.timeZone')).toMatchObject({ data_type: 'text', is_nullable: 'NO', column_default: "'Europe/Warsaw'::text" });
  expect(byName.get('Task.createdAt')).toMatchObject({ data_type: 'timestamp with time zone', is_nullable: 'YES', column_default: null });
}

async function expectTaskChecklistSchema(client: Client) {
  const fields = await client.query(
    `SELECT column_name, is_nullable FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'TaskChecklistItem' ORDER BY ordinal_position`,
  );
  expect(fields.rows.map((row) => row.column_name).sort()).toEqual([
    'id', 'householdId', 'taskId', 'content', 'completed', 'position', 'createdAt', 'completedBy', 'completedAt',
  ].sort());
  const constraints = await client.query(
    `SELECT conname FROM pg_constraint WHERE conrelid = 'public."TaskChecklistItem"'::regclass ORDER BY conname`,
  );
  expect(constraints.rows.map((row) => row.conname)).toEqual(expect.arrayContaining([
    expect.stringContaining('TaskChecklistItem_completion_consistent'),
    expect.stringContaining('TaskChecklistItem_content_length'),
    expect.stringContaining('TaskChecklistItem_position_nonnegative'),
    'TaskChecklistItem_householdId_taskId_position_key',
  ]));
}

async function expectAuthHouseholdsSchema(client: Client) {
  const tables = await client.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
     AND table_name = ANY($1::text[])`,
    [['HouseholdInvitation', 'UserSettings']],
  );
  expect(tables.rows.map((row) => row.table_name).sort()).toEqual(['HouseholdInvitation', 'UserSettings']);
  const clerkId = await client.query(
    `SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public'
     AND table_name = 'User' AND column_name = 'clerkId'`,
  );
  expect(clerkId.rows).toEqual([{ is_nullable: 'YES' }]);
  const invitationIndexes = await client.query(
    `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'HouseholdInvitation'`,
  );
  expect(invitationIndexes.rows.some((row) => String(row.indexdef).includes('UNIQUE') && String(row.indexdef).includes('status'))).toBe(true);
  const invitationForeignKeys = await client.query(
    `SELECT count(*)::int AS count FROM pg_constraint WHERE contype = 'f'
     AND conrelid = 'public."HouseholdInvitation"'::regclass`,
  );
  expect(invitationForeignKeys.rows[0].count).toBe(3);
  const settingsUnique = await client.query(
    `SELECT count(*)::int AS count FROM pg_indexes WHERE schemaname = 'public'
     AND tablename = 'UserSettings' AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND indexdef LIKE '%userId%'`,
  );
  expect(settingsUnique.rows[0].count).toBe(1);
}

async function expectTasksPointsSchema(client: Client) {
  const tables = await client.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [['TaskCompletion', 'PointsTransaction']],
  );
  expect(tables.rows.map((row) => row.table_name).sort()).toEqual(['PointsTransaction', 'TaskCompletion']);
  const taskForeignKey = await client.query(
    `SELECT conname, pg_get_constraintdef(oid) AS definition
     FROM pg_constraint WHERE conrelid = 'public."Task"'::regclass
       AND conname = 'Task_householdId_pointsAwardedTo_fkey'`,
  );
  expect(taskForeignKey.rows).toHaveLength(1);
  expect(taskForeignKey.rows[0].definition).toContain('"HouseholdMember"');
  expect(taskForeignKey.rows[0].definition).toContain('RESTRICT');
  const constraints = await client.query(
    `SELECT conname FROM pg_constraint WHERE conrelid IN (
       'public."TaskCompletion"'::regclass, 'public."PointsTransaction"'::regclass
     )`,
  );
  const names = new Set(constraints.rows.map((row) => row.conname));
  for (const name of [
    'TaskCompletion_reopen_fields_consistent_981c23a5',
    'PointsTransaction_amount_matches_type_574de472',
    'PointsTransaction_householdId_taskCompletionId_fkey',
    'PointsTransaction_householdId_userId_fkey',
  ]) expect(names.has(name), `missing Phase 1B.2 constraint ${name}`).toBe(true);
  const balanceCheck = await client.query(
    `SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint
     WHERE conrelid = 'public."HouseholdPoints"'::regclass
       AND conname = 'HouseholdPoints_points_nonnegative_2f2703ae'`,
  );
  expect(balanceCheck.rows).toHaveLength(1);
  expect(balanceCheck.rows[0].definition).toContain('points >= 0');
  const recipientIndex = await client.query(
    `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'
       AND indexname = 'TaskCompletion_one_open_completion_bd018934'`,
  );
  expect(recipientIndex.rows).toHaveLength(1);
  expect(recipientIndex.rows[0].indexdef).toContain('UNIQUE');
  expect(recipientIndex.rows[0].indexdef).toContain('reopenedAt');
}

async function expectRewardsSchema(client: Client) {
  const table = await client.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'RewardRedemption'`,
  );
  expect(table.rows).toHaveLength(1);
  const archivedAt = await client.query(
    `SELECT is_nullable, column_default FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'Reward' AND column_name = 'archivedAt'`,
  );
  expect(archivedAt.rows).toEqual([{ is_nullable: 'YES', column_default: null }]);
  const constraints = await client.query(
    `SELECT conname, contype FROM pg_constraint
     WHERE conrelid IN ('public."Reward"'::regclass, 'public."RewardRedemption"'::regclass,
                        'public."PointsTransaction"'::regclass)`,
  );
  const names = new Map(constraints.rows.map((row) => [row.conname, row.contype]));
  for (const [name, type] of [
    ['Reward_cost_nonnegative_f4fe5b8d', 'c'],
    ['RewardRedemption_cost_nonnegative_f3644a02', 'c'],
    ['RewardRedemption_processed_fields_consistent_e943fa6e', 'c'],
    ['PointsTransaction_source_matches_type_9b06f0fe', 'c'],
    ['PointsTransaction_householdId_rewardRedemptionId_fkey', 'f'],
    ['Reward_createdBy_fkey', 'f'],
    ['Reward_householdId_createdBy_fkey', 'f'],
    ['RewardRedemption_householdId_fkey', 'f'],
    ['RewardRedemption_householdId_requestedBy_fkey', 'f'],
    ['RewardRedemption_householdId_processedBy_fkey', 'f'],
    ['RewardRedemption_householdId_rewardId_fkey', 'f'],
  ] as const) expect(names.get(name), `missing reward constraint ${name}`).toBe(type);
  const amountCheck = await client.query(
    `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
     WHERE conrelid = 'public."PointsTransaction"'::regclass
       AND conname = 'PointsTransaction_amount_matches_type_574de472'`,
  );
  expect(amountCheck.rows).toHaveLength(1);
  expect(amountCheck.rows[0].definition).toContain('REWARD_REDEMPTION');
  const idempotencyConstraint = await client.query(
    `SELECT contype FROM pg_constraint
     WHERE conrelid = 'public."RewardRedemption"'::regclass
       AND conname = 'RewardRedemption_householdId_idempotencyKey_key'`,
  );
  expect(idempotencyConstraint.rows).toEqual([{ contype: 'u' }]);
  const indexes = await client.query(
    `SELECT indexname, indexdef FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
    [[
      'RewardRedemption_householdId_requestedAt_idx_5af6ae2e',
      'RewardRedemption_householdId_requestedBy_status_idx_960f3b41',
      'PointsTransaction_householdId_rewardRedemptionId_idx_aee4a225',
    ]],
  );
  expect(indexes.rows).toHaveLength(3);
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
    Task: `SELECT "id", "householdId", "title", "category", "status", "priority", "repetition",
      to_char(CASE WHEN pg_typeof("dueDate")::text = 'date' THEN "dueDate"::timestamp
        ELSE "dueDate"::timestamptz AT TIME ZONE 'Europe/Warsaw' END, 'YYYY-MM-DD') AS "dueDate",
      "pointsAwarded", "pointsAwardedTo", "createdBy", "assigneeId" FROM "Task" ORDER BY "id"`,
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
    await cp(path.join(sourceApp, tasksPointsDirectory), path.join(targetApp, tasksPointsDirectory), { recursive: true });
    await cp(path.join(sourceApp, nonnegativePointsDirectory), path.join(targetApp, nonnegativePointsDirectory), { recursive: true });
    await cp(path.join(sourceApp, rewardsDirectory), path.join(targetApp, rewardsDirectory), { recursive: true });
    await cp(path.join(sourceApp, authHouseholdsDirectory), path.join(targetApp, authHouseholdsDirectory), { recursive: true });
    await cp(path.join(sourceApp, taskEnhancementsDirectory), path.join(targetApp, taskEnhancementsDirectory), { recursive: true });
    await cp(path.join(sourceApp, taskDueDateDirectory), path.join(targetApp, taskDueDateDirectory), { recursive: true });
    await cp(path.join(sourceApp, taskCreatedAtDirectory), path.join(targetApp, taskCreatedAtDirectory), { recursive: true });
    await cp(path.join(sourceApp, taskRecurrenceDirectory), path.join(targetApp, taskRecurrenceDirectory), { recursive: true });
    await cp(path.join(sourceApp, taskChecklistsDirectory), path.join(targetApp, taskChecklistsDirectory), { recursive: true });
    await cp(path.join(sourceApp, taskSeriesChecklistTemplateDirectory), path.join(targetApp, taskSeriesChecklistTemplateDirectory), { recursive: true });
    await cp(path.join(sourceApp, pushNotificationsDirectory), path.join(targetApp, pushNotificationsDirectory), { recursive: true });
    await cp(path.join(sourceApp, inAppNotificationsDirectory), path.join(targetApp, inAppNotificationsDirectory), { recursive: true });
    for (const snapshot of [baselineSnapshotDirectory, membershipSnapshotDirectory, tasksPointsSnapshotDirectory, finalHash, rewardsHash, authHouseholdsHash, taskEnhancementsHash, taskDueDateHash, taskCreatedAtHash, taskRecurrenceHash, taskChecklistsHash, taskSeriesChecklistTemplateHash, pushNotificationsHash, inAppNotificationsHash]) {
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
    await writeFile(
      path.join(targetApp, 'refs', 'phase1b2-schema-test.json'),
      JSON.stringify({ formatVersion: 1, hash: tasksPointsHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'phase1b2-test.json'),
      JSON.stringify({ formatVersion: 1, hash: finalHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'phase1b3-test.json'),
      JSON.stringify({ formatVersion: 1, hash: rewardsHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'phase1c-test.json'),
      JSON.stringify({ formatVersion: 1, hash: authHouseholdsHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'task-enhancements-test.json'),
      JSON.stringify({ formatVersion: 1, hash: taskEnhancementsHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'task-due-date-test.json'),
      JSON.stringify({ formatVersion: 1, hash: taskDueDateHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'task-created-at-test.json'),
      JSON.stringify({ formatVersion: 1, hash: taskCreatedAtHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'task-recurrence-test.json'),
      JSON.stringify({ formatVersion: 1, hash: taskRecurrenceHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'task-checklists-test.json'),
      JSON.stringify({ formatVersion: 1, hash: taskChecklistsHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'task-series-checklist-template-test.json'),
      JSON.stringify({ formatVersion: 1, hash: taskSeriesChecklistTemplateHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'push-notifications-test.json'),
      JSON.stringify({ formatVersion: 1, hash: pushNotificationsHash, invariants: [] }, null, 2),
    );
    await writeFile(
      path.join(targetApp, 'refs', 'in-app-notifications-test.json'),
      JSON.stringify({ formatVersion: 1, hash: inAppNotificationsHash, invariants: [] }, null, 2),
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

  it('initializes an empty database through Phase 1A, Phases 1B.1–1B.3, and Phase 1C and verifies the final schema', async () => {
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
      await applyTasksPointsMigration(database.url);
      await applyFinalPointsMigration(database.url);
      await applyRewardsMigration(database.url);
      await applyAuthHouseholdsMigration(database.url);
      await applyTaskEnhancementsMigration(database.url);
      await applyTaskDueDateMigration(database.url);
      await applyTaskCreatedAtMigration(database.url);
      await applyTaskRecurrenceMigration(database.url);
      await applyTaskChecklistsMigration(database.url);
      await applyTaskSeriesChecklistTemplateMigration(database.url);
      await applyPushNotificationsMigration(database.url);
      await applyInAppNotificationsMigration(database.url);
      await withClient(database.url, async (client) => {
        await expectMembershipSchema(client);
        await expectTasksPointsSchema(client);
        await expectRewardsSchema(client);
        await expectAuthHouseholdsSchema(client);
        await expectTaskDueDateSchema(client);
        await expectTaskSeriesSchema(client);
        await expectTaskChecklistSchema(client);
        await expectPushNotificationSchema(client);
        await expectInAppNotificationSchema(client);
        const checklistCount = await client.query('SELECT count(*)::int AS count FROM "TaskChecklistItem"');
      expect(checklistCount.rows[0].count).toBe(0);
      });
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
        await client.query('UPDATE "Task" SET "dueDate" = $1 WHERE "id" = $2', ['2027-01-15T23:30:00Z', ids.tasks[0]]);
        await client.query('UPDATE "Task" SET "repetition" = \'MONTHLY\' WHERE "id" = $1', [ids.tasks[0]]);
        before = await dataSnapshotForComparison(client);
      });
      await applyMembershipMigration(database.url);
      await applyTasksPointsMigration(database.url);
      await applyFinalPointsMigration(database.url);
      await applyRewardsMigration(database.url);
      await applyAuthHouseholdsMigration(database.url);
      await applyTaskEnhancementsMigration(database.url);
      await applyTaskDueDateMigration(database.url);
      await applyTaskCreatedAtMigration(database.url);
      await applyTaskRecurrenceMigration(database.url);
      await applyTaskChecklistsMigration(database.url);
      await withClient(database.url, async (client) => {
        await client.query(
          `INSERT INTO "TaskChecklistItem" ("id", "householdId", "taskId", "content", "completed", "position", "completedBy", "completedAt")
           VALUES ('legacy_check_a', $1, $2, 'Legacy item one', true, 0, $3, now()),
                  ('legacy_check_b', $1, $2, 'Legacy item two', false, 1, NULL, NULL)`,
          [ids!.households[0], ids!.tasks[0], ids!.users[1]],
        );
        await client.query('UPDATE "Task" SET "description" = $1 WHERE "id" = $2', ['Legacy note\nwith two lines', ids!.tasks[0]]);
      });
      await applyTaskSeriesChecklistTemplateMigration(database.url);
      await applyPushNotificationsMigration(database.url);
      await applyInAppNotificationsMigration(database.url);
      await withClient(database.url, async (client) => {
        expect(await dataSnapshotForComparison(client)).toEqual(before!);
        await expectTaskDueDateSchema(client);
        await expectTaskSeriesSchema(client);
        await expectTaskChecklistSchema(client);
        await expectPushNotificationSchema(client);
        await expectInAppNotificationSchema(client);
        const checklistCount = await client.query('SELECT count(*)::int AS count FROM "TaskChecklistItem"');
        expect(checklistCount.rows[0].count).toBe(2);
        const template = await client.query('SELECT s."templateDescription", s."templateSnapshot" FROM "TaskSeries" s WHERE s."templateTaskId" = $1', [ids!.tasks[0]]);
        expect(template.rows).toEqual([{ templateDescription: 'Legacy note\nwith two lines', templateSnapshot: true }]);
        const templateItems = await client.query('SELECT count(*)::int AS count FROM "TaskSeriesChecklistItem"');
        expect(templateItems.rows[0].count).toBe(2);
        const checklistState = await client.query('SELECT "id", "content", "completed", "position" FROM "TaskChecklistItem" WHERE "taskId" = $1 ORDER BY "position"', [ids!.tasks[0]]);
        expect(checklistState.rows).toEqual([
          { id: 'legacy_check_a', content: 'Legacy item one', completed: true, position: 0 },
          { id: 'legacy_check_b', content: 'Legacy item two', completed: false, position: 1 },
        ]);
        const savedTemplateItems = await client.query('SELECT "id", "content", "position" FROM "TaskSeriesChecklistItem" ORDER BY "position"');
        expect(savedTemplateItems.rows).toEqual([
          { id: 'series-checklist:legacy_check_a', content: 'Legacy item one', position: 0 },
          { id: 'series-checklist:legacy_check_b', content: 'Legacy item two', position: 1 },
        ]);
        const backfilled = await client.query(
          `SELECT t."seriesId", to_char(t."occurrenceDate", 'YYYY-MM-DD') AS "occurrenceDate",
             s."frequency", s."interval", s."mode", to_char(s."anchorDate", 'YYYY-MM-DD') AS "anchorDate", s."anchorDay"
           FROM "Task" t JOIN "TaskSeries" s ON s."id" = t."seriesId" WHERE t."id" = $1`,
          [ids!.tasks[0]],
        );
        expect(backfilled.rows).toEqual([{
          seriesId: expect.any(String),
          occurrenceDate: '2027-01-16',
          frequency: 'MONTHLY',
          interval: 1,
          mode: 'FIXED_SCHEDULE',
          anchorDate: '2027-01-16',
          anchorDay: 16,
        }]);
        const dueDate = await client.query('SELECT to_char("dueDate", \'YYYY-MM-DD\') AS "dueDate", "dueTime" FROM "Task" WHERE "id" = $1', [ids!.tasks[0]]);
        expect(dueDate.rows[0]).toEqual({ dueDate: '2027-01-16', dueTime: null });
        const createdAt = await client.query('SELECT count(*)::int AS count FROM "Task" WHERE "createdAt" IS NOT NULL');
        expect(createdAt.rows[0].count).toBe(0);
        const householdZones = await client.query('SELECT DISTINCT "timeZone" FROM "Household"');
        expect(householdZones.rows).toEqual([{ timeZone: 'Europe/Warsaw' }]);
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
        await expectTasksPointsSchema(client);
        await expectRewardsSchema(client);
      });
    } finally {
      await dropDatabase(database.name);
    }
  });

  it('preserves existing task ledger rows and balances while extending PointsTransaction for rewards', async () => {
    const database = await createDatabase();
    try {
      await applyBaseline(database.url);
      let ids: FixtureIds;
      await withClient(database.url, async (client) => {
        ids = await insertConsistentFixture(client);
      });
      await applyMembershipMigration(database.url);
      await applyTasksPointsMigration(database.url);
      await applyFinalPointsMigration(database.url);
      await withClient(database.url, async (client) => {
        const householdId = ids!.households[0];
        const taskId = ids!.tasks[0];
        const assigneeId = ids!.users[1];
        const key = 'cd44b5de-d227-4e84-9cbd-1eb3cfdfe98e';
        await client.query('UPDATE "Task" SET "status" = \'COMPLETED\' WHERE "id" = $1', [taskId]);
        await client.query(
          `INSERT INTO "TaskCompletion" ("id", "householdId", "taskId", "completedBy", "awardedTo",
             "pointsAwarded", "idempotencyKey") VALUES ('completion_before_rewards', $1, $2, $3, $3, 10, $4)`,
          [householdId, taskId, assigneeId, key],
        );
        await client.query(
          `INSERT INTO "PointsTransaction" ("id", "householdId", "userId", "taskCompletionId", "amount",
             "type", "idempotencyKey") VALUES ('transaction_before_rewards', $1, $2,
             'completion_before_rewards', 10, 'TASK_COMPLETION', $3)`,
          [householdId, assigneeId, key],
        );
        await client.query('UPDATE "Task" SET "status" = \'COMPLETED\' WHERE "id" = $1', [ids!.tasks[1]]);
        await client.query(
          `INSERT INTO "TaskCompletion" ("id", "householdId", "taskId", "completedBy", "awardedTo",
             "pointsAwarded", "idempotencyKey") VALUES ('completion_without_ledger', $1, $2, $3, $3, 7,
             'ed8839be-719f-4d19-907a-dc408bb146e3')`,
          [ids!.households[1], ids!.tasks[1], ids!.users[3]],
        );
        await client.query(
          'UPDATE "HouseholdPoints" SET "points" = "points" + 10 WHERE "householdId" = $1 AND "userId" = $2',
          [householdId, assigneeId],
        );
      });
      await applyRewardsMigration(database.url);
      await applyAuthHouseholdsMigration(database.url);
      await applyTaskEnhancementsMigration(database.url);
      await applyTaskDueDateMigration(database.url);
      await applyTaskCreatedAtMigration(database.url);
      await withClient(database.url, async (client) => {
        await expectRewardsSchema(client);
        const ledger = await client.query(
          `SELECT "id", "amount", "type", "taskCompletionId", "rewardRedemptionId"
           FROM "PointsTransaction" WHERE "id" = 'transaction_before_rewards'`,
        );
        expect(ledger.rows).toEqual([{
          id: 'transaction_before_rewards',
          amount: 10,
          type: 'TASK_COMPLETION',
          taskCompletionId: 'completion_before_rewards',
          rewardRedemptionId: null,
        }]);
        const points = await client.query(
          'SELECT "points" FROM "HouseholdPoints" WHERE "id" = $1',
          ['points_a_member'],
        );
        expect(points.rows[0].points).toBe(90);
        const assignments = await client.query(
          'SELECT "householdId", "taskId", "userId", "position" FROM "TaskAssignment" WHERE "taskId" = $1',
          ['task_a'],
        );
        expect(assignments.rows).toEqual([{ householdId: 'household_a', taskId: 'task_a', userId: 'user_a_member', position: 0 }]);
        const historicalAwards = await client.query(
          'SELECT "taskCompletionId", "userId", "pointsAwarded", "position" FROM "TaskCompletionAward" WHERE "taskCompletionId" = $1',
          ['completion_before_rewards'],
        );
        expect(historicalAwards.rows).toEqual([{
          taskCompletionId: 'completion_before_rewards',
          userId: 'user_a_member',
          pointsAwarded: 10,
          position: 0,
        }]);
        const ambiguousAward = await client.query(
          'SELECT count(*)::int AS count FROM "TaskCompletionAward" WHERE "taskCompletionId" = $1',
          ['completion_without_ledger'],
        );
        expect(ambiguousAward.rows[0].count).toBe(0);
        const ledgerCount = await client.query('SELECT count(*)::int AS count FROM "PointsTransaction" WHERE "taskCompletionId" = $1', ['completion_before_rewards']);
        expect(ledgerCount.rows[0].count).toBe(1);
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

  it('rejects a legacy points recipient from another household atomically', async () => {
    const database = await createDatabase();
    try {
      await applyBaseline(database.url);
      await applyMembershipMigration(database.url);
      await withClient(database.url, async (client) => {
        const ids = await insertConsistentFixture(client);
        await client.query('UPDATE "Task" SET "pointsAwardedTo" = $1 WHERE "id" = $2', [ids.users[3], ids.tasks[0]]);
      });

      const before = await withClient(database.url, dataSnapshotForComparison);
      const result = runPrisma(['db', 'migrate', '--to', 'phase1b2-test'], database.url);
      expect(result.status, `Phase 1B.2 migration unexpectedly succeeded.\n${result.combined}`).not.toBe(0);
      expect(result.combined).toContain('Task_householdId_pointsAwardedTo_fkey');
      await withClient(database.url, async (client) => {
        expect(await dataSnapshotForComparison(client)).toEqual(before);
        const createdTables = await client.query(
          `SELECT count(*)::int AS count FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
          [['TaskCompletion', 'PointsTransaction']],
        );
        expect(createdTables.rows[0].count).toBe(0);
        const recipientConstraint = await client.query(
          `SELECT count(*)::int AS count FROM pg_constraint
           WHERE conname = 'Task_householdId_pointsAwardedTo_fkey'`,
        );
        expect(recipientConstraint.rows[0].count).toBe(0);
      });
      const status = parseStatus(runPrisma(['migration', 'status', '--to', 'phase1b2-test', '--json'], database.url));
      expect(status.state).toBe('pending');
      expect(status.migrations?.find((item) => item.dirName === tasksPointsDirectory)?.status).toBe('pending');
      expect(status.migrations?.find((item) => item.dirName === nonnegativePointsDirectory)?.status).toBe('pending');
    } finally {
      await dropDatabase(database.name);
    }
  });

  it('refuses to add the nonnegative balance constraint when a legacy balance is negative', async () => {
    const database = await createDatabase();
    try {
      await applyBaseline(database.url);
      await applyMembershipMigration(database.url);
      await withClient(database.url, async (client) => {
        const ids = await insertConsistentFixture(client);
        await client.query('UPDATE "HouseholdPoints" SET "points" = -1 WHERE "id" = $1', [ids.points[0]]);
      });
      await applyTasksPointsMigration(database.url);

      const before = await withClient(database.url, async (client) => {
        const result = await client.query('SELECT "id", "points" FROM "HouseholdPoints" ORDER BY "id"');
        return result.rows;
      });
      const result = runPrisma(['db', 'migrate', '--to', 'phase1b2-test'], database.url);
      expect(result.status, `Nonnegative balance migration unexpectedly succeeded.\n${result.combined}`).not.toBe(0);
      expect(result.combined).toContain('HouseholdPoints_points_nonnegative_2f2703ae');
      await withClient(database.url, async (client) => {
        const after = await client.query('SELECT "id", "points" FROM "HouseholdPoints" ORDER BY "id"');
        expect(after.rows).toEqual(before);
        const constraint = await client.query(
          `SELECT count(*)::int AS count FROM pg_constraint
           WHERE conname = 'HouseholdPoints_points_nonnegative_2f2703ae'`,
        );
        expect(constraint.rows[0].count).toBe(0);
      });
      const status = parseStatus(runPrisma(['migration', 'status', '--to', 'phase1b2-test', '--json'], database.url));
      expect(status.state).toBe('pending');
      expect(status.migrations?.find((item) => item.dirName === tasksPointsDirectory)?.status).toBe('applied');
      expect(status.migrations?.find((item) => item.dirName === nonnegativePointsDirectory)?.status).toBe('pending');
    } finally {
      await dropDatabase(database.name);
    }
  });
});
