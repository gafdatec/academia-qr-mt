import { addDaysIso, limaClock, PAYMENT_MAX_DAYS_BACK } from '@alq/shared';
import type { EmailGate } from '../../infra/mail/email-gate.js';
import type { Tx } from '../people/people.db.js';
import { invalidField } from '../students/students.rules.js';
import type { PaymentRow } from './billing.mapper.js';
import { ddmmyyyy, queueFamilyNotice } from './family-notices.js';

const FUTURE_TOLERANCE_MS = 120_000;

/** Online payments: never in the future, at most PAYMENT_MAX_DAYS_BACK days back (Lima). */
export function checkPaidAt(paidAt: Date, now: Date): void {
  if (paidAt.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    throw invalidField('paidAt', 'must not be in the future');
  }
  const oldest = addDaysIso(limaClock(now).date, -PAYMENT_MAX_DAYS_BACK);
  if (limaClock(paidAt).date < oldest) {
    throw invalidField('paidAt', `must be within the last ${PAYMENT_MAX_DAYS_BACK} days`);
  }
}

/** "Pago recibido": in-app + email receipt to the primary guardian (off by default, B11). */
export function queuePaymentNotice(tx: Tx, row: PaymentRow, siteName: string, gate: EmailGate) {
  const date = ddmmyyyy(limaClock(row.paidAt).date);
  return queueFamilyNotice(
    tx,
    {
      studentId: row.studentId,
      siteId: row.siteId,
      type: 'PAYMENT_RECEIVED',
      template: 'PAYMENT_RECEIPT',
      title: 'Pago recibido',
      body:
        `Recibimos S/ ${row.amount.toFixed(2)} por ${row.student.firstName} ` +
        `${row.student.lastName} el ${date} (recibo ${row.receiptNumber}).`,
      subject: `Recibo ${row.receiptNumber} – ${siteName}`,
      payload: {
        paymentId: row.id,
        receiptNumber: row.receiptNumber,
        studentFirstName: row.student.firstName,
        studentLastName: row.student.lastName,
        siteName,
        amount: row.amount.toFixed(2),
        method: row.method,
        paidOn: limaClock(row.paidAt).date,
        allocations: row.allocations.map((a) => ({
          description: a.charge.description,
          amount: a.amount.toFixed(2),
        })),
      },
      data: { paymentId: row.id, receiptNumber: row.receiptNumber },
      idempotencyKey: `payment:${row.id}`,
      relatedEntity: 'payment',
      relatedId: row.id,
    },
    gate,
  );
}

/** Gap-free receipt number per site: `LIM-01-000123` (UPDATE … RETURNING inside the tx). */
export async function nextReceipt(tx: Tx, siteId: string, siteCode: string): Promise<string> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO sequences (site_id, name, value) VALUES (${siteId}::uuid, 'receipt', 1)
    ON CONFLICT (site_id, name) DO UPDATE SET value = sequences.value + 1
    RETURNING value`;
  const value = rows[0]?.value ?? 1;
  return `${siteCode}-${String(value).padStart(6, '0')}`;
}
