'use client';

import type { LegalAcceptanceDto } from '@alq/shared';
import { ExternalLink, FileSignature } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionTitle } from '@/components/ui/form-section';
import { formatDate, formatDateTime } from '@/lib/format';
import { groupAcceptances } from '@/lib/subscription/legal-groups';
import { acceptedDocumentUrl } from '@/lib/subscription/subscription-api';
import { isPool } from '@/lib/tenancy/host';

function CopyLink({ acceptance, label }: { acceptance: LegalAcceptanceDto; label: string }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <a
        href={acceptedDocumentUrl(acceptance.id)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
      >
        <ExternalLink aria-hidden="true" />
        Ver copia
      </a>
    </Button>
  );
}

const who = (a: LegalAcceptanceDto) => `${a.acceptedBy.firstName} ${a.acceptedBy.lastName}`;

/**
 * F22 · F36 · legal documents accepted by the academy (SYSTEM_ADMIN only), one block per type: the version in force
 * (newest acceptance; "aceptada" instead of "vigente" while a newer one waits) and its older
 * acceptances under "Historial (n)". Each one keeps its exact copy (decision 37).
 */
export function LegalCard({
  acceptances,
  pending,
  deadline,
  onAccept,
}: {
  acceptances: readonly LegalAcceptanceDto[];
  pending: boolean;
  deadline: string | null;
  onAccept: () => void;
}) {
  const groups = groupAcceptances(acceptances);
  return (
    <section data-tour="plan-legal" aria-labelledby="legal-heading" className="space-y-3">
      <SectionTitle id="legal-heading">Documentos aceptados</SectionTitle>
      {pending ? (
        <Alert tone="info">
          <p>
            Hay documentos por aceptar
            {deadline ? ` antes del ${formatDate(deadline)}` : ''}. Después de esa fecha el personal
            no podrá ingresar hasta que se acepten.
          </p>
          <Button size="sm" onClick={onAccept}>
            <FileSignature aria-hidden="true" />
            Revisar y aceptar
          </Button>
        </Alert>
      ) : null}
      {groups.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-5 text-sm text-muted">
          {isPool() ? 'Se aceptan al contratar un plan.' : 'Se aceptan al activar la licencia.'}{' '}
          Aquí quedará una copia exacta de cada uno.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {groups.map(({ documentId, current, history }) => (
            <li
              key={documentId}
              aria-label={current.title}
              data-testid="legal-group"
              className="space-y-2 p-4 text-sm"
            >
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-heading">{current.title}</span>
                    <Badge tone={pending ? 'neutral' : 'success'}>
                      Versión {current.version} {pending ? 'aceptada' : 'vigente'}
                    </Badge>
                  </p>
                  <p className="text-muted">
                    Aceptado el {formatDateTime(current.acceptedAt)} por {who(current)} ·{' '}
                    {current.customerDocument}
                  </p>
                </div>
                <CopyLink
                  acceptance={current}
                  label={`Ver copia de ${current.title}, versión ${current.version}`}
                />
              </div>
              {history.length > 0 ? (
                <details className="rounded-lg border border-line bg-mist/60 px-3 py-1">
                  <summary className="flex min-h-9 cursor-pointer items-center font-semibold text-heading">
                    Historial ({history.length})
                  </summary>
                  <ol className="divide-y divide-line pb-1">
                    {history.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                        <p className="min-w-0 flex-1 text-muted">
                          <span className="font-medium text-ink">Versión {a.version}</span> ·
                          aceptado el {formatDateTime(a.acceptedAt)} por {who(a)} ·{' '}
                          {a.customerDocument}
                        </p>
                        <CopyLink
                          acceptance={a}
                          label={`Ver copia de ${a.title}, versión ${a.version}, aceptado el ${formatDateTime(a.acceptedAt)}`}
                        />
                      </li>
                    ))}
                  </ol>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">
        La copia se abre en otra pestaña; para guardarla en PDF usa «Imprimir» del navegador.
      </p>
    </section>
  );
}
