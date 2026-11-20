'use client';

import type { ImportBatchDto } from '@alq/shared';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatCount } from '@/lib/format';
import { GUARDIANS_PENDING_CONSENT_HREF, STUDENTS_HREF } from '@/lib/people/record-links';
import { ImportSummaryCards } from './import-summary';
import { IssuesTable } from './issues-table';

const LINK =
  'inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-heading hover:bg-accent-soft focus-visible:outline-2';

/** Step 3 · what was loaded, the rows left out and where to continue. */
export function ResultStep({ batch, onRestart }: { batch: ImportBatchDto; onRestart: () => void }) {
  const { summary } = batch;
  const students = summary.students.created;
  const pending = summary.guardians.consentPending;
  return (
    <div className="space-y-6">
      <Alert tone="success">
        <p className="font-semibold">
          Carga terminada: {formatCount(students)} {students === 1 ? 'alumno' : 'alumnos'} y{' '}
          {formatCount(summary.guardians.created)}{' '}
          {summary.guardians.created === 1 ? 'apoderado nuevo' : 'apoderados nuevos'}.
        </p>
        {batch.skipped.length > 0 ? (
          <p>
            {formatCount(batch.skipped.length)}{' '}
            {batch.skipped.length === 1 ? 'fila no se cargó' : 'filas no se cargaron'}: corrígelas
            en el Excel y vuelve a subirlo (los alumnos ya cargados se omiten solos).
          </p>
        ) : null}
      </Alert>

      <div className="flex flex-wrap gap-2">
        <Link href={STUDENTS_HREF} className={LINK}>
          Ver alumnos
        </Link>
        {pending > 0 ? (
          <Link href={GUARDIANS_PENDING_CONSENT_HREF} className={LINK}>
            Apoderados pendientes de autorización ({formatCount(pending)})
          </Link>
        ) : null}
        <Button onClick={onRestart}>Cargar el archivo corregido</Button>
      </div>

      <ImportSummaryCards summary={summary} mode="result" />
      <IssuesTable
        title="Filas no cargadas"
        issues={batch.skipped}
        fileName={batch.fileName}
        showLevel={false}
      />
    </div>
  );
}
