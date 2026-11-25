'use client';

import { XLSX_CONTENT_TYPE } from '@alq/shared';
import { Download, FileSpreadsheet } from 'lucide-react';
import { type DragEvent, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { fileProblems, TEMPLATE_HREF } from '@/lib/imports/import-file';
import { cn } from '@/lib/utils';

const TIPS = [
  'Crea antes los locales (Administración → Locales): la carga no los crea.',
  'No cambies los nombres de las hojas ni los títulos de la fila 1. La fila 2 (EJEMPLO) no se carga.',
  'Los grupos y planes que no existan se crean; los que ya existen se usan tal cual.',
  'Los alumnos ya registrados se omiten: puedes volver a subir el archivo corregido.',
];

/**
 * Step 1 · choose the Excel (button or drag and drop). Choosing a file starts the review at
 * once (it writes nothing); problems of the whole file (wrong format, missing sheet or column)
 * are explained here.
 */
export function UploadStep({
  onFile,
  pending,
  error,
  localError,
  online,
}: {
  onFile: (file: File) => void;
  pending: boolean;
  error: unknown;
  localError: string | null;
  online: boolean;
}) {
  const id = useId();
  const [dragging, setDragging] = useState(false);
  const disabled = pending || !online;
  const problems = fileProblems(error);

  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file && !disabled) onFile(file);
  };

  return (
    <div className="space-y-5 xl:grid xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start xl:gap-6 xl:space-y-0">
      <section
        data-tour="import-template"
        aria-labelledby={`${id}-tpl`}
        className="space-y-3 rounded-xl border border-line bg-surface p-5"
      >
        <h2 id={`${id}-tpl`} className="text-lg font-bold text-heading">
          Antes de subir
        </h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
          {TIPS.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
        <a
          href={TEMPLATE_HREF}
          download
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-heading hover:bg-accent-soft focus-visible:outline-2"
        >
          <Download aria-hidden="true" className="size-4" />
          Descargar plantilla
        </a>
      </section>

      <section data-tour="import-upload" aria-labelledby={`${id}-up`} className="space-y-3">
        <h2 id={`${id}-up`} className="sr-only">
          Subir el Excel
        </h2>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: drag and drop is only a mouse shortcut; the "Elegir archivo" button below is the keyboard and screen-reader path */}
        <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={drop}
          className={cn(
            'flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-field bg-surface p-8 text-center',
            dragging && 'border-focus bg-accent-soft',
          )}
        >
          {pending ? (
            <Spinner className="size-10 text-heading" />
          ) : (
            <FileSpreadsheet aria-hidden="true" className="size-10 text-accent" />
          )}
          <p className="font-semibold text-heading" aria-live="polite">
            {pending ? 'Revisando el archivo…' : 'Arrastra aquí el Excel de la plantilla'}
          </p>
          <p className="text-sm text-muted">Archivo .xlsx de hasta 5 MB. Nada se guarda todavía.</p>
          <input
            id={`${id}-file`}
            type="file"
            accept={`.xlsx,${XLSX_CONTENT_TYPE}`}
            className="peer sr-only"
            disabled={disabled}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = ''; // the same file can be chosen again after fixing it
              if (file) onFile(file);
            }}
          />
          <label
            htmlFor={`${id}-file`}
            className={cn(
              'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover',
              'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2',
              disabled && 'pointer-events-none opacity-60',
            )}
          >
            Elegir archivo
          </label>
        </div>

        {!online ? (
          <Alert tone="info">
            <p>Sin conexión: la carga masiva necesita Internet.</p>
          </Alert>
        ) : null}
        {localError ? (
          <Alert tone="error">
            <p>{localError}</p>
          </Alert>
        ) : error ? (
          <Alert tone="error">
            <div className="space-y-1">
              <p>{errorMessage(error)}</p>
              {problems.length > 0 ? (
                <ul className="list-disc pl-5">
                  {problems.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          </Alert>
        ) : null}
      </section>
    </div>
  );
}
