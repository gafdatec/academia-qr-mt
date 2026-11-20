import {
  BRAND,
  SITE_CODE_PATTERN,
  SITE_STATUSES,
  type SiteCreateInput,
  type SiteDto,
  type SiteUpdateInput,
} from '@alq/shared';
import { z } from 'zod';
import {
  emptyOr,
  intField,
  optionalEmailField,
  optionalPhoneField,
  optionalTextField,
  textField,
} from '@/lib/validation/fields';
import { isAllowedMapsUrl } from './maps';

/** Database defaults of a new site (schema.prisma); the form starts with them. */
export const SITE_DEFAULTS = {
  province: BRAND.defaultProvince,
  department: 'Lima',
  checkInOpensMinutesBefore: 30,
  lateToleranceMinutes: 15,
  paymentGraceDays: 0,
  dueSoonReminderDays: 3,
  makeupCreditDays: 30,
  sendAttendanceEmails: true,
} as const;

function coordinateField(label: string, limit: number) {
  return z
    .string()
    .trim()
    .transform((value) => value.replace(',', '.'))
    .pipe(
      emptyOr(
        z
          .string()
          .regex(/^-?\d{1,3}(\.\d{1,6})?$/, {
            message: `Escribe la ${label} en grados decimales (máx. 6 decimales), p. ej. -12.065.`,
          })
          .transform(Number)
          .pipe(
            z
              .number()
              .min(-limit, { message: `La ${label} va de -${limit} a ${limit}.` })
              .max(limit, { message: `La ${label} va de -${limit} a ${limit}.` }),
          ),
      ),
    );
}

const mapsUrlField = z
  .string()
  .trim()
  .pipe(
    emptyOr(
      z.string().refine(isAllowedMapsUrl, {
        message: 'Pega un enlace https de Google Maps u OpenStreetMap.',
      }),
    ),
  );

const siteFields = {
  name: textField('el nombre', 3, 120),
  address: textField('la dirección', 5, 200),
  reference: optionalTextField(1, 200),
  district: textField('el distrito', 2, 80),
  province: textField('la provincia', 2, 80),
  department: textField('el departamento', 2, 80),
  latitude: coordinateField('latitud', 90),
  longitude: coordinateField('longitud', 180),
  mapsUrl: mapsUrlField,
  phone: optionalPhoneField,
  email: optionalEmailField,
  checkInOpensMinutesBefore: intField('los minutos', 0, 180),
  lateToleranceMinutes: intField('los minutos', 0, 120),
  paymentGraceDays: intField('los días', 0, 60),
  dueSoonReminderDays: intField('los días', 0, 30),
  makeupCreditDays: intField('los días', 1, 365),
  sendAttendanceEmails: z.boolean(),
};

/** Latitude and longitude go together (API rule): the error lands on the empty one. */
function coordinatesTogether(
  value: { latitude: number | null; longitude: number | null },
  ctx: z.RefinementCtx,
): void {
  if ((value.latitude === null) === (value.longitude === null)) return;
  ctx.addIssue({
    code: 'custom',
    path: [value.latitude === null ? 'latitude' : 'longitude'],
    message: 'Completa latitud y longitud, o deja ambas vacías.',
  });
}

/**
 * One schema for create and edit: on edit the immutable `code` is shown read-only (and never
 * sent); on create `status` is not shown (new sites start ACTIVE) and never sent.
 */
export const siteFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(1, { message: 'Ingresa el código.' })
      .regex(SITE_CODE_PATTERN, {
        message: 'Usa el formato LIM-01 (2 a 5 letras, guion y 2 o 3 números).',
      }),
    ...siteFields,
    status: z.enum(SITE_STATUSES),
  })
  .superRefine(coordinatesTogether);
export type SiteFormInput = z.input<typeof siteFormSchema>;
export type SiteFormData = z.output<typeof siteFormSchema>;

const str = (value: string | number | null) => (value === null ? '' : String(value));

/** Empty form for a new site (database defaults pre-filled). */
export function newSiteFormValues(): SiteFormInput {
  return {
    code: '',
    name: '',
    address: '',
    reference: '',
    district: '',
    province: SITE_DEFAULTS.province,
    department: SITE_DEFAULTS.department,
    latitude: '',
    longitude: '',
    mapsUrl: '',
    phone: '',
    email: '',
    checkInOpensMinutesBefore: str(SITE_DEFAULTS.checkInOpensMinutesBefore),
    lateToleranceMinutes: str(SITE_DEFAULTS.lateToleranceMinutes),
    paymentGraceDays: str(SITE_DEFAULTS.paymentGraceDays),
    dueSoonReminderDays: str(SITE_DEFAULTS.dueSoonReminderDays),
    makeupCreditDays: str(SITE_DEFAULTS.makeupCreditDays),
    sendAttendanceEmails: SITE_DEFAULTS.sendAttendanceEmails,
    status: 'ACTIVE',
  };
}

/** Form values of an existing site. */
export function siteFormValues(site: SiteDto): SiteFormInput {
  return {
    code: site.code,
    name: site.name,
    address: site.address,
    reference: str(site.reference),
    district: site.district,
    province: site.province,
    department: site.department,
    latitude: str(site.latitude),
    longitude: str(site.longitude),
    mapsUrl: str(site.mapsUrl),
    phone: str(site.phone),
    email: str(site.email),
    checkInOpensMinutesBefore: str(site.checkInOpensMinutesBefore),
    lateToleranceMinutes: str(site.lateToleranceMinutes),
    paymentGraceDays: str(site.paymentGraceDays),
    dueSoonReminderDays: str(site.dueSoonReminderDays),
    makeupCreditDays: str(site.makeupCreditDays),
    sendAttendanceEmails: site.sendAttendanceEmails,
    status: site.status,
  };
}

export function toSiteCreatePayload(data: SiteFormData): SiteCreateInput {
  const { status: _status, ...input } = data;
  return input;
}

type EditableKey = Exclude<keyof SiteFormData, 'code' | 'latitude' | 'longitude'>;
const EDITABLE_KEYS: readonly EditableKey[] = [
  'name',
  'address',
  'reference',
  'district',
  'province',
  'department',
  'mapsUrl',
  'phone',
  'email',
  'checkInOpensMinutesBefore',
  'lateToleranceMinutes',
  'paymentGraceDays',
  'dueSoonReminderDays',
  'makeupCreditDays',
  'sendAttendanceEmails',
  'status',
];

/**
 * PATCH body with the changed fields only (the API answers 400 to an empty patch, so the
 * caller skips the request when this is empty). Coordinates always travel together.
 */
export function toSiteUpdatePayload(site: SiteDto, data: SiteFormData): SiteUpdateInput {
  const patch: Record<string, unknown> = {};
  for (const key of EDITABLE_KEYS) {
    if (data[key] !== site[key]) patch[key] = data[key];
  }
  if (data.latitude !== site.latitude || data.longitude !== site.longitude) {
    patch.latitude = data.latitude;
    patch.longitude = data.longitude;
  }
  return patch as SiteUpdateInput;
}
