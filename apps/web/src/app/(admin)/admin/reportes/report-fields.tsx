'use client';

import type { ReportFormat } from '@alq/shared';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useOnline } from '@/lib/offline/online';
import { type ReportRequest, useDownloadReport, useReportGroups } from '@/lib/reports/reports-api';
import { useActiveSite } from '@/lib/site/site-context';

/** Download state of one card: which format runs, the last error and the saved file name. */
export function useCardDownload(today: string) {
  const mutation = useDownloadReport();
  const online = useOnline();
  return {
    online,
    pending: mutation.isPending ? (mutation.variables?.format ?? null) : null,
    error: mutation.isError ? mutation.error : null,
    savedAs: mutation.isSuccess ? mutation.data : null,
    download: (request: ReportRequest, format: ReportFormat) =>
      mutation.mutate({ request, format, today }),
  };
}

export const OFFLINE_HINT = 'Sin conexión: los reportes se descargan con Internet.';

/** "Grupo" filter: groups of the active site scope (site name added with several sites). */
export function GroupSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string | null;
  onChange: (groupId: string | null) => void;
}) {
  const { siteId, sites } = useActiveSite();
  const groups = useReportGroups();
  const withSite = siteId === null && sites.length > 1;
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Grupo</Label>
      <Select
        id={id}
        className="w-auto max-w-72"
        value={value ?? ''}
        disabled={groups.isPending}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">Todos los grupos</option>
        {(groups.data?.items ?? []).map((g) => (
          <option key={g.id} value={g.id}>
            {withSite ? `${g.name} · ${g.site.name}` : g.name}
          </option>
        ))}
      </Select>
      {groups.isError ? (
        <p className="text-xs text-danger">No se pudieron cargar los grupos.</p>
      ) : null}
    </div>
  );
}

/** "Desde" / "Hasta" pair (native date inputs; `max` = today). */
export function DateRangeFields({
  idPrefix,
  from,
  to,
  today,
  onChange,
}: {
  idPrefix: string;
  from: string;
  to: string;
  today: string;
  onChange: (range: { from: string; to: string }) => void;
}) {
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-from`}>Desde</Label>
        <Input
          id={`${idPrefix}-from`}
          type="date"
          value={from}
          max={today}
          onChange={(e) => onChange({ from: e.target.value, to })}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-to`}>Hasta</Label>
        <Input
          id={`${idPrefix}-to`}
          type="date"
          value={to}
          min={from || undefined}
          max={today}
          onChange={(e) => onChange({ from, to: e.target.value })}
        />
      </div>
    </>
  );
}
