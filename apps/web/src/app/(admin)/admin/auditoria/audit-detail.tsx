'use client';

import { History, UserSearch } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Modal } from '@/components/ui/dialog';
import type { AuditLogItem } from '@/lib/audit/audit-api';
import { auditChanges } from '@/lib/audit/changes';
import {
  ACTION_LABELS,
  actorLabel,
  entityLabel,
  fieldLabel,
  formatAuditValue,
} from '@/lib/audit/labels';
import { ROLE_LABELS } from '@/lib/auth/routes';
import { formatDateTime } from '@/lib/format';

function Meta({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className={mono ? 'font-mono text-xs break-all text-ink' : 'text-sm text-ink'}>
        {value}
      </dd>
    </div>
  );
}

/**
 * "Ver cambios": who, when and where, then the fields before → after in plain text (the API
 * already removed secrets and masked document numbers). Never HTML from the snapshot.
 */
export function AuditDetail({
  item,
  siteName,
  onClose,
  onRecordHistory,
  onActorOnly,
}: {
  item: AuditLogItem | null;
  siteName: string | null;
  onClose: () => void;
  onRecordHistory: (item: AuditLogItem) => void;
  onActorOnly: (item: AuditLogItem) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const changes = item ? auditChanges(item.before, item.after) : [];
  const both = item !== null && item.before != null && item.after != null;
  const rows = both && !showAll ? changes.filter((c) => c.changed) : changes;
  const hidden = changes.length - rows.length;

  return (
    <Modal
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) {
          setShowAll(false);
          onClose();
        }
      }}
      title={
        item ? `${ACTION_LABELS[item.action] ?? item.action} · ${entityLabel(item.entity)}` : ''
      }
      size="lg"
      footer={
        item ? (
          <>
            {item.actorId ? (
              <Button variant="secondary" onClick={() => onActorOnly(item)}>
                <UserSearch aria-hidden="true" />
                Solo este usuario
              </Button>
            ) : null}
            {item.entityId ? (
              <Button variant="secondary" onClick={() => onRecordHistory(item)}>
                <History aria-hidden="true" />
                Historial de este registro
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {item ? (
        <div className="space-y-5">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Meta label="Fecha y hora" value={formatDateTime(item.createdAt)} />
            <Meta
              label="Usuario"
              value={`${actorLabel(item)}${item.actorRole ? ` · ${ROLE_LABELS[item.actorRole]}` : ''}`}
            />
            <Meta label="Local" value={siteName ?? (item.siteId ? 'Local eliminado' : '—')} />
            <Meta label="Dirección IP" value={item.ip ?? '—'} mono />
            {item.entityId ? <Meta label="Registro" value={item.entityId} mono /> : null}
          </dl>

          <section aria-label="Cambios" className="space-y-2">
            {changes.length === 0 ? (
              <p className="text-sm text-muted">Este registro no guarda datos de cambios.</p>
            ) : rows.length === 0 ? (
              <p className="text-sm text-muted">Ningún campo cambió de valor.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Campos registrados</caption>
                  <thead className="bg-mist text-xs text-muted">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        Campo
                      </th>
                      {both ? (
                        <>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            Antes
                          </th>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            Después
                          </th>
                        </>
                      ) : (
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Valor
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.map((c) => (
                      <tr key={c.key} className="align-top">
                        <th scope="row" className="px-3 py-2 font-semibold text-heading">
                          {fieldLabel(c.key)}
                        </th>
                        {both ? (
                          <>
                            <td className="px-3 py-2 break-words text-muted">
                              {formatAuditValue(c.before)}
                            </td>
                            <td className="px-3 py-2 break-words text-ink">
                              {formatAuditValue(c.after)}
                            </td>
                          </>
                        ) : (
                          <td className="px-3 py-2 break-words text-ink">
                            {formatAuditValue(item.after != null ? c.after : c.before)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {both && changes.length > 0 ? (
              <Checkbox
                label="Mostrar también los campos sin cambios"
                hint={hidden > 0 ? `${hidden} sin cambios` : undefined}
                checked={showAll}
                onChange={(e) => setShowAll(e.target.checked)}
              />
            ) : null}
            {!both && item.before != null ? (
              <p className="text-xs text-muted">
                Valores que tenía el registro antes de la acción.
              </p>
            ) : null}
          </section>
        </div>
      ) : null}
    </Modal>
  );
}
