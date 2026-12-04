import { defineConfig } from 'vitest/config';

// Unit tests only (no database). Integration tests: vitest.int.config.ts
export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts', 'prisma/**/*.spec.ts'],
  },
});
