'use client';

import type { StudentSummaryDto } from '@alq/shared';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { fullName } from '@/lib/people/labels';
import { useStudentsList } from '@/lib/people/students-api';
import { useActiveSite } from '@/lib/site/site-context';
import { useDebouncedValue } from '@/lib/use-debounced-value';

export interface PickedStudent {
  id: string;
  firstName: string;
  lastName: string;
  siteId: string;
}

export function toPickedStudent(
  s: Pick<StudentSummaryDto, 'id' | 'firstName' | 'lastName' | 'site'>,
): PickedStudent {
  return { id: s.id, firstName: s.firstName, lastName: s.lastName, siteId: s.site.id };
}

/** Search a student of the active site by name or DNI (B6 `GET /students?q=`). */
export function StudentPicker({
  id,
  onPick,
}: {
  id: string;
  onPick: (student: PickedStudent) => void;
}) {
  const { siteId } = useActiveSite();
  const [q, setQ] = useState('');
  const search = useDebouncedValue(q.trim(), 300);
  const enabled = search.length >= 2;
  const list = useStudentsList({
    q: enabled ? search : '',
    status: 'ALL',
    includeDeleted: false,
    page: 1,
  });
  return (
    <div className="space-y-2">
      <FormField id={id} label="Alumno" hint="Escribe al menos 2 letras del nombre o el DNI.">
        {(c) => (
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            />
            <Input
              {...c}
              type="search"
              value={q}
              maxLength={80}
              autoComplete="off"
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
            />
          </div>
        )}
      </FormField>
      {!enabled ? null : list.isPending || list.isPlaceholderData ? (
        <Spinner label="Buscando alumnos" />
      ) : list.isError ? (
        <p className="text-sm text-danger">{errorMessage(list.error)}</p>
      ) : list.data.items.length === 0 ? (
        <p className="text-sm text-muted">Ningún alumno coincide.</p>
      ) : (
        <ul className="max-h-64 space-y-1 overflow-y-auto">
          {list.data.items.map((s) => (
            <li key={s.id}>
              <Button
                variant="secondary"
                className="w-full justify-between"
                onClick={() => onPick(toPickedStudent(s))}
              >
                <span className="min-w-0 truncate">{fullName(s)}</span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
                  {s.documentNumber}
                  {siteId === null ? <Badge tone="neutral">{s.site.code}</Badge> : null}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
