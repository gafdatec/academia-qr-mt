'use client';

import { limaToday, type SubscriptionStatusDto } from '@alq/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { deadlineText, pendingSignature, updateDialogTitle } from '@/lib/legal/labels';
import { MY_PLAN_HREF } from '@/lib/subscription/labels';
import { useAcceptLegal, useLegalPreview } from '@/lib/subscription/subscription-api';
import {
  allChecked,
  LegalAcceptanceFields,
  type LegalChecks,
  pendingDocuments,
  toAcceptances,
} from './legal-acceptance-fields';

const PROFILE_MISSING = 'profile-missing';

/**
 * F23 · the documents the SYSTEM_ADMIN must accept (B17/B18 `legalPending`), asked as soon as
 * they enter: first acceptance (license loaded by Gafda with `LICENSE_TOKEN`), a new version
 * ("qué cambió" from `changes` and `lastAcceptedVersion`) or new academy data. Escape, outside
 * clicks and the X do nothing; "Revisar después" hides it until the next visit (kept in memory
 * only) or until other texts are pending. The API suspends the staff after the deadline anyway.
 */
export function LegalUpdateDialog({ status }: { status: SubscriptionStatusDto }) {
  const preview = useLegalPreview(true);
  const accept = useAcceptLegal();
  const [checks, setChecks] = useState<LegalChecks>({});
  const [postponed, setPostponed] = useState<string | null>(null);

  const docs = preview.data ?? [];
  const pending = pendingDocuments(docs);
  const profileMissing =
    isApiError(preview.error) && preview.error.code === 'ACADEMY_PROFILE_REQUIRED';
  const signature = profileMissing ? PROFILE_MISSING : pendingSignature(docs);
  // New texts (another version, refetched preview) clear the boxes of the old ones.
  const [checkedFor, setCheckedFor] = useState(signature);
  if (checkedFor !== signature) {
    setCheckedFor(signature);
    setChecks({});
  }

  const ready = (preview.isSuccess && pending.length > 0) || preview.isError;
  if (!ready || postponed === signature) return null;

  const busy = accept.isPending;
  const later = (
    <Button variant="secondary" disabled={busy} onClick={() => setPostponed(signature)}>
      Revisar después
    </Button>
  );
  return (
    <Modal
      open
      onOpenChange={() => undefined}
      dismissible={false}
      size="lg"
      title={
        profileMissing || preview.isError ? 'Documentos del servicio' : updateDialogTitle(pending)
      }
      description={deadlineText(status.legalDeadline, limaToday())}
      footer={
        profileMissing ? (
          <>
            {later}
            <Button asChild>
              <Link href={MY_PLAN_HREF} onClick={() => setPostponed(signature)}>
                Ir a Mi plan
              </Link>
            </Button>
          </>
        ) : (
          <>
            {later}
            <Button
              disabled={busy || !preview.isSuccess || !allChecked(docs, checks)}
              onClick={() =>
                accept.mutate(toAcceptances(docs, checks), {
                  onError: (error) => {
                    if (isApiError(error) && error.code === 'LEGAL_DOCUMENT_CHANGED') {
                      setChecks({});
                      void preview.refetch();
                    }
                  },
                })
              }
            >
              {busy ? <Spinner /> : null}
              Aceptar documentos
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {accept.isError ? <Alert tone="error">{errorMessage(accept.error)}</Alert> : null}
        {profileMissing ? (
          <Alert tone="info">
            Antes de aceptar los documentos, completa los datos de facturación y contrato de tu
            academia en "Mi plan": con ellos se llenan los documentos.
          </Alert>
        ) : preview.isError ? (
          <Alert tone="error">
            <p>{errorMessage(preview.error)}</p>
            <Button variant="secondary" size="sm" onClick={() => preview.refetch()}>
              Reintentar
            </Button>
          </Alert>
        ) : (
          <LegalAcceptanceFields docs={docs} checks={checks} onChange={setChecks} disabled={busy} />
        )}
      </div>
    </Modal>
  );
}
