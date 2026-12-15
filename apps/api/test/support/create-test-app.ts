import { randomBytes } from 'node:crypto';
import { setTestFallbackAcademy } from '@alq/database';
import type { LegalCatalog } from '@alq/shared';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { APP_CONFIG } from '../../src/infra/config/config.module.js';
import { loadConfig, type RawEnv } from '../../src/infra/config/env.schema.js';
import { loadEnvFile } from '../../src/infra/config/load-env-file.js';
import { configureApp } from '../../src/infra/http/configure-app.js';
import { AcademyDirectory } from '../../src/infra/prisma/academy-directory.service.js';
import { DeploymentAcademy } from '../../src/infra/prisma/deployment-academy.service.js';
import { PrismaService } from '../../src/infra/prisma/prisma.service.js';
import {
  LEGAL_CATALOG_TOKEN,
  LEGAL_PARAMS_TOKEN,
} from '../../src/modules/subscription/legal.tokens.js';
import {
  LICENSE_DELIVERY_FETCHER,
  type LicenseDeliveryFetcher,
} from '../../src/modules/subscription/license-delivery.service.js';
import {
  CATALOG_FETCHER,
  type CatalogFetcher,
} from '../../src/modules/subscription/plan-catalog.service.js';
import { SubscriptionService } from '../../src/modules/subscription/subscription.service.js';
import { appDatabaseUrl } from './app-role.js';
import {
  AlwaysActiveSubscription,
  NoTrialLimitSubscription,
  TEST_INSTANCE_ID,
  TEST_LEGAL_PARAMS,
  TEST_LICENSE_PUBLIC_KEY,
} from './subscription.js';

export interface TestAppOptions {
  /**
   * B17: the real subscription state (trial / license / suspension). Off by default: the other
   * suites move their clock weeks or months ahead and must never be suspended by it.
   * B24: in both cases the free trial has no student limit (shared database; see
   * `NoTrialLimitSubscription`).
   */
  realSubscription?: boolean;
  /** B18: versions of the legal documents (default: the real `LEGAL_VERSIONS`). */
  legalCatalog?: LegalCatalog;
  /** B30: download of the signed plan catalog (default: unavailable; e2e never use the network). */
  catalogFetcher?: CatalogFetcher;
  /** B32: calls to the site's `/api/licencia` (default: unavailable; no network in e2e). */
  licenseFetcher?: LicenseDeliveryFetcher;
}

const offline: CatalogFetcher = async () => {
  throw new Error('no network in e2e');
};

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
  options: TestAppOptions = {},
): Promise<NestExpressApplication> {
  loadEnvFile();
  const config = loadConfig({
    ...process.env,
    APP_URL: process.env.APP_URL ?? 'http://localhost:3000',
    // B39: the runtime role of production (no BYPASSRLS): every e2e goes through RLS.
    DATABASE_URL: appDatabaseUrl(),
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
    RESEND_API_KEY: '',
    EMAIL_ENABLED_TEMPLATES: '',
    MAIL_AUTO_DISPATCH: '',
    // B17: test installation and the test GafdaTec key (support/subscription.ts).
    INSTANCE_ID: TEST_INSTANCE_ID,
    LICENSE_PUBLIC_KEY: TEST_LICENSE_PUBLIC_KEY,
    LICENSE_TOKEN: '',
    // B32: never pull a license with the developer's token (empty = unset).
    LICENSE_DELIVERY_TOKEN: '',
    // B33: the cron tests expect "no secret" unless they pass one (a local apps/api/.env may
    // hold the developer's CRON_SECRET).
    CRON_SECRET: '',
    CRON_SECRET_PREVIOUS: '',
    ...overrides,
  });
  let builder = Test.createTestingModule({
    imports: [AppModule],
    controllers: extraControllers,
  })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(LEGAL_PARAMS_TOKEN)
    .useValue(TEST_LEGAL_PARAMS);
  if (options.legalCatalog) {
    builder = builder.overrideProvider(LEGAL_CATALOG_TOKEN).useValue(options.legalCatalog);
  }
  builder = builder
    .overrideProvider(CATALOG_FETCHER)
    .useValue(options.catalogFetcher ?? offline)
    .overrideProvider(LICENSE_DELIVERY_FETCHER)
    .useValue(options.licenseFetcher ?? offline)
    .overrideProvider(SubscriptionService)
    .useClass(options.realSubscription ? NoTrialLimitSubscription : AlwaysActiveSubscription);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    bufferLogs: true,
  });
  await configureApp(app);
  await app.init();
  // B39: test code uses the API's client directly (fixtures): outside a request it runs for
  // the deployment academy. Only possible with NODE_ENV=test; never in the API itself.
  // A test app with the database down (health) has no academy to fall back to.
  // B40: a pool has no deployment academy; its fixtures default to the installation's (`academia`).
  const home =
    config.TENANCY_MODE === 'pool'
      ? app
          .get(AcademyDirectory)
          .resolve('academia')
          .then((academy) => academy?.id ?? null)
      : app.get(DeploymentAcademy).id();
  await home.then(setTestFallbackAcademy, () => undefined);
  if (options.realSubscription) {
    // B17: never depend on how old the test database is (7-day trial). The subscription e2e
    // move their own clock to see a suspension.
    await app.get(PrismaService).client
      .$executeRaw`UPDATE subscription_state SET trial_started_at = now()`;
  }
  return app;
}
