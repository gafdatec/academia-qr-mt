import { Prisma } from '@alq/database';

/** Spanish (Peru) labels of the values exported in B12 reports (UI text). */
export const STUDENT_STATUS: Record<string, string> = {
  ACTIVE: 'Activo',
  SUSPENDED: 'Suspendido',
  WITHDRAWN: 'Retirado',
};

export const ENROLLMENT_STATUS: Record<string, string> = {
  ACTIVE: 'Activa',
  PAUSED: 'Pausada',
  ENDED: 'Finalizada',
};

export const ATTENDANCE_STATUS: Record<string, string> = {
  PRESENT: 'Presente',
  LATE: 'Tardanza',
  EXCUSED: 'Justificada',
  ABSENT: 'Ausente',
};

export const ATTENDANCE_METHOD: Record<string, string> = { QR: 'QR', MANUAL: 'Manual' };

export const PAYMENT_METHOD: Record<string, string> = {
  CASH: 'Efectivo',
  YAPE: 'Yape',
  PLIN: 'Plin',
  BANK_TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  OTHER: 'Otro',
};

export const PAYMENT_STATUS: Record<string, string> = { VALID: 'Válido', VOIDED: 'Anulado' };

export const ACCOUNT_STATUS: Record<string, string> = {
  OVERDUE: 'Vencido',
  DUE_SOON: 'Por vencer',
  UP_TO_DATE: 'Al día',
};

export const label = (map: Record<string, string>, value: string | null): string | null =>
  value === null ? null : (map[value] ?? value);

/** "Apellidos, Nombres" (rosters sort by last name). */
export const personName = (lastName: string, firstName: string) => `${lastName}, ${firstName}`;

/**
 * Primary guardian of student `s` (B11 rule: marked primary, else the oldest link; deleted
 * guardians skipped) as a lateral join `pg(name, phone)`. Never email or address (decision 19).
 */
export const PRIMARY_GUARDIAN = Prisma.sql`LEFT JOIN LATERAL (
    SELECT gg.last_name || ', ' || gg.first_name AS name, gg.phone
    FROM student_guardians sg JOIN guardians gg ON gg.id = sg.guardian_id
    WHERE sg.student_id = s.id AND gg.deleted_at IS NULL
    ORDER BY sg.is_primary DESC, sg.created_at, sg.guardian_id
    LIMIT 1) pg ON TRUE`;

/** Current groups of student `s` (ACTIVE or PAUSED enrollments, live groups). */
export const CURRENT_GROUPS = Prisma.sql`(
    SELECT string_agg(gr.name, ', ' ORDER BY gr.name)
    FROM enrollments e JOIN groups gr ON gr.id = e.group_id
    WHERE e.student_id = s.id AND e.status IN ('ACTIVE', 'PAUSED') AND gr.deleted_at IS NULL)`;
