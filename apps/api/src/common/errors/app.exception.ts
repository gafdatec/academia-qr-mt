import type { ErrorCode, ProblemFieldError } from '@alq/shared';
import { HttpException } from '@nestjs/common';

export interface AppExceptionOptions {
  detail?: string;
  errors?: ProblemFieldError[];
  /** Extra RFC 9457 extension members (must not contain personal data). */
  extensions?: Record<string, unknown>;
  cause?: unknown;
}

/**
 * The only exception type business code should throw. Rendered as RFC 9457 problem+json
 * with a stable `code` by {@link ProblemDetailsFilter}.
 */
export class AppException extends HttpException {
  readonly code: ErrorCode;
  readonly detail?: string;
  readonly errors?: ProblemFieldError[];
  readonly extensions?: Record<string, unknown>;

  constructor(status: number, code: ErrorCode, options: AppExceptionOptions = {}) {
    super(options.detail ?? code, status, { cause: options.cause });
    this.code = code;
    this.detail = options.detail;
    this.errors = options.errors;
    this.extensions = options.extensions;
  }
}
