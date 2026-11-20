import { z } from 'zod';
import { PageQuerySchema } from './auth.js';
import { BooleanQuerySchema, cleanText, EmailSchema, PhoneSchema } from './text.js';

/** Site code used in receipt numbers, e.g. `LIM-01`. Immutable after creation. */
export const SITE_CODE_PATTERN = /^[A-Z]{2,5}-[0-9]{2,3}$/;

/** Hosts accepted for `mapsUrl` (the web renders it as a link: no javascript:, no lookalikes). */
export const MAPS_URL_HOSTS: readonly string[] = [
  'google.com',
  'www.google.com',
  'maps.google.com',
  'maps.app.goo.gl',
  'goo.gl',
  'openstreetmap.org',
  'www.openstreetmap.org',
];

export const SITE_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type SiteStatus = (typeof SITE_STATUSES)[number];

export const SiteCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(SITE_CODE_PATTERN, { message: 'must look like LIM-01' });

function isMapsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      MAPS_URL_HOSTS.includes(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

const MapsUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(isMapsUrl, { message: 'must be an https Google Maps or OpenStreetMap link' });

const maxSixDecimals = (value: number) => Math.round(value * 1e6) / 1e6 === value;
const LatitudeSchema = z
  .number()
  .min(-90)
  .max(90)
  .refine(maxSixDecimals, { message: 'max 6 decimals' });
const LongitudeSchema = z
  .number()
  .min(-180)
  .max(180)
  .refine(maxSixDecimals, { message: 'max 6 decimals' });

/** Editable fields (everything but `code`, which is immutable). */
const siteFields = {
  name: cleanText(3, 120),
  address: cleanText(5, 200),
  reference: cleanText(1, 200).nullable(),
  district: cleanText(2, 80),
  province: cleanText(2, 80),
  department: cleanText(2, 80),
  latitude: LatitudeSchema.nullable(),
  longitude: LongitudeSchema.nullable(),
  mapsUrl: MapsUrlSchema.nullable(),
  phone: PhoneSchema.nullable(),
  email: EmailSchema.nullable(),
  checkInOpensMinutesBefore: z.int().min(0).max(180),
  lateToleranceMinutes: z.int().min(0).max(120),
  paymentGraceDays: z.int().min(0).max(60),
  dueSoonReminderDays: z.int().min(0).max(30),
  sendAttendanceEmails: z.boolean(),
  /** B10: days a makeup credit (class cancelled by the academy) stays usable. */
  makeupCreditDays: z.int().min(1).max(365),
};

const COORDINATES_PAIR = {
  message: 'latitude and longitude go together',
  path: ['longitude'],
};

/** Province/department and settings fall back to the database defaults when omitted. */
export const SiteCreateSchema = z
  .object({
    code: SiteCodeSchema,
    name: siteFields.name,
    address: siteFields.address,
    district: siteFields.district,
    reference: siteFields.reference.optional(),
    province: siteFields.province.optional(),
    department: siteFields.department.optional(),
    latitude: siteFields.latitude.optional(),
    longitude: siteFields.longitude.optional(),
    mapsUrl: siteFields.mapsUrl.optional(),
    phone: siteFields.phone.optional(),
    email: siteFields.email.optional(),
    checkInOpensMinutesBefore: siteFields.checkInOpensMinutesBefore.optional(),
    lateToleranceMinutes: siteFields.lateToleranceMinutes.optional(),
    paymentGraceDays: siteFields.paymentGraceDays.optional(),
    dueSoonReminderDays: siteFields.dueSoonReminderDays.optional(),
    sendAttendanceEmails: siteFields.sendAttendanceEmails.optional(),
    makeupCreditDays: siteFields.makeupCreditDays.optional(),
  })
  .strict()
  .refine((v) => (v.latitude == null) === (v.longitude == null), COORDINATES_PAIR);
export type SiteCreateInput = z.input<typeof SiteCreateSchema>;
export type SiteCreateData = z.output<typeof SiteCreateSchema>;

/** Partial update. `code` is not accepted (unknown key → 400). Coordinates travel together. */
export const SiteUpdateSchema = z
  .object({
    ...siteFields,
    status: z.enum(SITE_STATUSES),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' })
  .refine(
    (v) => 'latitude' in v === 'longitude' in v && (v.latitude === null) === (v.longitude === null),
    COORDINATES_PAIR,
  );
export type SiteUpdateInput = z.input<typeof SiteUpdateSchema>;
export type SiteUpdateData = z.output<typeof SiteUpdateSchema>;

export const SiteListQuerySchema = PageQuerySchema.extend({
  q: z.string().trim().min(1).max(80).optional(),
  status: z.enum(SITE_STATUSES).optional(),
  /** Honoured for SYSTEM_ADMIN only. */
  includeDeleted: BooleanQuerySchema,
});
export type SiteListQuery = z.output<typeof SiteListQuerySchema>;

export interface SiteDto {
  id: string;
  code: string;
  name: string;
  address: string;
  reference: string | null;
  district: string;
  province: string;
  department: string;
  latitude: number | null;
  longitude: number | null;
  mapsUrl: string | null;
  phone: string | null;
  email: string | null;
  status: SiteStatus;
  checkInOpensMinutesBefore: number;
  lateToleranceMinutes: number;
  paymentGraceDays: number;
  dueSoonReminderDays: number;
  sendAttendanceEmails: boolean;
  makeupCreditDays: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
