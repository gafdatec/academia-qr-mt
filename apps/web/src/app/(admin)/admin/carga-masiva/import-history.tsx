'use client';

import type { ImportBatchSummaryDto } from '@alq/shared';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { formatCount, formatDateTime } from '@/lib/format';
import { useImportBatch, useImportsList } from '@/lib/imports/imports-api';
import { useClampPage, useListParams } from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { ImportSummaryCards } from './import-summary';
import { IssuesTable } from './issues-table';

export const HISTORY_ID = 'cargas-anteriores';
/** F19 · only the page in the URL (`?pagina=2`). */
const LIST = {};

function BatchRow({ batch, onOpen }: { batch: ImportBatchSummaryDto; onOpen: () => void }) {
  const by = batch.createdBy ? `${batch.createdBy.firstName} ${batch.createdBy.lastName}` : '—';
  const { students } = batch.summary;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 p-4 text-left hover:bg-accent-soft/50 focus-visible:bg-accent-soft/50 focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold break-all text-heading">{batch.fileName}</p>
        <p className="text-sm text-muted">
          {formatDateTime(batch.createdAt)} · {by}
        </p>
        <p className="text-sm text-ink">
          {formatCount(students.created)} {students.created === 1 ? 'alumno' : 'alumnos'} ·{' '}
          {formatCount(batch.summary.guardians.created)}{' '}
          {batch.summary.guardians.created === 1 ? 'apoderado' : 'apoderados'} ·{' '}
          <span className={students.skipped > 0 ? 'text-danger' : 'text-muted'}>
            {formatCount(students.skipped)} omitidos
          </span>
        </p>
      </div>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
    </button>
  );
}

function BatchDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const batch = useImportBatch(id);
  return (
    <Modal
      open={id !== null}
      onOpenChange={(open) => (open ? null : onClose())}
      title="Detalle de la carga"
      description={
        batch.data ? `${batch.data.fileName} · ${formatDateTime(batch.data.createdAt)}` : undefined
      }
      size="xl"
    >
      {batch.isPending ? (
        <div className="flex justify-center py-8 text-heading">
          <Spinner className="size-8" label="Cargando el detalle" />
        </div>
      ) : batch.isError ? (
        <Alert tone="error">
          <p>{errorMessage(batch.error)}</p>
        </Alert>
      ) : (
        <div className="space-y-6">
          <ImportSummaryCards summary={batch.data.summary} mode="result" />
          <IssuesTable
            title="Filas no cargadas"
            issues={batch.data.skipped}
            fileName={batch.data.fileName}
            showLevel={false}
          />
        </div>
      )}
    </Modal>
  );
}

/** "Cargas anteriores" (B15 `GET /imports`): who loaded which file and what was left out. */
export function ImportHistory() {
  const params = useListParams(LIST);
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const list = useImportsList(page, pageSize);
  useClampPage(page, list.data?.total, pageSize, setPage);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <section
      id={HISTORY_ID}
      data-tour="import-history"
      aria-labelledby={`${HISTORY_ID}-title`}
      className="space-y-3"
    >
      <h2 id={`${HISTORY_ID}-title`} className="text-xl font-bold text-heading">
        Cargas anteriores
      </h2>
      {list.isPending ? (
        <div className="flex justify-center py-8 text-heading">
          <Spinner className="size-8" label="Cargando el historial" />
        </div>
      ) : list.isError ? (
        <Alert tone="error">
          <p>{errorMessage(list.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => list.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : list.data.items.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-6 text-center text-muted">
          Todavía no se cargó ningún archivo.
        </p>
      ) : (
        <div className="space-y-4">
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {list.data.items.map((batch) => (
              <li key={batch.id}>
                <BatchRow batch={batch} onOpen={() => setOpen(batch.id)} />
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
      <BatchDetail id={open} onClose={() => setOpen(null)} />
    </section>
  );
}
