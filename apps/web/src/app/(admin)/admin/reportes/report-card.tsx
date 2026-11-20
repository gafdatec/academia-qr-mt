'use client';

import type { ReportFormat } from '@alq/shared';
import { FileSpreadsheet, FileText, type LucideIcon } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';

/**
 * One report: title, what it contains, its filters and two downloads (Excel first: what the
 * academy opens; CSV for other programs). `blocked` (offline, invalid range) disables both.
 */
export function ReportCard({
  icon: Icon,
  title,
  description,
  children,
  blocked,
  pending,
  error,
  savedAs,
  onDownload,
}: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  children?: ReactNode;
  /** Reason the downloads are disabled (shown under the buttons), or null. */
  blocked: string | null;
  /** Format being downloaded right now, or null. */
  pending: ReportFormat | null;
  error: unknown;
  /** File name of the last successful download. */
  savedAs: string | null;
  onDownload: (format: ReportFormat) => void;
}) {
  const titleId = useId();
  const hintId = useId();
  const disabled = blocked !== null || pending !== null;
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5 2xl:p-4"
    >
      <header className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-heading">
          <Icon aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="text-lg font-bold text-heading">
            {title}
          </h2>
          <p className="text-sm text-muted">{description}</p>
        </div>
      </header>

      {children ? <div className="flex flex-wrap items-end gap-3">{children}</div> : null}

      <div className="mt-auto space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => onDownload('xlsx')}
            disabled={disabled}
            aria-describedby={blocked ? hintId : undefined}
          >
            {pending === 'xlsx' ? (
              <Spinner className="size-4" label="Preparando Excel" />
            ) : (
              <FileSpreadsheet aria-hidden="true" />
            )}
            Descargar Excel
          </Button>
          <Button
            variant="secondary"
            onClick={() => onDownload('csv')}
            disabled={disabled}
            aria-describedby={blocked ? hintId : undefined}
          >
            {pending === 'csv' ? (
              <Spinner className="size-4" label="Preparando CSV" />
            ) : (
              <FileText aria-hidden="true" />
            )}
            CSV
          </Button>
        </div>
        {blocked ? (
          <p id={hintId} className="text-sm text-muted">
            {blocked}
          </p>
        ) : null}
        {error ? (
          <Alert tone="error">
            <p>{errorMessage(error)}</p>
          </Alert>
        ) : savedAs ? (
          <Alert tone="success">
            <p>
              Descargado: <span className="font-mono break-all">{savedAs}</span>
            </p>
          </Alert>
        ) : null}
      </div>
    </section>
  );
}
