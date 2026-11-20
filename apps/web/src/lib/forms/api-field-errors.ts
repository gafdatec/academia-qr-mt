import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { type ApiErrorCode, errorMessage, isApiError } from '@/lib/api/errors';

/** Business codes that point at one field of the form. */
const CODE_FIELD: Partial<Record<ApiErrorCode, string>> = {
  SITE_CODE_TAKEN: 'code',
  USER_ALREADY_EXISTS: 'email',
  INVALID_SITE_ASSIGNMENT: 'siteIds',
  STUDENT_ALREADY_EXISTS: 'documentNumber',
  GUARDIAN_ALREADY_EXISTS: 'documentNumber',
  GROUP_NAME_TAKEN: 'name',
  FEE_PLAN_NAME_TAKEN: 'name',
  SCHEDULE_OVERLAP: 'startTime',
  GROUP_FULL: 'capacity',
  FEE_PLAN_IN_USE: 'amount',
  ENROLLMENT_ALREADY_EXISTS: 'groupId',
  GROUP_NOT_ACTIVE: 'groupId',
  FEE_PLAN_NOT_ACTIVE: 'feePlanId',
  STUDENT_OUT_OF_CATEGORY: 'allowOutOfCategory',
  CHARGE_NOT_OPEN: 'chargeIds',
  ENROLLMENT_NOT_BILLABLE: 'enrollmentId',
  NO_CLASS_ON_DATE: 'sessionDate',
  CLASS_ALREADY_CANCELLED: 'sessionDate',
};

/** Codes about the guardian typed in a guardian entry (create student, add guardian). */
const ENTRY_CODES: readonly ApiErrorCode[] = [
  'GUARDIAN_ALREADY_EXISTS',
  'GUARDIAN_NOT_FOUND',
  'GUARDIAN_ALREADY_LINKED',
];

/**
 * Guardian-entry errors (the API path is `guardians.0.guardian.documentNumber` or similar):
 * marked on `guardian.documentNumber`. Returns true when the error was one of them.
 */
export function applyGuardianEntryError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
): boolean {
  if (!isApiError(error) || !ENTRY_CODES.includes(error.code)) return false;
  setError(
    'guardian.documentNumber' as Path<T>,
    { message: errorMessage(error) },
    {
      shouldFocus: true,
    },
  );
  return true;
}

const FIELD_MESSAGE = 'El servidor rechazó este dato. Revísalo.';

/**
 * Puts API errors next to their field. Problem `errors[].path` (e.g. `latitude`) is matched
 * against the form's own field names; API messages are English, so the field gets a Spanish
 * text (the business code message when there is one). Returns true when a field was marked,
 * so the caller can skip the general alert.
 */
export function applyApiFieldErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): boolean {
  if (!isApiError(error)) return false;
  const known = new Set<string>(fields);
  let marked = false;
  const byCode = CODE_FIELD[error.code];
  if (byCode && known.has(byCode)) {
    setError(byCode as Path<T>, { message: errorMessage(error) }, { shouldFocus: true });
    marked = true;
  }
  for (const issue of error.fieldErrors) {
    const field = issue.path.split('.')[0] ?? '';
    if (!known.has(field) || field === byCode) continue;
    setError(field as Path<T>, { message: FIELD_MESSAGE }, { shouldFocus: !marked });
    marked = true;
  }
  return marked;
}
