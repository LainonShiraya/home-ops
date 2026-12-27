import { defineConfig } from 'vitest/config';

process.env.DOTENV_CONFIG_PATH = '.env.test';

const testDatabaseUrl = process.env.PHASE1B1_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error('Set PHASE1B1_TEST_DATABASE_URL to a disposable local PostgreSQL database.');
}

const parsedTestDatabaseUrl = new URL(testDatabaseUrl);
const testDatabaseName = decodeURIComponent(parsedTestDatabaseUrl.pathname.slice(1));
if (
  !['127.0.0.1', 'localhost'].includes(parsedTestDatabaseUrl.hostname) ||
  !testDatabaseName.startsWith('homeops_phase1b1_')
) {
  throw new Error('Database tests require loopback PostgreSQL and a homeops_phase1b1_ database name.');
}

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['db-tests/membership-integrity.test.ts'],
    fileParallelism: false,
  },
});
