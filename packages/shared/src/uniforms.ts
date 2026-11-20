import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { cleanText } from './text.js';

/**
 * B13 uniform deliveries (client feedback of 16-nov-2026): who handed the uniform to whom and
 * when, so there is no doubt later. Independent of the payment: it may be delivered with a
 * balance still owed. Never deleted: a mistake is revoked with a reason.
 */
export const UNIFORM_DELIVERY_MAX_DAYS_BACK = 366;

export const UniformDeliveryCreateSchema = z
  .object({
    /** The UNIFORM charge being delivered (optional: uniforms included in another charge). */
    chargeId: z.uuid().nullable().optional(),
    /** Defaults to today (Lima); never in the future. */
    deliveredOn: IsoDateSchema.optional(),
    items: cleanText(2, 200),
    receivedBy: cleanText(2, 120).nullable().optional(),
    notes: cleanText(1, 300).nullable().optional(),
  })
  .strict();
export type UniformDeliveryCreateInput = z.input<typeof UniformDeliveryCreateSchema>;
export type UniformDeliveryCreateData = z.output<typeof UniformDeliveryCreateSchema>;

export const UniformDeliveryRevokeSchema = z.object({ reason: cleanText(3, 300) }).strict();
export type UniformDeliveryRevokeData = z.output<typeof UniformDeliveryRevokeSchema>;

export interface UniformDeliveryDto {
  id: string;
  studentId: string;
  chargeId: string | null;
  deliveredOn: string;
  items: string;
  receivedBy: string | null;
  /** Staff only (null for families). */
  notes: string | null;
  deliveredBy: { id: string; firstName: string; lastName: string } | null;
  revokedAt: string | null;
  revokeReason: string | null;
  createdAt: string;
}

export const UNIFORM_STATUSES = ['NONE', 'PENDING', 'DELIVERED'] as const;
/** NONE = nothing charged or delivered; PENDING = a uniform charge without a live delivery. */
export type UniformStatusName = (typeof UNIFORM_STATUSES)[number];

/** `GET /students/:id/uniform-deliveries`. */
export interface StudentUniformDto {
  studentId: string;
  status: UniformStatusName;
  /** UNIFORM charges (not waived) still waiting for their delivery. */
  pendingCharges: Array<{ id: string; description: string; balance: string }>;
  /** Most recent first, revoked ones included. */
  deliveries: UniformDeliveryDto[];
}
