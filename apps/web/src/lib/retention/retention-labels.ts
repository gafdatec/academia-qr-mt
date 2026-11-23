import type { RetentionUpcomingStudentDto } from '@alq/shared';

/** F24 · screen of the students about to be anonymized (B19 notice: count and date only). */
export const RETENTION_HREF = '/admin/datos-por-anonimizar';

const DAY_MS = 86_400_000;

/** Whole days between two Lima calendar dates (`YYYY-MM-DD`). */
export function daysUntil(today: string, date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}

/** "hoy" (the job runs at 04:10), "mañana", "en 12 días". */
export function whenLabel(today: string, date: string): string {
  const days = daysUntil(today, date);
  if (days <= 0) return 'hoy';
  if (days === 1) return 'mañana';
  return `en ${days} días`;
}

export const RETENTION_STATE_LABELS: Record<RetentionUpcomingStudentDto['state'], string> = {
  WITHDRAWN: 'Retirado',
  DELETED: 'Eliminado',
};

/** What stops the anonymization: the clock starts again from the next departure. */
export const RETENTION_UNDO_HINT: Record<RetentionUpcomingStudentDto['state'], string> = {
  WITHDRAWN: 'Si regresa, cámbialo a Activo antes de esa fecha.',
  DELETED: 'Si regresa, restáuralo y déjalo Activo antes de esa fecha.',
};
