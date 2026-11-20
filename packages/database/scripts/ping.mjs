// Usage: pnpm --filter @alq/database db:ping   (requires `pnpm build` first and a running database)
import { createPrismaClient } from '../dist/index.js';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('db: DATABASE_URL is not set (packages/database/.env)');
  process.exit(1);
}

const prisma = createPrismaClient(url);
try {
  const rows = await prisma.$queryRaw`SELECT current_database() AS db, version() AS version`;
  console.log(`db: ok (${rows[0].db})`);
} catch (error) {
  console.error('db: FAILED -', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
