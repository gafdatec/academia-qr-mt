import { AcademyContextError } from '@alq/database';
import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AppException } from './app.exception.js';
import { fieldErrorsFromIssues, toProblem } from './problem.mapper.js';

const ctx = { instance: '/api/v1/things', requestId: 'req-12345678' };

const prismaError = (name: string, code: string) =>
  Object.assign(new Error('Invalid `prisma.user.create()` ... value=70000001'), { name, code });

describe('toProblem', () => {
  it('renders AppException with code, detail, field errors and extensions', () => {
    const problem = toProblem(
      new AppException(400, 'VALIDATION_FAILED', {
        detail: 'Invalid fields.',
        errors: [{ path: 'dni', message: 'Too short' }],
        extensions: { checks: { database: 'up' }, code: 'HACK', status: 200 },
      }),
      ctx,
    );
    expect(problem).toEqual({
      status: 400,
      unexpected: false,
      body: {
        type: 'urn:alq:problem:validation-failed',
        title: 'Validation failed',
        status: 400,
        code: 'VALIDATION_FAILED',
        detail: 'Invalid fields.',
        errors: [{ path: 'dni', message: 'Too short' }],
        checks: { database: 'up' },
        instance: '/api/v1/things',
        requestId: 'req-12345678',
      },
    });
  });

  it('maps Nest HttpExceptions by status', () => {
    expect(toProblem(new ForbiddenException(), ctx).body).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    expect(toProblem(new BadRequestException('Bad page size'), ctx).body).toMatchObject({
      code: 'BAD_REQUEST',
      detail: 'Bad page size',
    });
  });

  it('never echoes the URL of an unknown route', () => {
    const body = toProblem(new NotFoundException('Cannot GET /api/v1/x?dni=70000001'), ctx).body;
    expect(body.code).toBe('NOT_FOUND');
    expect(JSON.stringify(body)).not.toContain('70000001');
  });

  it('never echoes JSON.parse messages (they quote the body)', () => {
    const body = toProblem(
      new BadRequestException('Unexpected token "{"dni": 7000" is not valid JSON'),
      ctx,
    ).body;
    expect(body.code).toBe('BAD_REQUEST');
    expect(body.detail).toBeUndefined();
  });

  it('maps Prisma errors without leaking the message', () => {
    const unique = toProblem(prismaError('PrismaClientKnownRequestError', 'P2002'), ctx);
    expect(unique.body).toMatchObject({ status: 409, code: 'UNIQUE_VIOLATION' });
    expect(JSON.stringify(unique.body)).not.toContain('70000001');
    expect(toProblem(prismaError('PrismaClientKnownRequestError', 'P2025'), ctx).status).toBe(404);
    const down = toProblem(prismaError('PrismaClientKnownRequestError', 'P1001'), ctx);
    expect(down).toMatchObject({ status: 503, unexpected: true });
    expect(down.body.code).toBe('DATABASE_UNAVAILABLE');
    expect(toProblem(prismaError('PrismaClientInitializationError', ''), ctx).status).toBe(503);
  });

  it('B39: work without an academy fails closed as 503 without details', () => {
    const out = toProblem(new AcademyContextError('Student.findMany: no academy context'), ctx);
    expect(out).toMatchObject({ status: 503, unexpected: true });
    expect(out.body.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(out.body)).not.toContain('Student');
  });

  it('hides unexpected errors behind INTERNAL_ERROR', () => {
    for (const error of [
      new Error('db password is x'),
      'boom',
      new InternalServerErrorException('x'),
    ]) {
      const problem = toProblem(error, ctx);
      expect(problem).toMatchObject({ status: 500, unexpected: true });
      expect(problem.body.code).toBe('INTERNAL_ERROR');
      expect(problem.body.detail).toBeUndefined();
    }
  });

  it('omits requestId when unknown', () => {
    expect(toProblem(new ForbiddenException(), { instance: '/x' }).body).not.toHaveProperty(
      'requestId',
    );
  });
});

describe('fieldErrorsFromIssues', () => {
  it('joins Standard Schema paths (keys or segments)', () => {
    expect(
      fieldErrorsFromIssues([
        { message: 'Required', path: ['guardians', 0, { key: 'dni' }] },
        { message: 'Bad root' },
      ]),
    ).toEqual([
      { path: 'guardians.0.dni', message: 'Required' },
      { path: '', message: 'Bad root' },
    ]);
  });
});
