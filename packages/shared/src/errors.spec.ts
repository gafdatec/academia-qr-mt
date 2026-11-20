import { describe, expect, it } from 'vitest';
import { ERROR_CODES, isProblemDetails, ProblemDetailsSchema, problemType } from './errors.js';

describe('problem details contract', () => {
  it('builds stable kebab-case type URIs', () => {
    expect(problemType('VALIDATION_FAILED')).toBe('urn:alq:problem:validation-failed');
    expect(problemType('NOT_FOUND')).toBe('urn:alq:problem:not-found');
  });

  it('has unique codes', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
  });

  it('accepts a valid problem with field errors and extensions', () => {
    const problem = {
      type: problemType('VALIDATION_FAILED'),
      title: 'Validation failed',
      status: 400,
      code: 'VALIDATION_FAILED',
      requestId: 'abc12345',
      errors: [{ path: 'dni', message: 'Too short' }],
      checks: { database: 'up' },
    };
    expect(isProblemDetails(problem)).toBe(true);
    expect(ProblemDetailsSchema.parse(problem).checks).toEqual({ database: 'up' });
  });

  it('rejects unknown codes and non-error statuses', () => {
    expect(isProblemDetails({ type: 'x', title: 'x', status: 400, code: 'NOPE' })).toBe(false);
    expect(isProblemDetails({ type: 'x', title: 'x', status: 200, code: 'BAD_REQUEST' })).toBe(
      false,
    );
  });
});
