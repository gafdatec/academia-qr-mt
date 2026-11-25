'use client';

import { can, type ImportBatchDto, type ImportPreviewDto } from '@alq/shared';
import { ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { isApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import { checkImportFile } from '@/lib/imports/import-file';
import { useImportLoad, useImportPreview } from '@/lib/imports/imports-api';
import { useOnline } from '@/lib/offline/online';
import { cn } from '@/lib/utils';
import { ImportHistory } from './import-history';
import { ResultStep } from './result-step';
import { ReviewStep } from './review-step';
import { UploadStep } from './upload-step';

type State =
  | { step: 'upload' }
  | { step: 'review'; file: File; preview: ImportPreviewDto }
  | { step: 'result'; batch: ImportBatchDto };

const STEPS = [
  { id: 'upload', label: 'Subir' },
  { id: 'review', label: 'Revisar' },
  { id: 'result', label: 'Resultado' },
] as const;

/** Codes after which the same file is simply reviewed again (the system changed meanwhile). */
const REVIEW_AGAIN = new Set(['IMPORT_PREVIEW_MISMATCH', 'CONFLICT']);

function Stepper({ current }: { current: State['step'] }) {
  const index = STEPS.findIndex((s) => s.id === current);
  return (
    <ol aria-label="Pasos de la carga" className="flex flex-wrap gap-2 text-sm">
      {STEPS.map((s, i) => (
        <li
          key={s.id}
          aria-current={i === index ? 'step' : undefined}
          className={cn(
            'inline-flex items-center gap-2 rounded-full border px-3 py-1',
            i === index
              ? 'border-primary bg-primary font-semibold text-on-primary'
              : 'border-line bg-surface text-muted',
          )}
        >
          <span aria-hidden="true">{i + 1}.</span> {s.label}
        </li>
      ))}
    </ol>
  );
}

/** Warns before closing the tab while the load runs (it would still finish on the server). */
function useLeaveGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}

/**
 * `/admin/carga-masiva` (F17 over B15): the academy's Excel in three steps — upload, review
 * (writes nothing) and load — plus the history. SYSTEM_ADMIN only (`imports`): the sidebar
 * hides it for the others and the API answers 403.
 */
export function ImportsScreen() {
  const me = useSession();
  if (!can(me.role, 'imports', 'write')) {
    return (
      <div className="mx-auto max-w-lg space-y-3 rounded-xl border border-line bg-surface p-8 text-center">
        <ShieldAlert aria-hidden="true" className="mx-auto size-10 text-accent" />
        <h1 className="text-xl font-bold text-heading">Sin acceso</h1>
        <p className="text-muted">Solo el administrador del sistema hace la carga masiva.</p>
      </div>
    );
  }
  return <BulkLoad />;
}

function BulkLoad() {
  const [state, setState] = useState<State>({ step: 'upload' });
  const [localError, setLocalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const preview = useImportPreview();
  const load = useImportLoad();
  const online = useOnline();
  useLeaveGuard(load.isPending);

  const review = (file: File, again = false) => {
    if (!again) {
      const problem = checkImportFile(file);
      setLocalError(problem);
      setNotice(null);
      if (problem) return;
    }
    load.reset();
    preview.mutate(file, {
      onSuccess: (dto) => setState({ step: 'review', file, preview: dto }),
      onError: () => {
        if (again) setState({ step: 'upload' });
      },
    });
  };

  const restart = () => {
    preview.reset();
    load.reset();
    setLocalError(null);
    setNotice(null);
    setState({ step: 'upload' });
  };

  const confirmLoad = () => {
    if (state.step !== 'review') return;
    const { file, preview: dto } = state;
    load.mutate(
      { file, sha256: dto.sha256 },
      {
        onSuccess: (batch) => {
          setNotice(null);
          setState({ step: 'result', batch });
          window.scrollTo({ top: 0 });
        },
        onError: (error) => {
          if (isApiError(error) && REVIEW_AGAIN.has(error.code)) {
            setNotice(
              'Los datos del sistema cambiaron mientras revisabas (por ejemplo, alguien registró a un alumno). Revisamos el archivo de nuevo: confirma la carga otra vez.',
            );
            review(file, true);
          }
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      <header data-tour="page-header" className="space-y-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
            Carga masiva
          </h1>
          <p className="text-muted">
            Alumnos y apoderados desde el Excel de la plantilla. Primero se revisa el archivo (no se
            guarda nada) y luego confirmas la carga.
          </p>
        </div>
        <Stepper current={state.step} />
      </header>

      {notice ? (
        <Alert tone="info">
          <p>{notice}</p>
        </Alert>
      ) : null}

      {state.step === 'upload' ? (
        <UploadStep
          onFile={(file) => review(file)}
          pending={preview.isPending}
          error={preview.error}
          localError={localError}
          online={online}
        />
      ) : state.step === 'review' ? (
        <ReviewStep
          preview={state.preview}
          refreshing={preview.isPending}
          loading={load.isPending}
          loadError={
            isApiError(load.error) && REVIEW_AGAIN.has(load.error.code) ? null : load.error
          }
          onLoad={confirmLoad}
          onRestart={restart}
          onDismissError={() => load.reset()}
        />
      ) : (
        <ResultStep batch={state.batch} onRestart={restart} />
      )}

      <hr className="border-line" />
      <ImportHistory />
    </div>
  );
}
