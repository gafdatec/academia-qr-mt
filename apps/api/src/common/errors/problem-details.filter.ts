import { PROBLEM_CONTENT_TYPE } from '@alq/shared';
import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { stripQuery } from '../../infra/logger/logger.options.js';
import { toProblem } from './problem.mapper.js';

/** Global filter: every error leaves the API as `application/problem+json` (RFC 9457). */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemDetails');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: unknown }>();
    const res = http.getResponse<Response>();
    const requestId = typeof req.id === 'string' ? req.id : undefined;

    const problem = toProblem(exception, {
      instance: stripQuery(req.originalUrl ?? req.url),
      requestId,
    });

    if (problem.unexpected) {
      const error = exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error(`${problem.body.code} ${error.name}`, error.stack);
    }
    if (res.headersSent) return;

    res.status(problem.status).type(PROBLEM_CONTENT_TYPE).json(problem.body);
  }
}
