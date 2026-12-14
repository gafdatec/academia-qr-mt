'use client';

import { can, type StudentAccountDto, type StudentDto } from '@alq/shared';
import { FilePlus2, HandCoins, Wallet } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useBillingActions } from '@/components/billing/billing-actions';
import { ChargeRow, PaymentRow } from '@/components/billing/billing-rows';
import { DebtReminderButton } from '@/components/billing/debt-reminder-button';
import { WhatsappReminderButton } from '@/components/billing/whatsapp-reminder-button';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import { useStudentAccount } from '@/lib/billing/billing-api';
import { hasOverdue } from '@/lib/billing/debt-reminders';
import { ACCOUNT_STATUS_LABELS, ACCOUNT_STATUS_TONES } from '@/lib/billing/labels';
import { discountLabel, paymentDayLabel } from '@/lib/catalog/labels';
import { formatMoney } from '@/lib/format';
import { formatCalendarDate, fullName } from '@/lib/people/labels';

/** Student account (B10 `GET /students/:id/billing`): fees, charges, payments, credit. */
export function StudentBilling({ student }: { student: StudentDto }) {
  const me = useSession();
  const canWrite = can(me.role, 'billing', 'write') && student.deletedAt === null;
  const account = useStudentAccount(student.id);
  // F16: the three admin roles (GENERAL_ADMIN included) may email the overdue debt.
  const canRemind =
    can(me.role, 'billing', 'remind') &&
    student.deletedAt === null &&
    hasOverdue(account.data?.overdueAmount);
  const [notice, setNotice] = useState<ReactNode>(null);
  const actions = useBillingActions(setNotice);
  const picked = {
    id: student.id,
    firstName: student.firstName,
    lastName: student.lastName,
    siteId: student.site.id,
  };

  return (
    <section
      data-tour="student-billing"
      className="space-y-4"
      aria-labelledby="student-billing-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="student-billing-title"
          className="flex items-center gap-2 text-lg font-bold text-heading"
        >
          <Wallet aria-hidden="true" className="size-5" />
          Cuotas y pagos
        </h2>
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => actions.charge(picked)}>
              <FilePlus2 aria-hidden="true" />
              Nuevo cargo
            </Button>
            <Button size="sm" onClick={() => actions.pay({ student: picked })}>
              <HandCoins aria-hidden="true" />
              Registrar pago
            </Button>
          </div>
        ) : null}
      </div>
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {account.isPending ? (
        <Spinner label="Cargando cuenta" />
      ) : account.isError ? (
        <Alert tone="error">
          <p>{errorMessage(account.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => account.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : (
        <AccountBody
          account={account.data}
          onPay={canWrite ? (chargeId) => actions.pay({ student: picked, chargeId }) : undefined}
          actions={canWrite ? actions : null}
          reminders={
            canRemind ? (
              // F39: next to what is overdue, so the header keeps "Registrar pago" in view (F18).
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted">Recordar lo vencido:</span>
                <WhatsappReminderButton
                  studentId={student.id}
                  studentName={fullName(student)}
                  onDone={setNotice}
                />
                <DebtReminderButton
                  studentId={student.id}
                  studentName={fullName(student)}
                  overdueAmount={account.data.overdueAmount}
                  onDone={setNotice}
                />
              </div>
            ) : null
          }
        />
      )}
      {canWrite ? actions.dialogs : null}
    </section>
  );
}

function AccountBody({
  account,
  onPay,
  actions,
  reminders,
}: {
  account: StudentAccountDto;
  onPay?: (chargeId: string) => void;
  actions: ReturnType<typeof useBillingActions> | null;
  /** F39: "Recordar por WhatsApp" and the debt email, only with overdue money. */
  reminders?: ReactNode;
}) {
  const fees = account.enrollments.filter((e) => e.status !== 'ENDED' && e.feePlan);
  return (
    <div className="space-y-4">
      <dl className="grid gap-3 rounded-lg bg-mist p-3 text-sm sm:grid-cols-4">
        <Tile label="Estado">
          <Badge tone={ACCOUNT_STATUS_TONES[account.status]}>
            {ACCOUNT_STATUS_LABELS[account.status]}
          </Badge>
        </Tile>
        <Tile label="Pendiente">{formatMoney(account.pendingAmount)}</Tile>
        <Tile label="Vencido">
          {account.overdueCharges > 0
            ? `${formatMoney(account.overdueAmount)} (${account.overdueCharges})`
            : 'Nada'}
        </Tile>
        <Tile label={account.creditBalance !== '0.00' ? 'Saldo a favor' : 'Próximo vencimiento'}>
          {account.creditBalance !== '0.00'
            ? formatMoney(account.creditBalance)
            : account.nextDueDate
              ? `${formatCalendarDate(account.nextDueDate)}${account.nextDueAmount ? ` · ${formatMoney(account.nextDueAmount)}` : ''}`
              : '—'}
        </Tile>
      </dl>
      {reminders}

      {fees.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {fees.map((e) => {
            const discount = discountLabel(e, formatMoney);
            return (
              <li key={e.enrollmentId} className="text-ink">
                <strong>{e.groupName}</strong> · {e.feePlan?.name}{' '}
                {e.netMonthlyFee ? `· ${formatMoney(e.netMonthlyFee)} al mes` : ''}
                {discount ? ` (descuento ${discount})` : ''} · paga el{' '}
                {paymentDayLabel(e.billingAnchorDate)}
                {e.status === 'PAUSED' ? ' · pausada (no genera cuotas)' : ''}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          Sin matrícula con plan de cuota: no genera mensualidades.
        </p>
      )}

      <div className="space-y-2">
        <h3 className="font-semibold text-heading">Cuotas y cargos</h3>
        {account.charges.length === 0 ? (
          <p className="text-sm text-muted">Todavía no tiene cuotas.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {account.charges.map((charge) => (
              <ChargeRow
                key={charge.id}
                charge={charge}
                showStudent={false}
                onPay={onPay ? () => onPay(charge.id) : undefined}
                onPlan={actions ? () => actions.plan(charge) : undefined}
                onWaive={actions ? () => actions.waive(charge) : undefined}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold text-heading">Últimos pagos</h3>
        {account.payments.length === 0 ? (
          <p className="text-sm text-muted">Todavía no registra pagos.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {account.payments.map((payment) => (
              <PaymentRow
                key={payment.id}
                payment={payment}
                showStudent={false}
                onVoid={actions ? () => actions.void(payment) : undefined}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Tile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-semibold text-muted uppercase">{label}</dt>
      <dd className="font-semibold text-ink">{children}</dd>
    </div>
  );
}
