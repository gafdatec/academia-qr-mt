import { z } from 'zod';
import { PageQuerySchema } from './auth.js';
import { IsoDateSchema } from './dates.js';
import { BooleanQuerySchema, cleanText } from './text.js';

/**
 * Classes cancelled by the academy (bad weather, …) — B10, ARQUITECTURA §7.3. Each student with
 * an ACTIVE enrollment in the cancelled session gets a makeup credit (clase de recuperación) to
 * attend another class of the same site; the payment date never moves. Absences of the student
 * are never compensated.
 */

/** Default validity of a makeup credit (site setting `makeupCreditDays`). */
export const MAKEUP_CREDIT_DAYS_DEFAULT = 30;
export const MAKEUP_CREDIT_DAYS_MAX = 365;
/** A cancellation may be registered for this many days back / ahead. */
export const CANCELLATION_MAX_DAYS_BACK = 30;
export const CANCELLATION_MAX_DAYS_AHEAD = 60;

const ReasonSchema = cleanText(3, 300);

/**
 * Cancels the session of a group on a date: the whole day (no `groupScheduleId`) or one slot.
 * The group must have a class that weekday.
 */
export const ClassCancellationCreateSchema = z
  .object({
    groupId: z.uuid(),
    sessionDate: IsoDateSchema,
    groupScheduleId: z.uuid().nullable().optional(),
    reason: ReasonSchema,
  })
  .strict();
export type ClassCancellationCreateData = z.output<typeof ClassCancellationCreateSchema>;

/** Undo a cancellation: unused credits are revoked; used ones stay (the class was given). */
export const ClassCancellationRevokeSchema = z.object({ reason: ReasonSchema }).strict();
export type ClassCancellationRevokeData = z.output<typeof ClassCancellationRevokeSchema>;

export const ClassCancellationListQuerySchema = PageQuerySchema.extend({
  groupId: z.uuid().optional(),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  includeRevoked: BooleanQuerySchema,
}).refine((v) => !v.from || !v.to || v.from <= v.to, {
  message: 'must be on or after from',
  path: ['to'],
});
export type ClassCancellationListQuery = z.output<typeof ClassCancellationListQuerySchema>;

export const MAKEUP_CREDIT_STATES = ['AVAILABLE', 'USED', 'EXPIRED', 'REVOKED'] as const;
export type MakeupCreditState = (typeof MAKEUP_CREDIT_STATES)[number];

export interface ClassCancellationDto {
  id: string;
  siteId: string;
  group: { id: string; name: string };
  groupScheduleId: string | null;
  /** HH:MM–HH:MM of the cancelled slot (null = whole day). */
  slot: { startTime: string; endTime: string } | null;
  sessionDate: string;
  reason: string;
  creditsGranted: number;
  creditsUsed: number;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface MakeupCreditDto {
  id: string;
  studentId: string;
  siteId: string;
  state: MakeupCreditState;
  /** Last day it can be used (Lima). */
  expiresOn: string;
  cancellation: { id: string; groupName: string; sessionDate: string; reason: string };
  usedAttendanceId: string | null;
  usedAt: string | null;
  createdAt: string;
}
