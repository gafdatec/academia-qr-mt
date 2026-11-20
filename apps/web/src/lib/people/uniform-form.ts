import {
  addDaysIso,
  UNIFORM_DELIVERY_MAX_DAYS_BACK,
  type UniformDeliveryCreateInput,
  type UniformStatusName,
} from '@alq/shared';
import { z } from 'zod';
import { formatCalendarDate } from '@/lib/people/labels';
import { optionalTextField, textField } from '@/lib/validation/fields';

/** F15 "Registrar entrega" (B13 `UniformDeliveryCreateSchema`). */
export function uniformFormSchema(today: string) {
  const earliest = addDaysIso(today, -UNIFORM_DELIVERY_MAX_DAYS_BACK);
  return z.object({
    /** '' = uniform included in another charge (no UNIFORM charge to link). */
    chargeId: z.string(),
    deliveredOn: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Usa una fecha válida.' })
      .refine((d) => d <= today, { message: 'No puede ser una fecha futura.' })
      .refine((d) => d >= earliest, {
        message: `No puede ser anterior al ${formatCalendarDate(earliest)}.`,
      }),
    items: textField('qué se entregó', 2, 200),
    receivedBy: optionalTextField(2, 120),
    notes: optionalTextField(1, 300),
  });
}
export type UniformFormInput = z.input<ReturnType<typeof uniformFormSchema>>;
export type UniformFormData = z.output<ReturnType<typeof uniformFormSchema>>;

export function newUniformFormValues(today: string, chargeId = ''): UniformFormInput {
  return { chargeId, deliveredOn: today, items: '', receivedBy: '', notes: '' };
}

export function toUniformPayload(data: UniformFormData): UniformDeliveryCreateInput {
  return {
    chargeId: data.chargeId || null,
    deliveredOn: data.deliveredOn,
    items: data.items,
    receivedBy: data.receivedBy,
    notes: data.notes,
  };
}

export const UNIFORM_STATUS_LABELS: Record<UniformStatusName, string> = {
  NONE: 'Sin uniforme registrado',
  PENDING: 'Pendiente de entrega',
  DELIVERED: 'Entregado',
};

export const UNIFORM_STATUS_TONES = {
  NONE: 'muted',
  PENDING: 'warning',
  DELIVERED: 'success',
} as const satisfies Record<UniformStatusName, 'muted' | 'warning' | 'success'>;
