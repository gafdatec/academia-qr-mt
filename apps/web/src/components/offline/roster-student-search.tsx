'use client';

import type { AttendancePersonRef } from '@alq/shared';
import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import type { RosterRecord } from '@/lib/offline/db';
import { searchRoster } from '@/lib/offline/evaluate';
import { fullName } from '@/lib/people/labels';

/** Search a student by name or DNI in the site copy of this phone (no request). */
export function RosterStudentSearch({
  id,
  roster,
  onPick,
}: {
  id: string;
  roster: RosterRecord | null;
  onPick: (student: AttendancePersonRef) => void;
}) {
  const [query, setQuery] = useState('');
  const matches = useMemo(() => searchRoster(roster, query), [roster, query]);
  if (!roster) {
    return (
      <Alert tone="info">
        Este celular no tiene la copia del local: abre el escáner con conexión al menos una vez.
      </Alert>
    );
  }
  return (
    <div className="space-y-2">
      <FormField id={id} label="Alumno" hint="Nombre o DNI.">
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
              onClick={() => onPick({ id: s.id, firstName: s.firstName, lastName: s.lastName })}
            >
              {fullName(s)}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
