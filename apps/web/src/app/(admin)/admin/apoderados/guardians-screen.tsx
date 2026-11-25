'use client';

import type { GuardianDto } from '@alq/shared';
import { ChevronRight, Search } from 'lucide-react';
import Link from 'next/link';
import { Pagination } from '@/components/pagination';
import { PersonAvatar } from '@/components/people/person-avatar';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import { useGuardiansList } from '@/lib/people/guardians-api';
import { DOCUMENT_TYPE_SHORT, fullName } from '@/lib/people/labels';
import { CONSENT_PARAM, guardianRecordHref } from '@/lib/people/record-links';
import { useActiveSite } from '@/lib/site/site-context';
import { useDebouncedValue } from '@/lib/use-debounced-value';

function GuardianRow({ guardian }: { guardian: GuardianDto }) {
  const children = guardian.children.map((c) => c.firstName).join(', ');
  return (
    <Link
      href={guardianRecordHref(guardian.id)}
      className="flex items-center gap-3 p-4 hover:bg-accent-soft/50 focus-visible:bg-accent-soft/50 focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <PersonAvatar person={guardian} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold break-words text-heading">{fullName(guardian)}</span>
          {guardian.deletedAt ? <Badge tone="danger">Eliminado</Badge> : null}
          {guardian.hasAccount ? <Badge tone="neutral">Con cuenta</Badge> : null}
          {!guardian.dataConsentAt && !guardian.deletedAt ? (
            <Badge tone="warning">Autorización pendiente</Badge>
          ) : null}
        </p>
        <p className="text-sm break-all text-muted">
          {DOCUMENT_TYPE_SHORT[guardian.documentType]} {guardian.documentNumber} · {guardian.phone}{' '}
          · {guardian.email}
        </p>
        <p className="text-sm text-ink">
          {children ? `Hijos: ${children}` : <span className="text-muted">Sin alumnos</span>}
        </p>
      </div>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
    </Link>
  );
}

/**
 * F19 · page and filters in the URL; the search text stays in this tab. F17: `?autorizacion=
 * pendiente` = guardians loaded from the Excel without the data consent (dashboard link).
 */
const LIST = {
  includeDeleted: flagParam('eliminados'),
  consent: enumParam(CONSENT_PARAM, ['todas', 'pendiente'], 'todas'),
};

/**
 * Guardians with a child in the active site (B6). They are created together with a student
 * (no "new guardian" button here); the record edits their data, consents and account.
 */
export function GuardiansScreen() {
  const me = useSession();
  const isSystem = me.role === 'SYSTEM_ADMIN';
  const { site } = useActiveSite();
  const [q, setQ] = useSessionText('apoderados');
  const params = useListParams(LIST);
  const { includeDeleted, consent } = params.values;
  const consentPending = consent === 'pendiente';
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const search = useDebouncedValue(q, 300);
  const list = useGuardiansList({ q: search, includeDeleted, consentPending, page, pageSize });
  useClampPage(page, list.data?.total, pageSize, setPage);

  return (
    <div className="space-y-5">
      <header data-tour="page-header" className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">Apoderados</h1>
        <p className="text-muted">
          {site ? `Familias del local ${site.code} · ${site.name}` : 'Familias de tus locales'}.
          Para registrar uno nuevo, hazlo desde la ficha de su hijo.
        </p>
      </header>

      <div
        data-tour="page-filters"
        className="space-y-3 xl:flex xl:flex-wrap xl:items-center xl:gap-x-6 xl:gap-y-3 xl:space-y-0"
      >
        <div className="relative max-w-xl xl:w-[28rem] xl:flex-none">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
          />
          <Input
            type="search"
            aria-label="Buscar apoderado por nombre, documento, celular o correo"
            placeholder="Nombre, DNI, celular o correo"
            value={q}
            maxLength={80}
            onChange={(event) => {
              setQ(event.target.value);
              params.resetPage();
            }}
            className="pl-9"
          />
        </div>
        <Checkbox
          label="Autorización pendiente"
          checked={consentPending}
          onChange={(event) =>
            params.set({ consent: event.target.checked ? 'pendiente' : 'todas' })
          }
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
          <Spinner className="size-8" label="Cargando apoderados" />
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
          {search
            ? 'Ningún apoderado coincide con la búsqueda.'
            : consentPending
              ? 'Ningún apoderado tiene la autorización de datos pendiente.'
              : 'Todavía no hay apoderados.'}
        </p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted" aria-live="polite">
            {list.data.total === 1 ? '1 apoderado' : `${list.data.total} apoderados`}
          </p>
          <ul
            data-tour="page-list"
            className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface"
          >
            {list.data.items.map((guardian) => (
              <li key={guardian.id}>
                <GuardianRow guardian={guardian} />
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
    </div>
  );
}
