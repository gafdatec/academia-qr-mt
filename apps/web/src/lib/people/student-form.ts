import {
  limaToday,
  STUDENT_STATUSES,
  type StudentCreateInput,
  type StudentDto,
  type StudentUpdateInput,
} from '@alq/shared';
import { z } from 'zod';
import { optionalTextField, textField } from '@/lib/validation/fields';
import { emptyGuardianEntry, type GuardianEntryInput, guardianEntrySchema } from './guardian-entry';
import {
  birthDateField,
  checkBirthBeforeEnrollment,
  checkDocument,
  documentNumberField,
  documentTypeField,
  enrollmentDateField,
} from './person-fields';

const studentFields = {
  firstName: textField('los nombres', 2, 80),
  lastName: textField('los apellidos', 2, 80),
  documentType: documentTypeField,
  documentNumber: documentNumberField,
  birthDate: birthDateField,
  enrollmentDate: enrollmentDateField,
  notes: optionalTextField(1, 1000),
};

const siteField = z.string().min(1, { message: 'Elige el local.' }).pipe(z.uuid());

/** New student + the first guardian (more guardians are added from the record). */
export const studentCreateFormSchema = z
  .object({ siteId: siteField, ...studentFields, guardian: guardianEntrySchema })
  .superRefine((value, ctx) => {
    checkDocument(value, ctx);
    checkBirthBeforeEnrollment(value, ctx);
  });
export type StudentCreateFormInput = z.input<typeof studentCreateFormSchema>;
export type StudentCreateFormData = z.output<typeof studentCreateFormSchema>;

export function newStudentFormValues(siteId: string | null): StudentCreateFormInput {
  return {
    siteId: siteId ?? '',
    firstName: '',
    lastName: '',
    documentType: 'DNI',
    documentNumber: '',
    birthDate: '',
    enrollmentDate: limaToday(),
    notes: '',
    guardian: emptyGuardianEntry({ isPrimary: true }),
  };
}

export function toStudentCreatePayload(data: StudentCreateFormData): StudentCreateInput {
  const { guardian, notes, ...student } = data;
  return {
    ...student,
    ...(notes === null ? {} : { notes }),
    guardians: [{ ...guardian, isPrimary: true }],
  };
}

/** Edit: the same fields plus status and site (moving needs both sites in scope, B6). */
export const studentEditFormSchema = z
  .object({ siteId: siteField, ...studentFields, status: z.enum(STUDENT_STATUSES) })
  .superRefine((value, ctx) => {
    checkDocument(value, ctx);
    checkBirthBeforeEnrollment(value, ctx);
  });
export type StudentEditFormInput = z.input<typeof studentEditFormSchema>;
export type StudentEditFormData = z.output<typeof studentEditFormSchema>;

export function studentEditValues(student: StudentDto): StudentEditFormInput {
  return {
    siteId: student.site.id,
    firstName: student.firstName,
    lastName: student.lastName,
    documentType: student.documentType,
    documentNumber: student.documentNumber,
    birthDate: student.birthDate,
    enrollmentDate: student.enrollmentDate,
    notes: student.notes ?? '',
    status: student.status,
  };
}

/**
 * PATCH body with the changed fields only (empty = no request; the API answers 400 to `{}`).
 * The document pair and the two dates travel together so the API checks them as a whole.
 */
export function toStudentUpdatePayload(
  student: StudentDto,
  data: StudentEditFormData,
): StudentUpdateInput {
  const patch: StudentUpdateInput = {};
  if (data.firstName !== student.firstName) patch.firstName = data.firstName;
  if (data.lastName !== student.lastName) patch.lastName = data.lastName;
  if (
    data.documentType !== student.documentType ||
    data.documentNumber !== student.documentNumber
  ) {
    patch.documentType = data.documentType;
    patch.documentNumber = data.documentNumber;
  }
  if (data.birthDate !== student.birthDate || data.enrollmentDate !== student.enrollmentDate) {
    patch.birthDate = data.birthDate;
    patch.enrollmentDate = data.enrollmentDate;
  }
  if (data.notes !== student.notes) patch.notes = data.notes;
  if (data.status !== student.status) patch.status = data.status;
  if (data.siteId !== student.site.id) patch.siteId = data.siteId;
  return patch;
}

export type { GuardianEntryInput };
