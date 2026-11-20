import { describe, expect, it } from 'vitest';
import { AppException } from '../../common/errors/app.exception.js';
import { toBodyParserProblem } from './body-parser-errors.js';

const parserError = (type: string, status: number) =>
  Object.assign(new SyntaxError('Unexpected token, "{"dni": 7000..." is not valid JSON'), {
    type,
    status,
  });

describe('toBodyParserProblem', () => {
  it('maps invalid JSON without echoing the body', () => {
    const mapped = toBodyParserProblem(parserError('entity.parse.failed', 400)) as AppException;
    expect(mapped).toBeInstanceOf(AppException);
    expect(mapped.code).toBe('MALFORMED_JSON');
    expect(mapped.getStatus()).toBe(400);
    expect(mapped.detail).not.toContain('7000');
  });

  it('maps too large and unsupported charset', () => {
    expect((toBodyParserProblem(parserError('entity.too.large', 413)) as AppException).code).toBe(
      'PAYLOAD_TOO_LARGE',
    );
    expect(
      (toBodyParserProblem(parserError('charset.unsupported', 415)) as AppException).getStatus(),
    ).toBe(415);
  });

  it('passes other errors through unchanged', () => {
    const other = new Error('x');
    expect(toBodyParserProblem(other)).toBe(other);
    expect(toBodyParserProblem('str')).toBe('str');
  });
});
