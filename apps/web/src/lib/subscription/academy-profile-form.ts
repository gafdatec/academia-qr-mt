import {
  type AcademyProfileDto,
  type AcademyProfileInput,
  CUSTOMER_TYPES,
  type CustomerType,
  isValidCe,
  isValidDniCheck,
  isValidRuc,
  PERSON_DOCUMENT_TYPES,
} from '@alq/shared';
import { z } from 'zod';

/**
 * F22 · "Datos de facturación y contrato" (B17, decisions 37–38). Same rules as the shared
 * `AcademyProfileInputSchema` (RUC módulo 11, DNI check character, CE format) with Spanish
 * messages; the payload is checked again by the API.
 */
export const CUSTOMER_TYPE_LABELS: Readonly<Record<CustomerType, string>> = {
  PERSON: 'Persona sin RUC (DNI o carné de extranjería)',
  PERSON_WITH_RUC: 'Persona con negocio (RUC 10)',
  COMPANY: 'Empresa (RUC 20)',
};

export const CUSTOMER_TYPE_HINTS: Readonly<Record<CustomerType, string>> = {
  PERSON: 'Gafda E.I.R.L. (Acadexy) te emitirá boleta.',
  PERSON_WITH_RUC: 'Gafda E.I.R.L. (Acadexy) te emitirá factura o boleta.',
  COMPANY:
    'Gafda E.I.R.L. (Acadexy) emitirá factura a nombre de la empresa. Firma su representante legal.',
};

/** Same clean-up as the API: upper case without spaces, dots or dashes. */
export function cleanDocument(value: string): string {
  return value.toUpperCase().replaceAll(/[\s.-]/g, '');
}

const text = z.string().trim();

export const academyProfileFormSchema = z
  .object({
    customerType: z.enum(CUSTOMER_TYPES),
    legalName: text
      .min(3, 'Escribe el nombre completo o la razón social.')
      .max(200, 'Máximo 200 caracteres.'),
    documentType: z.enum(['DNI', 'CE', 'RUC']),
    documentNumber: text,
    documentCheck: text,
    address: text
      .min(10, 'Escribe la dirección completa (calle, número, distrito, provincia).')
      .max(300, 'Máximo 300 caracteres.'),
    representativeName: text,
    representativeDocumentType: z.enum(PERSON_DOCUMENT_TYPES),
    representativeDocumentNumber: text,
    representativeDocumentCheck: text,
    email: text.pipe(z.email('Escribe un correo válido.').max(160, 'Máximo 160 caracteres.')),
    phone: text.regex(/^\+?[0-9 ]{7,20}$/, 'Escribe un teléfono de 7 a 20 dígitos.'),
  })
  .superRefine((form, ctx) => {
    const issue = (path: keyof AcademyProfileForm, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    const number = cleanDocument(form.documentNumber);
    if (form.customerType === 'PERSON') {
      identityIssues(form.documentType, number, form.documentCheck, (field, message) =>
        issue(field === 'number' ? 'documentNumber' : 'documentCheck', message),
      );
    } else {
      const prefix = form.customerType === 'COMPANY' ? '20' : '10';
      if (!/^\d{11}$/.test(number)) issue('documentNumber', 'El RUC tiene 11 dígitos.');
      else if (!number.startsWith(prefix)) {
        issue(
          'documentNumber',
          prefix === '20'
            ? 'El RUC de una empresa empieza con 20.'
            : 'El RUC de una persona con negocio empieza con 10.',
        );
      } else if (!isValidRuc(number)) {
        issue('documentNumber', 'Ese RUC no es válido. Revisa si hay un dígito mal escrito.');
      }
    }
    if (form.customerType !== 'COMPANY') return;
    if (form.representativeName.length < 5) {
      issue('representativeName', 'Escribe el nombre completo del representante legal.');
    } else if (form.representativeName.length > 200) {
      issue('representativeName', 'Máximo 200 caracteres.');
    }
    identityIssues(
      form.representativeDocumentType,
      cleanDocument(form.representativeDocumentNumber),
      form.representativeDocumentCheck,
      (field, message) =>
        issue(
          field === 'number' ? 'representativeDocumentNumber' : 'representativeDocumentCheck',
          message,
        ),
    );
  });

export type AcademyProfileForm = z.input<typeof academyProfileFormSchema>;
export type AcademyProfileFormData = z.output<typeof academyProfileFormSchema>;

function identityIssues(
  type: 'DNI' | 'CE' | 'RUC',
  number: string,
  check: string,
  issue: (field: 'number' | 'check', message: string) => void,
): void {
  if (type === 'RUC') {
    issue('number', 'Una persona sin RUC usa DNI o carné de extranjería.');
    return;
  }
  if (type === 'CE') {
    if (!isValidCe(number)) issue('number', 'El carné de extranjería tiene de 9 a 12 caracteres.');
    return;
  }
  if (!/^\d{8}$/.test(number)) {
    issue('number', 'El DNI tiene 8 dígitos.');
    return;
  }
  const given = cleanDocument(check);
  if (!given) issue('check', 'Escribe el dígito que está después del número en el DNI.');
  else if (given.length !== 1 || !isValidDniCheck(number, given)) {
    issue('check', 'No coincide con el número de DNI. Revisa si hay un dígito mal escrito.');
  }
}

export function newAcademyProfileForm(): AcademyProfileForm {
  return {
    customerType: 'PERSON',
    legalName: '',
    documentType: 'DNI',
    documentNumber: '',
    documentCheck: '',
    address: '',
    representativeName: '',
    representativeDocumentType: 'DNI',
    representativeDocumentNumber: '',
    representativeDocumentCheck: '',
    email: '',
    phone: '',
  };
}

/** Editing: the DNI check characters are never stored, so they are asked again. */
export function academyProfileFormValues(profile: AcademyProfileDto | null): AcademyProfileForm {
  if (!profile) return newAcademyProfileForm();
  return {
    customerType: profile.customerType,
    legalName: profile.legalName,
    documentType: profile.documentType,
    documentNumber: profile.documentNumber,
    documentCheck: '',
    address: profile.address,
    representativeName: profile.representativeName ?? '',
    representativeDocumentType: profile.representativeDocumentType ?? 'DNI',
    representativeDocumentNumber: profile.representativeDocumentNumber ?? '',
    representativeDocumentCheck: '',
    email: profile.email,
    phone: profile.phone,
  };
}

/** Body of `PUT /academy-profile`: only the fields of the chosen customer type. */
export function toAcademyProfilePayload(form: AcademyProfileFormData): AcademyProfileInput {
  const person = form.customerType === 'PERSON';
  const documentType = person ? form.documentType : 'RUC';
  const payload: AcademyProfileInput = {
    customerType: form.customerType,
    legalName: form.legalName,
    documentType,
    documentNumber: cleanDocument(form.documentNumber),
    address: form.address,
    email: form.email,
    phone: form.phone,
  };
  if (documentType === 'DNI') payload.documentCheck = cleanDocument(form.documentCheck);
  if (form.customerType === 'COMPANY') {
    payload.representativeName = form.representativeName;
    payload.representativeDocumentType = form.representativeDocumentType;
    payload.representativeDocumentNumber = cleanDocument(form.representativeDocumentNumber);
    if (form.representativeDocumentType === 'DNI') {
      payload.representativeDocumentCheck = cleanDocument(form.representativeDocumentCheck);
    }
  }
  return payload;
}

/** Fields of the form (to place API field errors). */
export const ACADEMY_PROFILE_FIELDS = Object.keys(
  newAcademyProfileForm(),
) as (keyof AcademyProfileForm)[];
