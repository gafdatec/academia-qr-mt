import 'dotenv/config';
import { defineConfig } from 'vitest/config';

// Integration tests against a real PostgreSQL (TEST_DATABASE_URL, name must end with "_test").
// globalSetup drops and rebuilds the test database from prisma/migrations before the run.
export default defineConfig({
  test: {
    include: ['test/**/*.int.spec.ts'],
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
