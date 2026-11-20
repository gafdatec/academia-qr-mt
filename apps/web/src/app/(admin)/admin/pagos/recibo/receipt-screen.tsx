'use client';

import { type ChargeDto, limaToday, type PaymentDto } from '@alq/shared';
import { ArrowLeft, Printer } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Receipt, receiptFromPayment } from '@/components/billing/receipt';
import { RecordNotFound } from '@/components/people/record-not-found';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import { useCharges, usePayment } from '@/lib/billing/billing-api';
import { BILLING_HREF } from '@/lib/billing/labels';
import { readRecordId, studentRecordHref } from '@/lib/people/record-links';

/** `/admin/pagos/recibo?id=…`: printable receipt of one payment (browser print / PDF). */
export function ReceiptScreen() {
  const me = useSession();
  const id = readRecordId(useSearchParams());
  const payment = usePayment(id);
  if (
    id === null ||
    (payment.isError && isApiError(payment.error) && payment.error.status === 404)
  ) {
    return (
      <RecordNotFound backHref={BILLING_HREF}>
        No encontramos este pago. Puede que pertenezca a un local que no tienes a cargo.
      </RecordNotFound>
    );
  }
  if (payment.isPending) {
    return (
      <div className="flex justify-center py-16 text-heading">
        <Spinner className="size-8" label="Cargando recibo" />
      </div>
    );
  }
  if (payment.isError) {
    return (
      <Alert tone="error">
        <p>{errorMessage(payment.error)}</p>
        <Button variant="secondary" size="sm" onClick={() => payment.refetch()}>
          Reintentar
        </Button>
      </Alert>
    );
  }
  const p = payment.data;
  const site = me.sites.find((s) => s.id === p.siteId) ?? null;
  return (
    <div className="mx-auto max-w-md space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={studentRecordHref(p.student.id)}
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Ficha del alumno
        </Link>
        <Button onClick={() => window.print()}>
          <Printer aria-hidden="true" />
          Imprimir o guardar PDF
        </Button>
      </div>
      <ReceiptWithBalances payment={p} site={site ? { code: site.code, name: site.name } : null} />
      {p.notes ? (
        <p className="rounded-lg bg-surface p-3 text-sm text-muted ring-1 ring-line">
          <strong className="text-ink">Nota interna (no se imprime):</strong> {p.notes}
        </p>
      ) : null}
    </div>
  );
}

/**
 * F15: the receipt says what is still owed on each charge it paid (pago a cuenta). Charges load
 * after the payment; until then (or if one fails) the receipt prints without that line.
 */
function ReceiptWithBalances({
  payment,
  site,
}: {
  payment: PaymentDto;
  site: { code: string; name: string } | null;
}) {
  const charges = useCharges(payment.allocations.map((a) => a.chargeId));
  const loaded = charges.flatMap((q) => (q.data ? [q.data] : [])) as ChargeDto[];
  return <Receipt titleAs="h1" data={receiptFromPayment(payment, site, loaded, limaToday())} />;
}
