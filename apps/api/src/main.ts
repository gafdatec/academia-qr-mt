import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { InvalidEnvironmentError, loadConfig } from './infra/config/env.schema.js';
import { loadEnvFile } from './infra/config/load-env-file.js';
import { configureApp } from './infra/http/configure-app.js';

async function bootstrap(): Promise<void> {
  loadEnvFile(); // local dev only (apps/api/.env); real env vars always win
  loadConfig(); // fail fast, before Nest starts, with a list of invalid keys (never values)
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    bufferLogs: true,
    abortOnError: false,
  });
  const config = await configureApp(app);
  await app.listen(config.PORT);
}

bootstrap().catch((error: unknown) => {
  // Config errors are already safe to print; anything else: name + stack only.
  console.error(error instanceof InvalidEnvironmentError ? error.message : error);
  process.exit(1);
});
