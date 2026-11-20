'use client';

import {
  type AttendancePersonRef,
  type AttendanceStatusName,
  limaToday,
  type RosterStudentDto,
} from '@alq/shared';
import { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ATTENDANCE_STATUS_LABELS, STATUS_CHOICES } from '@/lib/attendance/labels';
import { captureManualOffline } from '@/lib/offline/capture';
import type { RosterRecord } from '@/lib/offline/db';
import { manualGroupsOf, searchRoster } from '@/lib/offline/evaluate';
import { fullName } from '@/lib/people/labels';
import { textField } from '@/lib/validation/fields';

export interface OfflineManualTarget {
  /** Preselected student (no-class answer); absent = search the copy. */
  student?: AttendancePersonRef;
}

/** Same rule as the API (`cleanText(3, 500)`, audited). */
export const offlineManualSchema = z.object({
  groupId: z.string().min(1, { message: 'Elige el grupo.' }),
  status: z.enum(['PRESENT', 'LATE', 'EXCUSED', 'ABSENT']),
  notes: textField('el motivo', 3, 500),
});

/**
 * Manual record without a connection (B9 `ATTENDANCE_MANUAL`): today's class, a group the
 * student is enrolled in according to the copy. Queued; the server re-checks everything.
 */
export function OfflineManualDialog({
  target,
  userId,
  siteId,
  roster,
  onClose,
  onDone,
}: {
  target: OfflineManualTarget | null;
  userId: string;
  siteId: string;
  roster: RosterRecord | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<RosterStudentDto | null>(null);
  const [groupId, setGroupId] = useState('');
  const [status, setStatus] = useState<AttendanceStatusName>('PRESENT');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const today = limaToday();

  useEffect(() => {
    if (!target) return;
    const preset = target.student
      ? (roster?.students.find((s) => s.id === target.student?.id) ?? null)
      : null;
    setQuery('');
    setChosen(preset);
    setStatus('PRESENT');
    setNotes('');
    setErrors({});
    setFailed(false);
    setGroupId('');
  }, [target, roster]);

  const groups = useMemo(
    () => (roster && chosen ? manualGroupsOf(roster, chosen, today) : []),
    [roster, chosen, today],
  );
  useEffect(() => {
    setGroupId(groups.length === 1 ? (groups[0]?.id ?? '') : '');
  }, [groups]);
  const matches = useMemo(() => searchRoster(roster, query), [roster, query]);

  const submit = async () => {
    const parsed = offlineManualSchema.safeParse({ groupId, status, notes });
    const group = groups.find((g) => g.id === groupId);
    if (!parsed.success || !chosen || !group) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error?.issues ?? []) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setSaving(true);
    const stored = await captureManualOffline({
      userId,
      siteId,
      student: { id: chosen.id, firstName: chosen.firstName, lastName: chosen.lastName },
      group,
      status: parsed.data.status,
      notes: parsed.data.notes,
    });
    setSaving(false);
    if (!stored) {
      setFailed(true);
      return;
    }
    onDone(
      `Se guardó ${ATTENDANCE_STATUS_LABELS[parsed.data.status].toLowerCase()} de ${fullName(chosen)} en ${group.name}. Se enviará cuando vuelva la conexión.`,
    );
  };

  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Registro manual sin conexión"
      description="Clase de hoy. Se guarda en este celular y el servidor la revisa al sincronizar."
      size="sm"
      dismissible={!saving}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={saving || !chosen || groups.length === 0} onClick={() => void submit()}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {failed ? (
          <Alert tone="error">Este navegador no permite guardar datos sin conexión.</Alert>
        ) : null}
        {!roster ? (
          <Alert tone="info">
            Este celular no tiene la copia del local: abre el escáner con conexión al menos una vez.
          </Alert>
        ) : chosen ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
            <span className="min-w-0 truncate font-semibold text-heading">{fullName(chosen)}</span>
            <Button size="sm" variant="ghost" onClick={() => setChosen(null)}>
              Cambiar
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <FormField id="offline-search" label="Alumno" hint="Nombre o DNI.">
              {(c) => (
                <Input
                  {...c}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  autoComplete="off"
                />
              )}
            </FormField>
            {query.trim() && matches.length === 0 ? (
              <p className="text-sm text-muted">No hay alumnos con ese nombre o DNI en la copia.</p>
            ) : null}
            <ul className="space-y-1">
              {matches.map((s) => (
                <li key={s.id}>
                  <Button
                    variant="secondary"
                    className="w-full justify-start"
                    onClick={() => setChosen(s)}
                  >
                    {fullName(s)}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {chosen ? (
          <>
            {groups.length === 0 ? (
              <Alert tone="info">
                Según la copia no tiene una matrícula activa en este local: regístralo cuando haya
                conexión.
              </Alert>
            ) : (
              <FormField id="offline-group" label="Grupo" error={errors.groupId}>
                {(c) => (
                  <Select {...c} value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                    <option value="">Elige el grupo</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </Select>
                )}
              </FormField>
            )}
            <FormField id="offline-status" label="Estado" error={errors.status}>
              {(c) => (
                <Select
                  {...c}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AttendanceStatusName)}
                >
                  {STATUS_CHOICES.map((s) => (
                    <option key={s} value={s}>
                      {ATTENDANCE_STATUS_LABELS[s]}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
            <FormField
              id="offline-notes"
              label="Motivo"
              hint="Queda en la auditoría. Ejemplo: olvidó su celular."
              error={errors.notes}
            >
              {(c) => (
                <Input
                  {...c}
                  value={notes}
                  maxLength={500}
                  onChange={(e) => setNotes(e.target.value)}
                />
              )}
            </FormField>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
