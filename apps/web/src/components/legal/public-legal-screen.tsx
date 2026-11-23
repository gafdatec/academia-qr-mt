'use client';

import type { LegalVersionDto, PublicLegalDocumentId } from '@alq/shared';
import { Printer } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LegalDocumentText } from '@/components/subscription/legal-document-view';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { readSearchParam } from '@/lib/browser';
import {
  legalPagePath,
  parseVersionParam,
  upcomingNotice,
  VERSION_STATUS_LABELS,
  VERSION_STATUS_TONES,
  versionMeta,
} from '@/lib/legal/labels';
import { usePublicLegalDocument, usePublicLegalVersions } from '@/lib/legal/legal-api';
import { LEGAL_LINK_LABELS } from './legal-links';
import { LegalVersionList, versionHref } from './legal-version-list';

/** `?version=` from the address bar (not the search-params hook: the page stays prerendered). */
function useVersionParam(): [string | null, boolean, (v: string | null) => void] {
  const [version, setVersion] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const read = () => setVersion(parseVersionParam(readSearchParam('version')));
    read();
    setReady(true);
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  return [version, ready, setVersion];
}

/**
 * F23 · public page of the terms or the privacy policy (B18): the version in force by default,
 * any published one with `?version=`, the list of versions and a notice when a newer one is
 * already published with a future date. No session needed (login, portal and emails link here).
 */
export function PublicLegalScreen({ documentId }: { documentId: PublicLegalDocumentId }) {
  const [version, ready, setVersion] = useVersionParam();
  const versions = usePublicLegalVersions(documentId);
  const doc = usePublicLegalDocument(documentId, version, ready);
  const list = versions.data ?? [];
  const shown = doc.data?.version ?? version;
  const status = list.find((v) => v.version === shown)?.status ?? (version ? null : 'CURRENT');
  const current = list.find((v) => v.status === 'CURRENT');
  const upcoming = list.find((v) => v.status === 'UPCOMING');

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_16rem] xl:gap-12">
      <article className="min-w-0 space-y-6">
        {!ready || doc.isPending ? (
          <div className="flex justify-center py-16 text-heading">
            <Spinner className="size-8" label="Cargando el documento" />
          </div>
        ) : doc.isError ? (
          <DocumentError
            documentId={documentId}
            version={version}
            error={doc.error}
            onRetry={() => doc.refetch()}
            onCurrent={() => setVersion(null)}
          />
        ) : (
          <>
            <header className="space-y-2 border-b border-line pb-5">
              <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
                {doc.data.title}
              </h1>
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
                {status ? (
                  <Badge tone={VERSION_STATUS_TONES[status]}>{VERSION_STATUS_LABELS[status]}</Badge>
                ) : null}
                <span>{versionMeta({ ...doc.data, status: status ?? 'CURRENT' })}</span>
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="print:hidden"
                onClick={() => window.print()}
              >
                <Printer aria-hidden="true" />
                Imprimir
              </Button>
            </header>
            {status && status !== 'CURRENT' && current ? (
              <OtherVersionNotice
                documentId={documentId}
                current={current}
                upcoming={status === 'UPCOMING'}
                onSelect={setVersion}
              />
            ) : null}
            {status === 'CURRENT' && upcoming ? (
              <Alert tone="info" className="print:hidden">
                <p>{upcomingNotice(upcoming)}</p>
                <Link
                  href={versionHref(documentId, upcoming)}
                  onClick={() => setVersion(upcoming.version)}
                  className="inline-flex min-h-9 items-center font-semibold underline underline-offset-4 pointer-coarse:min-h-11"
                >
                  Ver la versión {upcoming.version}
                </Link>
              </Alert>
            ) : null}
            <section aria-labelledby="legal-changes" className="rounded-lg bg-mist/60 px-4 py-3">
              <h2 id="legal-changes" className="text-sm font-bold text-heading">
                Qué cambió en esta versión
              </h2>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-ink">
                {doc.data.changes.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
            <LegalDocumentText doc={doc.data} page />
          </>
        )}
      </article>
      {list.length > 0 ? (
        <aside className="print:hidden lg:sticky lg:top-6 lg:self-start">
          <LegalVersionList
            documentId={documentId}
            versions={list}
            shown={shown ?? current?.version ?? null}
            onSelect={setVersion}
          />
        </aside>
      ) : null}
    </div>
  );
}

function OtherVersionNotice({
  documentId,
  current,
  upcoming,
  onSelect,
}: {
  documentId: PublicLegalDocumentId;
  current: LegalVersionDto;
  upcoming: boolean;
  onSelect: (version: string | null) => void;
}) {
  return (
    <Alert tone="info" className="print:hidden">
      <p>
        {upcoming
          ? 'Esta versión todavía no rige: se publicó por adelantado.'
          : 'Esta versión ya no está vigente: se guarda como historial.'}
      </p>
      <Link
        href={legalPagePath(documentId)}
        onClick={() => onSelect(null)}
        className="inline-flex min-h-9 items-center font-semibold underline underline-offset-4 pointer-coarse:min-h-11"
      >
        Ver la versión vigente ({current.version})
      </Link>
    </Alert>
  );
}

function DocumentError({
  documentId,
  version,
  error,
  onRetry,
  onCurrent,
}: {
  documentId: PublicLegalDocumentId;
  version: string | null;
  error: unknown;
  onRetry: () => void;
  onCurrent: () => void;
}) {
  const title = LEGAL_LINK_LABELS[documentId];
  if (isApiError(error) && error.status === 404) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">{title}</h1>
        {version ? (
          <>
            <p className="text-ink">No encontramos la versión {version} de este documento.</p>
            <Button asChild variant="secondary">
              <Link href={legalPagePath(documentId)} onClick={onCurrent}>
                Ver la versión vigente
              </Link>
            </Button>
          </>
        ) : (
          <p className="text-ink">
            {documentId === 'privacy'
              ? 'La academia todavía no publicó su política de privacidad. Estará aquí apenas complete sus datos.'
              : 'Este documento todavía no está publicado.'}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">{title}</h1>
      <Alert tone="error">
        <p>{errorMessage(error)}</p>
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Reintentar
        </Button>
      </Alert>
    </div>
  );
}
