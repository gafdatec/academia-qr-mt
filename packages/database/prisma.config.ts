import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// CLI connection (migrate/studio): DIRECT_URL (the database owner; Railway: ${{Postgres.DATABASE_URL}}, B14).
// Runtime connection: DATABASE_URL via @prisma/adapter-pg (see src/client.ts).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DIRECT_URL ?? '',
  },
});
