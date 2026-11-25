'use client';

import { limaToday } from '@alq/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { useActiveGroups } from '@/lib/attendance/attendance-api';
import { rollCallHref } from '@/lib/attendance/labels';

/** Opens the roll call of a group for the chosen day. */
export function RollCallPicker({ date, showSite }: { date: string; showSite: boolean }) {
  const router = useRouter();
  const groups = useActiveGroups();
  const [groupId, setGroupId] = useState('');
  const items = groups.data?.items ?? [];
  return (
    <section
      data-tour="roll-call"
      className="space-y-3 rounded-xl border border-line bg-surface p-4"
    >
      <h2 className="font-semibold text-heading">Lista de una clase</h2>
      <p className="text-sm text-muted">
        Quiénes debían venir, quiénes llegaron y quiénes faltan. Desde ahí se registra a mano.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-72">
          <FormField id="roll-call-group" label="Grupo">
            {(c) => (
              <Select
                {...c}
                value={groupId}
                disabled={groups.isPending || groups.isError}
                onChange={(event) => setGroupId(event.target.value)}
              >
                <option value="">{groups.isError ? 'No se pudo cargar' : 'Elige el grupo'}</option>
                {items.map((g) => (
                  <option key={g.id} value={g.id}>
                    {showSite ? `${g.site.code} · ` : ''}
                    {g.name}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>
        <Button
          variant="secondary"
          disabled={!groupId}
          onClick={() =>
            router.push(rollCallHref(groupId, date === limaToday() ? undefined : date))
          }
        >
          Abrir lista
        </Button>
      </div>
    </section>
  );
}
