'use client';

import { can, RETENTION_POLICY } from '@alq/shared';
import { ShieldAlert } from 'lucide-react';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import { formatCount } from '@/lib/format';
import { useClampPage, useListParams } from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { useRetentionUpcoming } from '@/lib/retention/retention-api';
import { useActiveSite } from '@/lib/site/site-context';
import { RetentionRow } from './retention-row';

const LIST = {};

/**
 * `/admin/datos-por-anonimizar` (F24): the students that the daily job (B19) will anonymize,
 * in its order. The notice (in-app + email) only gives the count and the date; here the admin
 * sees who, and can reactivate anyone who comes back before that day.
 */
export function RetentionScreen() {
  const me = useSession();
  if (!can(me.role, 'retention', 'read')) {
    return (
      <div className="mx-auto max-w-lg space-y-3 rounded-xl border border-line bg-surface p-8 text-center">
        <ShieldAlert aria-hidden="true" className="mx-auto size-10 text-accent" />
        <h1 className="text-xl font-bold text-heading">Sin acceso</h1>
        <p className="text-muted">Solo los administradores de la academia ven esta lista.</p>
      </div>
    );
  }
  return <UpcomingList />;
}

function UpcomingList() {
  const { siteId } = useActiveSite();
  const params = useListParams(LIST);
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const list = useRetentionUpcoming({ siteId, page, pageSize });
  useClampPage(page, list.data?.total, pageSize, setPage);
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-heading">Datos por anonimizar</h1>
        <p className="text-muted">
          Alumnos que cumplen {RETENTION_POLICY.studentYears} años desde su baja. Ese día se
          reemplazan sus datos personales (nombre, DNI, fecha de nacimiento, foto y QR) y los de sus
          apoderados sin otros hijos en la academia. Las asistencias y los pagos se conservan sin
          datos personales (Ley 29733).
        </p>
      </header>
      {list.isError ? <Alert tone="error">{errorMessage(list.error)}</Alert> : null}
      {list.isPending ? <Spinner label="Cargando alumnos por anonimizar" /> : null}
      {list.isSuccess && items.length === 0 ? (
        <p className="text-muted">
          No hay alumnos por anonimizar en los próximos {RETENTION_POLICY.noticeDays} días.
        </p>
      ) : null}
      {items.length > 0 && list.data ? (
        <>
          <p className="text-sm text-muted" aria-live="polite">
            {total === 1 ? '1 alumno' : `${formatCount(total)} alumnos`} por anonimizar
          </p>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {items.map((item) => (
              <RetentionRow key={item.id} item={item} today={list.data.today} />
            ))}
          </ul>
        </>
      ) : null}
      <Pagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          params.resetPage();
        }}
      />
    </div>
  );
}
