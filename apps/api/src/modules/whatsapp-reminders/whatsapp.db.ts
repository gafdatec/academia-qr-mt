import { maskWhatsappPhone, whatsappPhone } from '@alq/shared';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { Tx } from '../people/people.db.js';

type Db = Tx | PrismaService['client'];

export interface OverdueChargeRow {
  id: string;
  description: string;
  due_date: string;
  amount: string;
  reminders: number;
}

/**
 * Overdue charges of a student today, oldest first, with their WhatsApp reminder counter. Same
 * overdue rule as everything else (`charge_next_due` / `charge_overdue_amount`: with a payment
 * plan, only the parts already due; the site's grace days apply).
 */
export function overdueCharges(
  db: Db,
  studentId: string,
  today: string,
  graceDays: number,
): Promise<OverdueChargeRow[]> {
  return db.$queryRaw<OverdueChargeRow[]>`
    SELECT x.id, x.description, x.due_date::text AS due_date,
           x.amount::numeric(12, 2)::text AS amount,
           (SELECT count(*)::int FROM charge_reminders r WHERE r.charge_id = x.id) AS reminders
    FROM (
      SELECT c.id, c.description,
             charge_next_due(c.id, c.amount - c.discount, c.amount_paid, c.due_date) AS due_date,
             charge_overdue_amount(c.id, c.amount - c.discount, c.amount_paid, c.due_date,
               ${today}::date - ${graceDays}::int) AS amount
      FROM charges c
      WHERE c.student_id = ${studentId}::uuid AND c.status IN ('PENDING', 'PARTIALLY_PAID')
    ) x
    WHERE x.amount > 0
    ORDER BY x.due_date, x.id
    LIMIT 100`;
}

export interface ReminderGuardian {
  id: string;
  firstName: string;
  lastName: string;
  isPrimary: boolean;
  /** wa.me digits, null = the phone cannot receive WhatsApp. */
  whatsapp: string | null;
}

/**
 * Guardians of the student that receive notices (same rule as the email reminder), primary
 * first then oldest link: the first one is the default recipient.
 */
export async function reminderGuardians(db: Db, studentId: string): Promise<ReminderGuardian[]> {
  const links = await db.studentGuardian.findMany({
    where: {
      studentId,
      receivesNotifications: true,
      guardian: { deletedAt: null, anonymizedAt: null },
    },
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }, { guardianId: 'asc' }],
    select: {
      isPrimary: true,
      guardian: { select: { id: true, firstName: true, lastName: true, phone: true } },
    },
  });
  return links.map(({ isPrimary, guardian: g }) => ({
    id: g.id,
    firstName: g.firstName,
    lastName: g.lastName,
    isPrimary,
    whatsapp: whatsappPhone(g.phone),
  }));
}

export const maskedOrNull = (digits: string | null) => (digits ? maskWhatsappPhone(digits) : null);
