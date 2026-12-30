import { defineConfig } from 'vitest/config';

process.env.DOTENV_CONFIG_PATH = '.env.test';

const testDatabaseUrl = process.env.PHASE1B1_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error('Set PHASE1B1_TEST_DATABASE_URL to a disposable local PostgreSQL database.');
}

const parsedTestDatabaseUrl = new URL(testDatabaseUrl);
const testDatabaseName = decodeURIComponent(parsedTestDatabaseUrl.pathname.slice(1));
if (
  !['postgres:', 'postgresql:'].includes(parsedTestDatabaseUrl.protocol) ||
  !['127.0.0.1', 'localhost'].includes(parsedTestDatabaseUrl.hostname) ||
  !testDatabaseName.startsWith('homeops_phase1b1_')
) {
  throw new Error('Database tests require loopback PostgreSQL and a homeops_phase1b1_ database name.');
}

// The Prisma runtime imports dotenv/config. Pin it to the explicitly validated
// disposable test database before test modules load; dotenv does not overwrite it.
process.env.DATABASE_URL = testDatabaseUrl;

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: [
      'db-tests/membership-integrity.test.ts',
      'db-tests/tasks-points.test.ts',
      'db-tests/rewards.test.ts',
      'db-tests/households.test.ts',
      'db-tests/auth-identity.test.ts',
      'db-tests/in-app-notifications.test.ts',
    ],
    fileParallelism: false,
  },
});
