'use client';

import {
  type AttendanceDto,
  type AttendanceMethodName,
  type AttendanceStatusName,
  can,
  limaToday,
} from '@alq/shared';
import { QrCode } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CorrectionDialog, type CorrectionTarget } from '@/components/attendance/correction-dialog';
import { FilterChips } from '@/components/filter-chips';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useActiveGroups, useAttendanceList } from '@/lib/attendance/attendance-api';
import { ATTENDANCE_STATUS_LABELS, SCANNER_HREF, STATUS_CHOICES } from '@/lib/attendance/labels';
import { useSession } from '@/lib/auth/session-context';
import { formatLongDate } from '@/lib/format';
import {
  dateParam,
  enumParam,
  idParam,
  useClampPage,
  useListParams,
} from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { fullName } from '@/lib/people/labels';
import { useActiveSite } from '@/lib/site/site-context';
import { AttendanceRow } from './attendance-row';
import { RollCallPicker } from './roll-call-picker';

const STATUS_OPTIONS: readonly { value: AttendanceStatusName | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Todas' },
  ...STATUS_CHOICES.map((s) => ({ value: s, label: ATTENDANCE_STATUS_LABELS[s] })),
];

/** F19 · day, filters and page in the URL (no day = today). */
const LIST = {
  date: dateParam('dia'),
  groupId: idParam('grupo', 'ALL'),
  status: enumParam(
    'estado',
    STATUS_OPTIONS.map((o) => o.value),
    'ALL',
  ),
  method: enumParam<AttendanceMethodName | 'ALL'>('forma', ['ALL', 'QR', 'MANUAL'], 'ALL'),
};

export function correctionTarget(row: AttendanceDto): CorrectionTarget {
  return {
    id: row.id,
    status: row.status,
    studentName: fullName(row.student),
    groupName: row.group.name,
    sessionDate: row.sessionDate,
  };
}

/** `/admin/asistencia`: records of one day at the active site (B8 `GET /attendance`). */
export function AttendanceScreen() {
  const me = useSession();
  const canWrite = can(me.role, 'attendance', 'write');
  const { siteId, site, fixed } = useActiveSite();
  const today = limaToday();
  const params = useListParams(LIST);
  const { groupId, status, method } = params.values;
  const { page, setPage } = params;
  const date = params.values.date || today;
  const [pageSize, setPageSize] = usePageSize();
  const [correcting, setCorrecting] = useState<CorrectionTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const groups = useActiveGroups();
  const validDate = date;
  const list = useAttendanceList({
    date: validDate,
    groupId,
    status,
    method,
    page,
    pageSize,
  });
  const showSite = !fixed && siteId === null;
  useClampPage(page, list.data?.total, pageSize, setPage);

  return (
    <div className="space-y-5">
      <header data-tour="page-header" className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
            Asistencias
          </h1>
          <p className="text-muted">
            {site ? `Local ${site.code} · ${site.name}` : 'Todos los locales a tu cargo'}
          </p>
        </div>
        {canWrite ? (
          <Button asChild>
            <Link href={SCANNER_HREF}>
              <QrCode aria-hidden="true" />
              Abrir escáner
            </Link>
          </Button>
        ) : null}
      </header>

      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <RollCallPicker date={validDate} showSite={showSite} />

      <section
        data-tour="page-filters"
        className="space-y-3 xl:flex xl:flex-wrap xl:items-end xl:gap-x-6 xl:gap-y-3 xl:space-y-0"
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-48">
            <FormField id="attendance-date" label="Día">
              {(c) => (
                <Input
                  {...c}
                  type="date"
                  value={date}
                  max={today}
                  onChange={(event) => params.set({ date: event.target.value })}
                />
              )}
            </FormField>
          </div>
          <div className="w-full sm:w-64">
            <FormField id="attendance-group" label="Grupo">
              {(c) => (
                <Select
                  {...c}
                  value={groupId}
                  onChange={(event) => params.set({ groupId: event.target.value })}
                >
                  <option value="ALL">Todos los grupos</option>
                  {(groups.data?.items ?? []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {showSite ? `${g.site.code} · ` : ''}
                      {g.name}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
          </div>
          <div className="w-full sm:w-44">
            <FormField id="attendance-method" label="Forma de registro">
              {(c) => (
                <Select
                  {...c}
                  value={method}
                  onChange={(event) =>
                    params.set({ method: event.target.value as AttendanceMethodName | 'ALL' })
                  }
                >
                  <option value="ALL">Todas</option>
                  <option value="QR">QR</option>
                  <option value="MANUAL">Manual</option>
                </Select>
              )}
            </FormField>
          </div>
        </div>
        <FilterChips
          legend="Estado de la asistencia"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(value) => params.set({ status: value })}
        />
      </section>

      <h2 className="font-semibold text-heading first-letter:uppercase">
        {formatLongDate(validDate)}
      </h2>
      {list.isPending ? (
        <div className="flex justify-center py-10 text-heading">
          <Spinner className="size-8" label="Cargando asistencias" />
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
          No hay asistencias registradas con estos filtros.
        </p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted" aria-live="polite">
            {list.data.total === 1 ? '1 registro' : `${list.data.total} registros`}
          </p>
          <ul
            data-tour="page-list"
            className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface"
          >
            {list.data.items.map((row) => (
              <li key={row.id}>
                <AttendanceRow
                  row={row}
                  showSite={showSite}
                  onCorrect={canWrite ? (r) => setCorrecting(correctionTarget(r)) : undefined}
                />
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
        <CorrectionDialog
          target={correcting}
          onClose={() => setCorrecting(null)}
          onDone={(message) => {
            setCorrecting(null);
            setNotice(message);
          }}
        />
      ) : null}
    </div>
  );
}
