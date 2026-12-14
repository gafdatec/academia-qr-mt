'use client';

import type { DebtorDto } from '@alq/shared';
import Link from 'next/link';
import { WhatsappReminderButton } from '@/components/billing/whatsapp-reminder-button';
import { ListSkeleton } from '@/components/loading/skeletons';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/errors';
import { debtorReminderLine, debtorWhatsappBlocker } from '@/lib/billing/whatsapp';
import { useDebtors } from '@/lib/billing/whatsapp-api';
import { formatMoney } from '@/lib/format';
import { useClampPage, useListParams } from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { formatCalendarDate, fullName } from '@/lib/people/labels';
import { studentRecordHref } from '@/lib/people/record-links';
import { useActiveSite } from '@/lib/site/site-context';
import { WhatsappTemplateAction } from './whatsapp-template-dialog';

const LIST = {};

/**
 * F39 · "Deudores" view of `/admin/pagos` (B37 `GET /debtors`): one row per student with overdue
 * money, largest debt first, with "Recordar por WhatsApp" and the reminder counter.
 */
export function DebtorsPanel({ onReminded }: { onReminded: (message: string) => void }) {
  const { siteId, sites } = useActiveSite();
  const { page, setPage, resetPage } = useListParams(LIST);
  const [pageSize, setPageSize] = usePageSize();
  const list = useDebtors(page, pageSize);
  useClampPage(page, list.data?.total, pageSize, setPage);
  const codeOf = (id: string) =>
    siteId === null && sites.length > 1 ? sites.find((s) => s.id === id)?.code : undefined;

  return (
    <section className="space-y-3" aria-label="Deudores">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted" aria-live="polite">
          {list.data
            ? list.data.total === 0
              ? 'Nadie tiene pagos vencidos.'
              : `${list.data.total} ${list.data.total === 1 ? 'alumno debe' : 'alumnos deben'} ${formatMoney(list.data.totalOverdue)} vencidos.`
            : ' '}
        </p>
        <WhatsappTemplateAction />
      </div>
      {list.isPending ? (
        <ListSkeleton label="Cargando deudores" />
      ) : list.isError ? (
        <Alert tone="error">
          <p>{errorMessage(list.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => list.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : list.data.items.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-8 text-center text-muted">
          No hay pagos vencidos. ¡Todo al día!
        </p>
      ) : (
        <div className="space-y-4">
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {list.data.items.map((debtor) => (
              <DebtorRow
                key={debtor.studentId}
                debtor={debtor}
                siteCode={codeOf(debtor.siteId)}
                onReminded={onReminded}
              />
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={list.data.total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              resetPage();
            }}
          />
        </div>
      )}
    </section>
  );
}

function DebtorRow({
  debtor,
  siteCode,
  onReminded,
}: {
  debtor: DebtorDto;
  siteCode?: string;
  onReminded: (message: string) => void;
}) {
  const name = fullName(debtor);
  const blocker = debtorWhatsappBlocker(debtor);
  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <div className="min-w-0 grow basis-72 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <Link
            href={studentRecordHref(debtor.studentId)}
            className="font-semibold break-words text-heading underline-offset-2 hover:underline"
          >
            {name}
          </Link>
          {siteCode ? <Badge tone="neutral">{siteCode}</Badge> : null}
        </p>
        <p className="text-sm text-ink">
          {debtor.overdueCharges}{' '}
          {debtor.overdueCharges === 1 ? 'cuota vencida' : 'cuotas vencidas'} · desde el{' '}
          {formatCalendarDate(debtor.oldestDueDate)}
        </p>
        <p className="text-sm text-muted">{debtorReminderLine(debtor)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-heading tabular-nums">
          {formatMoney(debtor.overdueAmount)}
        </span>
        <WhatsappReminderButton
          studentId={debtor.studentId}
          studentName={name}
          onDone={onReminded}
          disabledReason={blocker}
        />
      </div>
      {blocker ? <p className="basis-full text-sm text-muted">{blocker}</p> : null}
    </li>
  );
}
