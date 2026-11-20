// B2 · `pnpm --filter @alq/database db:seed` (prisma db seed -> tsx prisma/seed.ts)
// Required env: DIRECT_URL, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD (+ SEED_DEMO_PASSWORD when demo is on).
// Demo data defaults to ON outside production and is refused when NODE_ENV=production.
import 'dotenv/config';
import { createPrismaClient } from '../src/client.js';
import { runSeed, seedOptionsFromEnv } from './seed/run.js';

const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '';
const prisma = createPrismaClient(url);

try {
  const summary = await runSeed(prisma, seedOptionsFromEnv());
  console.log(
    `seed: OK (today in Lima: ${summary.today}) · system admin ${summary.adminCreated ? 'created' : 'already present'}` +
      ` · demo data ${summary.demoCreated ? 'created' : 'skipped (disabled or already present)'}`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
