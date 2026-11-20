import {
  GuardianUpdateSchema,
  StudentCreateSchema,
  StudentGuardianInputSchema,
  StudentGuardianUpdateSchema,
  StudentUpdateSchema,
} from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { guardian, SITE_A_ID, SITE_B_ID, student } from '@/test/fixtures';
import { emptyGuardianEntry, guardianEntrySchema, lookupDocument } from './guardian-entry';
import {
  guardianEditFormSchema,
  guardianEditValues,
  toGuardianUpdatePayload,
} from './guardian-form';
import { linkEditFormSchema, linkEditValues, toLinkPatch } from './link-form';
import {
  newStudentFormValues,
  studentCreateFormSchema,
  studentEditFormSchema,
  studentEditValues,
  toStudentCreatePayload,
  toStudentUpdatePayload,
} from './student-form';

const NEW_GUARDIAN = emptyGuardianEntry({
  mode: 'new',
  documentNumber: '40123456',
  firstName: '  Rosa  ',
  lastName: 'Huamán',
  phone: '964 123 456',
  email: ' Rosa@Mail.COM ',
  dataConsent: true,
  relationship: 'MOTHER',
});

function createValues() {
  return {
    ...newStudentFormValues(SITE_A_ID),
    firstName: 'Mateo',
    lastName: 'Quispe',
    documentNumber: '71234567',
    birthDate: '2015-03-07',
    enrollmentDate: '2026-11-09',
    guardian: NEW_GUARDIAN,
  };
}

function messages(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) {
  return (result.error?.issues ?? []).map((i) => i.path.join('.'));
}

describe('student create form', () => {
  it('builds a payload the API accepts (new guardian, data consent, primary)', () => {
    const data = studentCreateFormSchema.parse(createValues());
    const payload = toStudentCreatePayload(data);
    expect(StudentCreateSchema.safeParse(payload).success).toBe(true);
    expect(payload).toMatchObject({
      siteId: SITE_A_ID,
      documentType: 'DNI',
      guardians: [
        {
          mode: 'new',
          isPrimary: true,
          relationship: 'MOTHER',
          guardian: { firstName: 'Rosa', phone: '964123456', email: 'rosa@mail.com' },
        },
      ],
    });
    expect(payload).not.toHaveProperty('notes');
    expect(payload.guardians[0]).toMatchObject({ guardian: { dataConsent: true } });
  });

  it('links an existing guardian by document only (never an id)', () => {
    const data = studentCreateFormSchema.parse({
      ...createValues(),
      guardian: emptyGuardianEntry({
        mode: 'existing',
        foundName: 'Rosa Huamán',
        documentNumber: ' 40123456 ',
        relationship: 'MOTHER',
      }),
    });
    const payload = toStudentCreatePayload(data);
    expect(StudentCreateSchema.safeParse(payload).success).toBe(true);
    expect(payload.guardians[0]).toEqual({
      mode: 'existing',
      documentType: 'DNI',
      documentNumber: '40123456',
      relationship: 'MOTHER',
      isPrimary: true,
      receivesNotifications: true,
    });
  });

  it('shows Spanish errors and blocks a guardian that was not looked up', () => {
    const result = studentCreateFormSchema.safeParse({
      ...newStudentFormValues(null),
      documentNumber: '1234',
      guardian: emptyGuardianEntry({ documentNumber: '40123456', relationship: 'MOTHER' }),
    });
    expect(result.success).toBe(false);
    const issues = result.error?.issues ?? [];
    expect(issues.find((i) => i.path.join('.') === 'siteId')?.message).toBe('Elige el local.');
    expect(issues.find((i) => i.path.join('.') === 'firstName')?.message).toBe(
      'Ingresa los nombres.',
    );
    expect(issues.find((i) => i.path.join('.') === 'guardian.documentNumber')?.message).toBe(
      'Busca al apoderado por su documento antes de continuar.',
    );
  });

  it('applies the DNI rule, the birth/enrollment order and the data consent', () => {
    const result = studentCreateFormSchema.safeParse({
      ...createValues(),
      documentNumber: '7123456',
      birthDate: '2026-11-10',
      enrollmentDate: '2026-11-09',
      guardian: { ...NEW_GUARDIAN, dataConsent: false, relationship: '' },
    });
    const issues = result.error?.issues ?? [];
    expect(issues.find((i) => i.path.join('.') === 'guardian.dataConsent')?.message).toBe(
      'Sin esta autorización no podemos registrar al apoderado.',
    );
    expect(issues.find((i) => i.path.join('.') === 'guardian.relationship')?.message).toBe(
      'Elige el parentesco.',
    );
    const second = studentCreateFormSchema.safeParse({
      ...createValues(),
      documentNumber: '7123456',
      birthDate: '2020-01-01',
      enrollmentDate: '2019-01-01',
    });
    expect(second.error?.issues.map((i) => i.message)).toEqual(
      expect.arrayContaining([
        'El DNI tiene 8 dígitos.',
        'Debe ser anterior a la fecha de inscripción.',
      ]),
    );
  });

  it('rejects impossible and future birth dates', () => {
    for (const birthDate of ['2015-02-30', '1949-12-31', '2999-01-01']) {
      expect(
        messages(studentCreateFormSchema.safeParse({ ...createValues(), birthDate })),
      ).toContain('birthDate');
    }
  });
});

