'use client';

import type { ImportPreviewDto } from '@alq/shared';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { formatCount } from '@/lib/format';
import { hasWork } from '@/lib/imports/imports-api';
import { ImportSummaryCards } from './import-summary';
import { IssuesTable } from './issues-table';

const plural = (n: number, one: string, many: string) =>
  `${formatCount(n)} ${n === 1 ? one : many}`;

export function loadLabel(preview: ImportPreviewDto): string {
  if (!hasWork(preview.summary)) return 'Nada nuevo que cargar';
  const n = preview.summary.students.created;
  return n > 0 ? `Cargar ${plural(n, 'alumno', 'alumnos')}` : 'Cargar grupos y planes';
}

/**
 * Step 2 · what the file would load and every problem by sheet/row/column. Nothing is written
 * until "Cargar…" is confirmed; while the load runs the dialog cannot be closed.
 */
export function ReviewStep({
  preview,
  refreshing,
  loading,
  loadError,
  onLoad,
  onRestart,
  onDismissError,
}: {
  preview: ImportPreviewDto;
  refreshing: boolean;
  loading: boolean;
  loadError: unknown;
  onLoad: () => void;
  onRestart: () => void;
  onDismissError: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const { summary } = preview;
  const work = hasWork(summary);
  const busy = refreshing || loading;
  // A conflict re-runs the review: the dialog closes and the admin confirms the new numbers.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new preview object (the review ran again) is the trigger
  useEffect(() => {
    setConfirming(false);
  }, [preview]);
  useEffect(() => {
    if (refreshing) setConfirming(false);
  }, [refreshing]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
        <div className="min-w-0 space-y-1">
          <p className="font-semibold break-all text-heading">{preview.fileName}</p>
          <p className="text-sm">
            <span className={summary.errors > 0 ? 'text-danger' : 'text-muted'}>
              {plural(summary.errors, 'error', 'errores')}
            </span>
            {' · '}
            <span className={summary.warnings > 0 ? 'text-warning' : 'text-muted'}>
              {plural(summary.warnings, 'aviso', 'avisos')}
            </span>
            {summary.errors > 0 ? (
              <span className="text-muted"> · las filas con errores no se cargan</span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={onRestart}>
            Subir otro archivo
          </Button>
          <Button disabled={busy || !work} onClick={() => setConfirming(true)}>
            {refreshing ? <Spinner /> : null}
            {loadLabel(preview)}
          </Button>
        </div>
      </div>

      {refreshing ? (
        <p className="flex items-center gap-2 text-sm text-muted" aria-live="polite">
          <Spinner /> Revisando el archivo de nuevo…
        </p>
      ) : null}
      {!work ? (
        <Alert tone="info">
          <p>
            No hay nada nuevo que cargar: los alumnos ya están registrados o todas sus filas tienen
            errores. Corrige el Excel y súbelo otra vez.
          </p>
        </Alert>
      ) : null}

      <ImportSummaryCards summary={summary} mode="preview" />
      <IssuesTable
        title="Observaciones"
        issues={preview.issues}
        truncated={preview.issuesTruncated}
        fileName={preview.fileName}
      />

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          setConfirming(open);
          if (!open) onDismissError();
        }}
        title="¿Cargar el archivo?"
        confirmLabel={loading ? 'Cargando…' : 'Cargar'}
        pending={loading}
        error={loadError}
        onConfirm={onLoad}
      >
        <p>
          Se crearán {plural(summary.students.created, 'alumno', 'alumnos')} con su matrícula,{' '}
          {plural(summary.guardians.created, 'apoderado', 'apoderados')},{' '}
          {plural(summary.groups.created, 'grupo', 'grupos')} y{' '}
          {plural(summary.feePlans.created, 'plan', 'planes')} de cuota.
        </p>
        {summary.guardians.consentPending > 0 ? (
          <p>
            {plural(summary.guardians.consentPending, 'apoderado queda', 'apoderados quedan')}{' '}
            pendiente{summary.guardians.consentPending === 1 ? '' : 's'} de autorización de datos
            (sin cuenta del portal hasta registrarla).
          </p>
        ) : null}
        {summary.errors > 0 ? (
          <p>Las filas con errores no se cargan: corrígelas y vuelve a subir el archivo.</p>
        ) : null}
        <p className="font-semibold">
          {loading
            ? 'Cargando… no cierres esta página.'
            : 'La carga no se deshace desde esta pantalla.'}
        </p>
      </ConfirmDialog>
    </div>
  );
}
