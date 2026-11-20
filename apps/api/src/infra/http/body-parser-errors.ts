import { HttpStatus } from '@nestjs/common';
import type { ErrorRequestHandler } from 'express';
import { AppException } from '../../common/errors/app.exception.js';

/**
 * body-parser errors happen before routing. Nest would turn invalid JSON into a 400 whose
 * message is V8's JSON.parse text, which quotes part of the body (possible personal data).
 * Convert them to stable problems here; everything else continues untouched.
 */
export function toBodyParserProblem(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) return error;
  const type = (error as { type?: unknown }).type;
  if (type === 'entity.parse.failed') {
    return new AppException(HttpStatus.BAD_REQUEST, 'MALFORMED_JSON', {
      detail: 'The request body is not valid JSON.',
    });
  }
  if (type === 'entity.too.large') {
    return new AppException(HttpStatus.PAYLOAD_TOO_LARGE, 'PAYLOAD_TOO_LARGE', {
      detail: 'The request body exceeds the allowed size.',
    });
  }
  if (type === 'charset.unsupported' || type === 'encoding.unsupported') {
    return new AppException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'UNSUPPORTED_MEDIA_TYPE');
  }
  return error;
}

export const bodyParserErrorHandler: ErrorRequestHandler = (error, _req, _res, next) => {
  next(toBodyParserProblem(error));
};
