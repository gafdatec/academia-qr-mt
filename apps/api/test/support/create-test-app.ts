import { randomBytes } from 'node:crypto';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { APP_CONFIG } from '../../src/infra/config/config.module.js';
import { loadConfig, type RawEnv } from '../../src/infra/config/env.schema.js';
import { loadEnvFile } from '../../src/infra/config/load-env-file.js';
import { configureApp } from '../../src/infra/http/configure-app.js';

/** Fixed Ed25519 seed for e2e only (any 32 bytes are a valid key); never used outside tests. */
export const TEST_QR_SEED = 'ZTJlLW9ubHktcXItc2VlZC0wMTIzNDU2Nzg5YWJjZGU';

/**
 * Boots the real AppModule with the same HTTP pipeline as `main.ts`.
 * DATABASE_URL / REDIS_URL come from the environment (CI) or `apps/api/.env` (local).
 * Each app gets its own Redis key prefix so rate-limit counters never leak between tests.
 */
export async function createTestApp(
  overrides: RawEnv = {},
  extraControllers: Type[] = [],
): Promise<NestExpressApplication> {
  loadEnvFile();
  const config = loadConfig({
    ...process.env,
    APP_URL: process.env.APP_URL ?? 'http://localhost:3000',
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || 'e2e-only-access-secret-0123456789abcdef',
    QR_SIGNING_PRIVATE_KEY: process.env.QR_SIGNING_PRIVATE_KEY || TEST_QR_SEED,
    // Isolated rate-limit buckets per test app (keys expire on their own).
    REDIS_KEY_PREFIX: `e2e${randomBytes(4).toString('hex')}:`,
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    // B11: e2e never depend on the developer's mail settings in apps/api/.env (empty = unset).
    MAIL_PROVIDER: 'log',
    MAIL_FROM: '',
    MAIL_FROM_NAME: '',
    MAIL_REPLY_TO: '',
    MAILTRAP_API_TOKEN: '',
    MAILTRAP_SANDBOX_INBOX_ID: '',
    EMAIL_ENABLED_TEMPLATES: '',
    MAIL_AUTO_DISPATCH: '',
    ...overrides,
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: extraControllers,
  })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    bufferLogs: true,
  });
  await configureApp(app);
  await app.init();
  return app;
}
