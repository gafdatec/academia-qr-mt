import {
  API_PREFIX,
  IMPORT_MAX_BYTES,
  PHOTO_CONTENT_TYPES,
  PHOTO_MAX_BYTES,
  XLSX_CONTENT_TYPE,
} from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { withBodyHash } from './body-hash.js';
import { bodyParserErrorHandler } from './body-parser-errors.js';
import { clientIpFromHeader } from './client-ip.js';
import { SWAGGER_PATH, setupSwagger } from './swagger.js';

export const JSON_BODY_LIMIT = '1mb';

/**
 * Applies the HTTP pipeline shared by `main.ts` and the e2e tests, so tests exercise exactly
 * what runs in production. The app must be created with `{ bodyParser: false, bufferLogs: true }`.
 */
export async function configureApp(app: NestExpressApplication): Promise<AppConfig> {
  const config = app.get<AppConfig>(APP_CONFIG);

  app.useLogger(app.get(Logger));
  if (config.CLIENT_IP_HEADER) {
    // B14 (Railway): one trusted hop rebuilt from the edge's X-Real-IP (see client-ip.ts).
    app.use(clientIpFromHeader(config.CLIENT_IP_HEADER));
    app.set('trust proxy', 1);
  } else {
    app.set('trust proxy', config.TRUST_PROXY);
  }
  app.disable('x-powered-by');
  app.use(
    helmet({
      // JSON API: nothing to render. Swagger UI (dev only) needs inline scripts.
      contentSecurityPolicy: config.SWAGGER_ENABLED
        ? false
        : { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    }),
  );
  app.useBodyParser('json', withBodyHash({ limit: JSON_BODY_LIMIT }));
  // Student photos are uploaded as the raw image bytes (no multipart parser needed).
  app.useBodyParser(
    'raw',
    withBodyHash({ type: [...PHOTO_CONTENT_TYPES], limit: PHOTO_MAX_BYTES }),
  );
  // B15: the Excel of a bulk load, also raw (route-level checks in imports/import-file.ts).
  app.useBodyParser('raw', { type: XLSX_CONTENT_TYPE, limit: IMPORT_MAX_BYTES });
  app.use(bodyParserErrorHandler);
  app.setGlobalPrefix(API_PREFIX.replace(/^\//, ''));
  app.enableShutdownHooks();
  // Same-origin only (web rewrites /api/* to this API): CORS stays disabled on purpose.

  if (config.SWAGGER_ENABLED) {
    await setupSwagger(app);
    app.get(Logger).log(`Swagger UI at /${SWAGGER_PATH}`, 'Bootstrap');
  }
  return config;
}
