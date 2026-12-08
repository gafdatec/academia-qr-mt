import {
  type AcademyProfileDto,
  type LegalDocumentDto,
  PLAN_CATALOG,
  type SubscriptionDetailDto,
  type SubscriptionStatusDto,
} from '@alq/shared';

/** F22 · plan fixtures (B17 DTOs). Default: Básico, active, 40 of 80 students. */
export function subscriptionStatus(
  over: Partial<SubscriptionStatusDto> = {},
): SubscriptionStatusDto {
  return {
    state: 'ACTIVE',
    reason: null,
    plan: 'BASIC',
    paidUntil: '2026-12-31',
    accessUntil: '2027-01-07',
    daysLeft: 39,
    studentLimit: 80,
    studentsUsed: 40,
    nearLimit: false,
    atLimit: false,
    legalPending: false,
    legalDeadline: null,
    ...over,
  };
}

export function subscriptionDetail(
  over: Partial<SubscriptionDetailDto> = {},
): SubscriptionDetailDto {
  return {
    status: subscriptionStatus(),
    instanceId: 'academia-demo',
    licenses: [],
    catalog: PLAN_CATALOG,
    scheduledPrices: [],
    catalogVersion: null,
    // B36: the API always answers prices WITH IGV (PRICES_INCLUDE_IGV, contract 1.5.0).
    pricesIncludeIgv: true,
    salesContact: {
      whatsapp: '51916501927',
      email: 'gafdatec@example.com',
      whatsappUrl: 'https://wa.me/51916501927?text=Hola',
      mailtoUrl: 'mailto:gafdatec@example.com?subject=Mejorar%20plan',
    },
    provider: { legalName: 'Gafda E.I.R.L.', ruc: '20612538086' },
    ...over,
  };
}

export function academyProfile(over: Partial<AcademyProfileDto> = {}): AcademyProfileDto {
  return {
    customerType: 'PERSON',
    legalName: 'Rosa Quispe Huamán',
    documentType: 'DNI',
    documentNumber: '12345678',
    address: 'Jr. Lima 123, El Tambo, Huancayo, Junín',
    representativeName: null,
    representativeDocumentType: null,
    representativeDocumentNumber: null,
    email: 'rosa@example.com',
    phone: '964123456',
    receipt: 'boleta',
    updatedAt: '2026-11-22T15:00:00.000Z',
    updatedBy: { id: '0190a000-0000-7000-8000-000000000001', firstName: 'Ana', lastName: 'Pérez' },
    ...over,
  };
}

const HASH = (n: number) => String(n).repeat(64);

export function legalPreview(accepted: Partial<Record<string, boolean>> = {}): LegalDocumentDto[] {
  return [
    { id: 'terms', title: 'Términos y condiciones del servicio', required: true },
    { id: 'dpa', title: 'Contrato de encargo de tratamiento de datos', required: true },
    { id: 'privacy', title: 'Política de privacidad', required: false },
  ].map((d, i) => ({
    documentId: d.id as LegalDocumentDto['documentId'],
    title: d.title,
    version: '1.0',
    effectiveFrom: '2026-11-22',
    required: d.required,
    changes: ['Primera versión.'],
    content: `# ${d.title}\n\nTexto de **prueba** <b>sin html</b>.`,
    contentHash: HASH(i + 1),
    accepted: accepted[d.id] ?? false,
    lastAcceptedVersion: null,
  }));
}
