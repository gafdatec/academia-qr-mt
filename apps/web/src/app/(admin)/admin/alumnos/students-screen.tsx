'use client';

import { can, limaToday, type StudentDto, type StudentStatusName } from '@alq/shared';
import { Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { FilterChips } from '@/components/filter-chips';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import {
  enumParam,
  flagParam,
  useClampPage,
  useListParams,
  useSessionText,
} from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { fullName } from '@/lib/people/labels';
import { studentRecordHref } from '@/lib/people/record-links';
import { useStudentsList } from '@/lib/people/students-api';
import { useActiveSite } from '@/lib/site/site-context';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { StudentCreateDialog } from './student-create-dialog';
import { StudentRow } from './student-row';

const STATUS_OPTIONS: readonly { value: StudentStatusName | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Todos' },
  { value: 'ACTIVE', label: 'Activos' },
  { value: 'SUSPENDED', label: 'Suspendidos' },
  { value: 'WITHDRAWN', label: 'Retirados' },
];

/** F19 · page and filters in the URL; the search text stays in this tab (never in the URL). */
const LIST = {
  status: enumParam(
    'estado',
    STATUS_OPTIONS.map((o) => o.value),
    'ACTIVE',
  ),
  includeDeleted: flagParam('eliminados'),
  uniformPending: flagParam('uniforme'),
};

/** Students of the active site (B6). Writing is shown to SYSTEM/SITE_ADMIN; the API decides. */
export function StudentsScreen() {
  const me = useSession();
  const canWrite = can(me.role, 'students', 'write');
  const isSystem = me.role === 'SYSTEM_ADMIN';
  const { siteId, site, sites, fixed } = useActiveSite();

  const [q, setQ] = useSessionText('alumnos');
  const params = useListParams(LIST);
  const { status, includeDeleted, uniformPending } = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const search = useDebouncedValue(q, 300);
  const list = useStudentsList({
    q: search,
    status,
    includeDeleted,
    uniformPending,
    page,
    pageSize,
  });
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<StudentDto | null>(null);
  const today = limaToday();
  useClampPage(page, list.data?.total, pageSize, setPage);

  return (
    <div className="space-y-5">
      <header data-tour="page-header" className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">Alumnos</h1>
          <p className="text-muted">
            {site ? `Local ${site.code} · ${site.name}` : 'Todos los locales a tu cargo'}
          </p>
        </div>
        {canWrite ? (
          <Button
            data-tour="page-action"
            onClick={() => {
              setCreated(null);
              setCreating(true);
            }}
          >
            <Plus aria-hidden="true" />
            Nuevo alumno
          </Button>
        ) : null}
      </header>

      {created ? (
        <Alert tone="success">
          <p>
            Se registró a {fullName(created)}.{' '}
            <Link href={studentRecordHref(created.id)} className="font-semibold underline">
              Abrir su ficha
            </Link>{' '}
            para agregar su foto, más apoderados o su cuenta.
          </p>
        </Alert>
      ) : null}

      <div
        data-tour="page-filters"
        className="space-y-3 xl:flex xl:flex-wrap xl:items-center xl:gap-x-6 xl:gap-y-3 xl:space-y-0"
      >
        <div className="relative max-w-xl xl:w-96 xl:flex-none">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
          />
          <Input
            type="search"
            aria-label="Buscar alumno por nombre o documento"
            placeholder="Nombre o DNI"
            value={q}
            maxLength={80}
            onChange={(event) => {
              setQ(event.target.value);
              params.resetPage();
            }}
            className="pl-9"
          />
        </div>
        <FilterChips
          legend="Estado del alumno"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(value) => params.set({ status: value })}
        />
        <Checkbox
          label="Uniforme pendiente"
          hint="Alumnos con un cargo de uniforme que todavía no se les entregó."
          checked={uniformPending}
          onChange={(event) => params.set({ uniformPending: event.target.checked })}
        />
        {isSystem ? (
          <Checkbox
            label="Ver eliminados"
            checked={includeDeleted}
            onChange={(event) => params.set({ includeDeleted: event.target.checked })}
          />
        ) : null}
      </div>

      {list.isPending ? (
        <div className="flex justify-center py-10 text-heading">
          <Spinner className="size-8" label="Cargando alumnos" />
        </div>
      ) : list.isError ? (
        <Alert tone="error">
          <p>{errorMessage(list.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => list.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : list.data.items.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-8 text-center text-muted">
          {uniformPending && !search
            ? 'Ningún alumno tiene el uniforme pendiente de entrega.'
            : search || status !== 'ALL' || uniformPending
              ? 'Ningún alumno coincide con los filtros.'
              : 'Todavía no hay alumnos registrados.'}
        </p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted" aria-live="polite">
            {list.data.total === 1 ? '1 alumno' : `${list.data.total} alumnos`}
          </p>
          <ul
            data-tour="page-list"
            className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface"
          >
            {list.data.items.map((student) => (
              <li key={student.id}>
                <StudentRow student={student} today={today} showSite={!fixed && siteId === null} />
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={list.data.total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              params.resetPage();
            }}
          />
        </div>
      )}

      {canWrite ? (
        <StudentCreateDialog
          open={creating}
          defaultSiteId={siteId ?? (sites.length === 1 ? (sites[0]?.id ?? null) : null)}
          sites={sites}
          onClose={() => setCreating(false)}
          onCreated={(student) => {
            setCreating(false);
            setCreated(student);
          }}
        />
      ) : null}
    </div>
  );
}
