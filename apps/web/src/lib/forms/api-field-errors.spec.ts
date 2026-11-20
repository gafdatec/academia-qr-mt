import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/errors';
import { applyApiFieldErrors } from './api-field-errors';

const fields = ['code', 'name', 'latitude', 'email'] as const;

describe('applyApiFieldErrors', () => {
  it('maps a business code to its field with the Spanish message', () => {
    const setError = vi.fn();
    const marked = applyApiFieldErrors(new ApiError(409, 'SITE_CODE_TAKEN'), setError, fields);
    expect(marked).toBe(true);
    expect(setError).toHaveBeenCalledWith(
      'code',
      { message: 'Ya existe un local con ese código.' },
      { shouldFocus: true },
    );
  });

  it('marks known fields of a validation problem, never with the English text', () => {
    const setError = vi.fn();
    const error = new ApiError(400, 'VALIDATION_FAILED', {
      problem: {
        type: 'urn:alq:problem:validation-failed',
        title: 'Validation failed',
        status: 400,
        code: 'VALIDATION_FAILED',
        errors: [
          { path: 'latitude', message: 'max 6 decimals' },
          { path: 'unknown.deep', message: 'x' },
        ],
      },
    });
    expect(applyApiFieldErrors(error, setError, fields)).toBe(true);
    expect(setError).toHaveBeenCalledTimes(1);
    expect(setError.mock.calls[0]?.[0]).toBe('latitude');
    expect(setError.mock.calls[0]?.[1].message).not.toContain('decimals');
  });

  it('leaves other errors to the general alert', () => {
    const setError = vi.fn();
    expect(applyApiFieldErrors(new ApiError(500, 'INTERNAL_ERROR'), setError, fields)).toBe(false);
    expect(applyApiFieldErrors(new Error('x'), setError, fields)).toBe(false);
    expect(setError).not.toHaveBeenCalled();
  });
});
