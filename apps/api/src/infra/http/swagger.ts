import { APP_NAME, ProblemDetailsSchema } from '@alq/shared';
import type { INestApplication } from '@nestjs/common';
import { z } from 'zod';

export const SWAGGER_PATH = 'api/docs';

/**
 * Development-only OpenAPI docs (`/api/docs`, JSON at `/api/docs/openapi.json`).
 * Loaded with a dynamic import so production bundles never initialise Swagger.
 */
export async function setupSwagger(app: INestApplication): Promise<void> {
  const { DocumentBuilder, SwaggerModule } = await import('@nestjs/swagger');
  const options = new DocumentBuilder()
    .setTitle(`${APP_NAME} — QR Attendance API`)
    .setDescription('REST API v1. Errors use RFC 9457 problem+json (see ProblemDetails).')
    .setVersion('1.0')
    .build();
  const document = SwaggerModule.createDocument(app, options);
  document.components ??= {};
  document.components.schemas = {
    ...document.components.schemas,
    ProblemDetails: z.toJSONSchema(ProblemDetailsSchema, {
      target: 'openapi-3.0',
      io: 'output',
    }) as Record<string, unknown>,
  };
  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    jsonDocumentUrl: `${SWAGGER_PATH}/openapi.json`,
    yamlDocumentUrl: `${SWAGGER_PATH}/openapi.yaml`,
  });
}
