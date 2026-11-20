'use client';

import type { StudentDto, StudentUniformDto, UniformDeliveryDto } from '@alq/shared';
import { Ban, PackageCheck, Shirt } from 'lucide-react';
import { useState } from 'react';
import { ReasonDialog } from '@/components/billing/reason-dialog';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { formatMoney } from '@/lib/format';
import { formatCalendarDate, fullName } from '@/lib/people/labels';
import { UNIFORM_STATUS_LABELS, UNIFORM_STATUS_TONES } from '@/lib/people/uniform-form';
import { useRevokeDelivery, useStudentUniform } from '@/lib/people/uniforms-api';
import { UniformDeliverDialog } from './uniform-deliver-dialog';

/**
 * F15 uniform card of the student record (B13): pending (a uniform charge without delivery) or
 * delivered on … by …, with "Registrar entrega" and "Anular" (audited reason) for writers.
 */
export function StudentUniform({
  student,
  canWrite,
  onDone,
}: {
  student: StudentDto;
  canWrite: boolean;
  onDone: (message: string) => void;
}) {
  const uniform = useStudentUniform(student.id);
  const revoke = useRevokeDelivery();
  const [delivering, setDelivering] = useState<{
    uniform: StudentUniformDto;
    chargeId: string;
  } | null>(null);
  const [revoking, setRevoking] = useState<UniformDeliveryDto | null>(null);

  return (
    <section className="space-y-3" aria-labelledby="student-uniform-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="student-uniform-title"
          className="flex items-center gap-2 text-lg font-bold text-heading"
        >
          <Shirt aria-hidden="true" className="size-5" />
          Uniforme
        </h2>
        {uniform.data ? (
          <Badge tone={UNIFORM_STATUS_TONES[uniform.data.status]}>
            {UNIFORM_STATUS_LABELS[uniform.data.status]}
          </Badge>
        ) : null}
      </div>
      {uniform.isPending ? (
        <Spinner label="Cargando uniforme" />
      ) : uniform.isError ? (
        <Alert tone="error">
          <p>{errorMessage(uniform.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => uniform.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : (
        <>
          {uniform.data.pendingCharges.length > 0 ? (
            <ul className="space-y-2">
              {uniform.data.pendingCharges.map((charge) => (
                <li
                  key={charge.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm"
                >
                  <span className="min-w-0 text-ink">
                    <strong>{charge.description}</strong> · sin entregar
                    {charge.balance !== '0.00'
                      ? ` · falta pagar ${formatMoney(charge.balance)}`
                      : ''}
                  </span>
                  {canWrite ? (
                    <Button
                      size="sm"
                      onClick={() => setDelivering({ uniform: uniform.data, chargeId: charge.id })}
                    >
                      <PackageCheck aria-hidden="true" />
                      Registrar entrega
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : uniform.data.status === 'NONE' ? (
            <p className="text-sm text-muted">No tiene cargo de uniforme ni entregas.</p>
          ) : null}
          <Deliveries
            deliveries={uniform.data.deliveries}
            onRevoke={
              canWrite
                ? (d) => {
                    revoke.reset();
                    setRevoking(d);
                  }
                : undefined
            }
          />
          {canWrite && uniform.data.pendingCharges.length === 0 ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setDelivering({ uniform: uniform.data, chargeId: '' })}
            >
              <PackageCheck aria-hidden="true" />
              Registrar entrega
            </Button>
          ) : null}
        </>
      )}
      {canWrite ? (
        <>
          <UniformDeliverDialog
            target={delivering}
            studentId={student.id}
            onClose={() => setDelivering(null)}
            onSaved={(d) => {
              setDelivering(null);
              onDone(
                `Se registró la entrega de uniforme a ${fullName(student)} (${formatCalendarDate(d.deliveredOn)}).`,
              );
            }}
          />
          <ReasonDialog
            open={revoking !== null}
            title="Anular entrega de uniforme"
            confirmLabel="Anular entrega"
            hint="Queda en la auditoría. Ejemplo: se registró en el alumno equivocado."
            pending={revoke.isPending}
            error={revoke.error}
            onClose={() => setRevoking(null)}
            onConfirm={(reason) => {
              if (!revoking) return;
              revoke.mutate(
                { deliveryId: revoking.id, reason },
                {
                  onSuccess: () => {
                    setRevoking(null);
                    onDone('Se anuló la entrega de uniforme. El cargo vuelve a figurar pendiente.');
                  },
                },
              );
            }}
          >
            {revoking ? (
              <p>
                La entrega del {formatCalendarDate(revoking.deliveredOn)} ({revoking.items}) quedará
                anulada. No se borra: se conserva con el motivo.
              </p>
            ) : null}
          </ReasonDialog>
        </>
      ) : null}
    </section>
  );
}

function Deliveries({
  deliveries,
  onRevoke,
}: {
  deliveries: readonly UniformDeliveryDto[];
  onRevoke?: (delivery: UniformDeliveryDto) => void;
}) {
  if (deliveries.length === 0) return null;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line text-sm">
      {deliveries.map((d) => {
        const revoked = d.revokedAt !== null;
        return (
          <li key={d.id} className="flex flex-wrap items-start gap-2 p-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className={revoked ? 'text-muted line-through' : 'font-semibold text-ink'}>
                Entregado el {formatCalendarDate(d.deliveredOn)}
                {d.deliveredBy ? ` por ${fullName(d.deliveredBy)}` : ''}
              </p>
              <p className="text-muted">
                {d.items}
                {d.receivedBy ? ` · recibió ${d.receivedBy}` : ''}
              </p>
              {d.notes ? <p className="text-muted">Nota: {d.notes}</p> : null}
              {revoked ? (
                <p className="text-muted">
                  <Badge tone="muted">Anulada</Badge> {d.revokeReason}
                </p>
              ) : null}
            </div>
            {!revoked && onRevoke ? (
              <Button size="sm" variant="ghost" onClick={() => onRevoke(d)}>
                <Ban aria-hidden="true" />
                Anular
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
