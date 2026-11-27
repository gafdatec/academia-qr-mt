import { describe, expect, it } from 'vitest';
import {
  AcademyProfileInputSchema,
  dniCheckCharacters,
  isValidCe,
  isValidDniCheck,
  isValidRuc,
} from './academy-profile.js';

const company = {
  customerType: 'COMPANY',
  legalName: 'Gafda E.I.R.L.',
  documentType: 'RUC',
  documentNumber: '20612538086',
  address: 'Av. Ejemplo 123, Lima',
  representativeName: 'Ana Pérez Soto',
  representativeDocumentType: 'DNI',
  representativeDocumentNumber: '12345678',
  representativeDocumentCheck: '1',
  email: 'admin@academia.pe',
  phone: '+51 999 888 777',
};

const issues = (input: object) =>
  AcademyProfileInputSchema.safeParse(input).error?.issues.map((i) => i.path.join('.')) ?? [];

describe('document validators (format, not identity)', () => {
  it('RUC: 11 digits, valid prefix and módulo 11', () => {
    expect(isValidRuc('20612538086')).toBe(true);
    expect(isValidRuc('20612538087')).toBe(false);
    expect(isValidRuc('2061253808')).toBe(false);
    expect(isValidRuc('30612538086')).toBe(false);
    // check digits 10 → 0 and 11 → 1 of the SUNAT rule
    expect(isValidRuc('20612530000')).toBe(true);
    expect(isValidRuc('20612530051')).toBe(true);
    expect(isValidRuc('20612530001')).toBe(false);
  });

  it('DNI check character: the digit or the letter of the same position', () => {
    expect(dniCheckCharacters('12345678')).toEqual({ digit: '1', letter: 'E' });
    expect(isValidDniCheck('12345678', '1')).toBe(true);
    expect(isValidDniCheck('12345678', 'e')).toBe(true);
    expect(isValidDniCheck('12345678', '2')).toBe(false);
    // a typo in the number changes the expected character
    expect(isValidDniCheck('12345679', '1')).toBe(false);
    expect(dniCheckCharacters('1234567')).toBeNull();
  });

  it('CE: 9 to 12 letters or digits', () => {
    expect(isValidCe('001234567')).toBe(true);
    expect(isValidCe('AB1234567890')).toBe(true);
    expect(isValidCe('12345678')).toBe(false);
    expect(isValidCe('AB12345678901')).toBe(false);
  });
});

describe('academy profile by customer type (decision 38)', () => {
  it('COMPANY: RUC 20 + representative with a checked DNI', () => {
    expect(issues(company)).toEqual([]);
    expect(issues({ ...company, documentNumber: '10612538081' })).toContain('documentNumber');
    expect(issues({ ...company, representativeName: undefined })).toContain('representativeName');
    expect(issues({ ...company, representativeDocumentCheck: '9' })).toContain(
      'representativeDocumentCheck',
    );
    expect(
      issues({
        ...company,
        representativeDocumentType: 'CE',
        representativeDocumentNumber: '001234567',
        representativeDocumentCheck: undefined,
      }),
    ).toEqual([]);
  });

  it('PERSON: DNI with check character or CE, no representative, never RUC', () => {
    const person = {
      customerType: 'PERSON',
      legalName: 'Luis Ramos Díaz',
      documentType: 'DNI',
      documentNumber: '12345678',
      documentCheck: 'E',
      address: 'Jr. Ejemplo 456, Arequipa',
      email: 'luis@correo.pe',
      phone: '987654321',
    };
    expect(issues(person)).toEqual([]);
    // F32 fix 1: the check character is optional; a wrong one is still rejected.
    expect(issues({ ...person, documentCheck: undefined })).not.toContain('documentCheck');
    expect(issues({ ...person, documentCheck: '7' })).toContain('documentCheck');
    expect(issues({ ...person, documentType: 'RUC', documentNumber: '10123456789' })).toContain(
      'documentType',
    );
    expect(issues({ ...person, representativeName: 'Otra Persona' })).toContain(
      'representativeName',
    );
    expect(
      issues({
        ...person,
        documentType: 'CE',
        documentNumber: '001234567',
        documentCheck: undefined,
      }),
    ).toEqual([]);
  });

  it('PERSON_WITH_RUC: RUC starting with 10', () => {
    const p = {
      customerType: 'PERSON_WITH_RUC',
      legalName: 'Luis Ramos Díaz',
      documentType: 'RUC',
      documentNumber: '20612538086',
      address: 'Jr. Ejemplo 456, Arequipa',
      email: 'luis@correo.pe',
      phone: '987654321',
    };
    expect(issues(p)).toContain('documentNumber');
  });

  it('normalizes numbers (spaces, dots, lowercase) and rejects unknown keys', () => {
    const r = AcademyProfileInputSchema.parse({ ...company, documentNumber: '20 612 538 086' });
    expect(r.documentNumber).toBe('20612538086');
    expect(issues({ ...company, role: 'x' })).toEqual(['']);
  });
});
