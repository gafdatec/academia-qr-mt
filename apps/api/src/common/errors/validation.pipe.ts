import { HttpStatus, StandardSchemaValidationPipe } from '@nestjs/common';
import { AppException } from './app.exception.js';
import { fieldErrorsFromIssues } from './problem.mapper.js';

/**
 * Global Standard Schema pipe (Nest 12). Routes declare `@Body({ schema })` with Zod schemas
 * from `@alq/shared`; failures become 400 VALIDATION_FAILED with per-field `errors`.
 */
export function createValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    exceptionFactory: (issues) =>
      new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
        detail: 'The request contains invalid fields.',
        errors: fieldErrorsFromIssues(issues),
      }),
  });
}
