'use client';

import type { ImportIssue } from '@alq/shared';
import { Download } from 'lucide-react';
import { useId, useState } from 'react';
import { Pagination } from '@/components/pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { saveBlob } from '@/lib/browser';
import {
  filterIssues,
  issueMessage,
  issuesCsv,
  issuesCsvName,
  LEVEL_LABELS,
  type LevelFilter,
  type SheetFilter,
  sheetsWithIssues,
} from '@/lib/imports/issues';
import { DEFAULT_PAGE_SIZE, type PageSize } from '@/lib/layout/page-size';

/** Stable keys: two identical issues (same sheet, row, column and code) get #1, #2… */
function withKeys(rows: readonly ImportIssue[]): Array<[string, ImportIssue]> {
  const seen = new Map<string, number>();
  return rows.map((issue) => {
    const base = `${issue.sheet}|${issue.row}|${issue.column}|${issue.code}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return [`${base}#${n}`, issue];
  });
}

/**
 * F17 · problems of the file by sheet / row / column (B15 never sends cell values: the admin
 * opens the Excel at that row). Filters and page are local: the preview is not a URL.
 */
export function IssuesTable({
  title,
  issues,
  fileName,
  truncated = false,
  showLevel = true,
}: {
  title: string;
  issues: readonly ImportIssue[];
  fileName: string;
  truncated?: boolean;
  showLevel?: boolean;
}) {
  const id = useId();
  const [sheet, setSheet] = useState<SheetFilter>('all');
  const [level, setLevel] = useState<LevelFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(DEFAULT_PAGE_SIZE);
  const shown = filterIssues(issues, sheet, level);
  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages);
  const rows = shown.slice((current - 1) * pageSize, current * pageSize);
  const sheets = sheetsWithIssues(issues);

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id={`${id}-title`} className="text-lg font-bold text-heading">
          {title} <span className="font-normal text-muted">({issues.length})</span>
        </h2>
        {issues.length > 0 ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => saveBlob(issuesCsv(issues), issuesCsvName(fileName))}
          >
            <Download aria-hidden="true" />
            Descargar observaciones (CSV)
          </Button>
        ) : null}
      </div>
      {truncated ? (
        <p className="text-sm text-warning">
          Se muestran las primeras {issues.length.toLocaleString('es-PE')} observaciones (los
          totales sí están completos). Corrige estas y vuelve a subir el archivo.
        </p>
      ) : null}

      {issues.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-6 text-center text-muted">
          Sin observaciones.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor={`${id}-sheet`}>Hoja</Label>
              <Select
                id={`${id}-sheet`}
                className="w-auto"
                value={sheet}
                onChange={(e) => {
                  setSheet(e.target.value as SheetFilter);
                  setPage(1);
                }}
              >
                <option value="all">Todas</option>
                {sheets.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </div>
            {showLevel ? (
              <div className="space-y-1">
                <Label htmlFor={`${id}-level`}>Tipo</Label>
                <Select
                  id={`${id}-level`}
                  className="w-auto"
                  value={level}
                  onChange={(e) => {
                    setLevel(e.target.value as LevelFilter);
                    setPage(1);
                  }}
                >
                  <option value="all">Todos</option>
                  <option value="error">Errores</option>
                  <option value="warning">Avisos</option>
                </Select>
              </div>
            ) : null}
          </div>

          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">{title}</caption>
              <thead className="border-b border-line text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-semibold">
                    Hoja
                  </th>
                  <th scope="col" className="px-4 py-2 font-semibold">
                    Fila
                  </th>
                  <th scope="col" className="px-4 py-2 font-semibold">
                    Columna
                  </th>
                  {showLevel ? (
                    <th scope="col" className="px-4 py-2 font-semibold">
                      Tipo
                    </th>
                  ) : null}
                  <th scope="col" className="px-4 py-2 font-semibold">
                    Qué pasa
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {withKeys(rows).map(([key, issue]) => (
                  <tr key={key}>
                    <td className="px-4 py-2 whitespace-nowrap text-ink">{issue.sheet}</td>
                    <td className="px-4 py-2 tabular-nums text-ink">{issue.row ?? '—'}</td>
                    <td className="px-4 py-2 text-ink">{issue.column ?? '—'}</td>
                    {showLevel ? (
                      <td className="px-4 py-2">
                        <Badge tone={issue.level === 'error' ? 'danger' : 'warning'}>
                          {LEVEL_LABELS[issue.level]}
                        </Badge>
                      </td>
                    ) : null}
                    <td className="px-4 py-2 text-ink">{issueMessage(issue)}</td>
                  </tr>
                ))}
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={showLevel ? 5 : 4} className="px-4 py-6 text-center text-muted">
                      Ninguna observación con estos filtros.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <Pagination
            page={current}
            pageSize={pageSize}
            total={shown.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      )}
    </section>
  );
}