describe('guardian entry', () => {
  it('normalizes the document for the lookup', () => {
    expect(lookupDocument('DNI', ' 40123456 ')).toEqual({
      documentType: 'DNI',
      documentNumber: '40123456',
    });
    expect(lookupDocument('DNI', '4012345')).toBeNull();
    expect(lookupDocument('CE', 'ab12345678')).toEqual({
      documentType: 'CE',
      documentNumber: 'AB12345678',
    });
    expect(lookupDocument('DNI', '40 12')).toBeNull();
  });

  it('outputs exactly what POST /students/:id/guardians accepts', () => {
    const data = guardianEntrySchema.parse({ ...NEW_GUARDIAN, isPrimary: true });
    expect(StudentGuardianInputSchema.safeParse(data).success).toBe(true);
  });
});

describe('student edit form', () => {
  const current = student();

  it('sends nothing when nothing changed', () => {
    const data = studentEditFormSchema.parse(studentEditValues(current));
    expect(toStudentUpdatePayload(current, data)).toEqual({});
  });

  it('sends changed fields only; the document pair and the dates travel together', () => {
    const data = studentEditFormSchema.parse({
      ...studentEditValues(current),
      documentNumber: '71234568',
      enrollmentDate: '2026-03-01',
      notes: 'Asma: inhalador en la mochila',
      status: 'SUSPENDED',
      siteId: SITE_B_ID,
    });
    const patch = toStudentUpdatePayload(current, data);
    expect(patch).toEqual({
      documentType: 'DNI',
      documentNumber: '71234568',
      birthDate: current.birthDate,
      enrollmentDate: '2026-03-01',
      notes: 'Asma: inhalador en la mochila',
      status: 'SUSPENDED',
      siteId: SITE_B_ID,
    });
    expect(StudentUpdateSchema.safeParse(patch).success).toBe(true);
  });

  it('clears notes with null', () => {
    const withNotes = student({ notes: 'Nota' });
    const data = studentEditFormSchema.parse({ ...studentEditValues(withNotes), notes: '  ' });
    expect(toStudentUpdatePayload(withNotes, data)).toEqual({ notes: null });
  });
});

describe('guardian edit form', () => {
  const current = guardian();

  it('sends changed fields only and passes the API schema', () => {
    const current = guardian({ address: 'Jr. Real 456' });
    const unchanged = guardianEditFormSchema.parse(guardianEditValues(current));
    expect(toGuardianUpdatePayload(current, unchanged)).toEqual({});
    const data = guardianEditFormSchema.parse({
      ...guardianEditValues(current),
      email: 'NUEVO@mail.com',
      address: '',
      notifyByEmail: false,
    });
    const patch = toGuardianUpdatePayload(current, data);
    expect(patch).toEqual({ email: 'nuevo@mail.com', address: null, notifyByEmail: false });
    expect(GuardianUpdateSchema.safeParse(patch).success).toBe(true);
  });

  it('never carries consents (they have their own actions)', () => {
    const data = guardianEditFormSchema.parse(guardianEditValues(current));
    expect(Object.keys(data)).not.toContain('dataConsent');
    expect(Object.keys(data)).not.toContain('imageConsent');
  });
});

describe('link edit form', () => {
  it('sends only what changed', () => {
    const link = student().guardians[0];
    if (!link) throw new Error('fixture without guardians');
    const same = linkEditFormSchema.parse(linkEditValues(link));
    expect(toLinkPatch(link, same)).toEqual({});
    const data = linkEditFormSchema.parse({ relationship: 'FATHER', receivesNotifications: false });
    const patch = toLinkPatch(link, data);
    expect(patch).toEqual({ relationship: 'FATHER', receivesNotifications: false });
    expect(StudentGuardianUpdateSchema.safeParse(patch).success).toBe(true);
  });
});
