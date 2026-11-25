'use client';

import { SEARCH_MAX_CHARS, type SearchKind } from '@alq/shared';
import { Search, X } from 'lucide-react';
import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { isSearchable, useSmartSearch } from '@/lib/search/search-api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { cn } from '@/lib/utils';
import { SearchResults } from './search-results';

/** Results shown before "Mostrar…", so today's numbers stay near the top. */
const PREVIEW = 8;

const KINDS: { value: SearchKind; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'students', label: 'Alumnos' },
  { value: 'guardians', label: 'Apoderados' },
];

/** Smart search of students and guardians (name without accents, DNI or phone; typo tolerant). */
export function SmartSearch() {
  const id = useId();
  const [text, setText] = useState('');
  const [kind, setKind] = useState<SearchKind>('all');
  const [onlyActive, setOnlyActive] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const q = useDebouncedValue(text, 250).trim();
  const search = useSmartSearch({ q, kind, status: onlyActive ? 'active' : 'all' });
  const searchable = isSearchable(q);
  const typing = text.trim() !== q;

  let status = '';
  if (searchable && search.data && !search.isFetching) {
    status =
      search.data.total === 0
        ? 'Sin resultados.'
        : `${search.data.total} ${search.data.total === 1 ? 'resultado' : 'resultados'}.`;
  }

  return (
    <section
      data-tour="search"
      aria-labelledby={`${id}-title`}
      className="space-y-4 rounded-xl border border-line bg-surface p-4 sm:p-5"
    >
      <div className="space-y-1">
        <h2 id={`${id}-title`} className="text-lg font-semibold text-heading">
          Búsqueda inteligente
        </h2>
        <p id={`${id}-hint`} className="text-sm text-muted">
          Busca alumnos y apoderados por nombre, apellido, DNI o celular. No importan las tildes ni
          un error de tipeo.
        </p>
      </div>
      <search>
        <form onSubmit={(event) => event.preventDefault()} className="space-y-3">
          <div className="relative">
            <label htmlFor={`${id}-q`} className="sr-only">
              Buscar alumno o apoderado
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-accent"
            />
            <Input
              id={`${id}-q`}
              type="search"
              inputMode="search"
              autoComplete="off"
              spellCheck={false}
              maxLength={SEARCH_MAX_CHARS}
              placeholder="Ej.: quispe, 71234567"
              aria-describedby={`${id}-hint`}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setExpanded(false);
              }}
              className="pr-11 pl-11 [&::-webkit-search-cancel-button]:hidden"
            />
            {text ? (
              <button
                type="button"
                aria-label="Borrar búsqueda"
                onClick={() => setText('')}
                className="absolute top-1/2 right-0.5 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-mist"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <fieldset className="flex flex-wrap gap-1.5">
              <legend className="sr-only">Buscar en</legend>
              {KINDS.map((option) => (
                <label
                  key={option.value}
                  className={cn(
                    'inline-flex min-h-9 pointer-coarse:min-h-11 cursor-pointer items-center rounded-full border px-3 text-sm font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus',
                    kind === option.value
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-line bg-surface text-heading hover:bg-accent-soft',
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-kind`}
                    value={option.value}
                    checked={kind === option.value}
                    onChange={() => setKind(option.value)}
                    className="sr-only"
                  />
                  {option.label}
                </label>
              ))}
            </fieldset>
            <label className="inline-flex min-h-9 pointer-coarse:min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-ink">
              <input
                type="checkbox"
                checked={onlyActive}
                onChange={(event) => setOnlyActive(event.target.checked)}
                className="size-4 accent-primary"
              />
              Solo activos
            </label>
          </div>
        </form>
      </search>

      <p aria-live="polite" className="sr-only">
        {status}
      </p>
      {!searchable ? (
        <p className="text-sm text-muted">Escribe al menos 2 caracteres para buscar.</p>
      ) : search.isError ? (
        <Alert tone="error">{errorMessage(search.error)}</Alert>
      ) : !search.data ? (
        <div className="flex justify-center py-6 text-heading">
          <Spinner className="size-6" label="Buscando" />
        </div>
      ) : (
        <div className={cn('space-y-3', (typing || search.isFetching) && 'opacity-60')}>
          {search.data.items.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted">
              No encontramos coincidencias. Revisa el nombre o busca por DNI.
            </p>
          ) : (
            <>
              <SearchResults
                items={expanded ? search.data.items : search.data.items.slice(0, PREVIEW)}
                query={q}
              />
              {!expanded && search.data.items.length > PREVIEW ? (
                <Button variant="secondary" size="sm" onClick={() => setExpanded(true)}>
                  Mostrar los {search.data.items.length} resultados
                </Button>
              ) : null}
              {expanded && search.data.total > search.data.items.length ? (
                <p className="text-sm text-muted">
                  Mostrando {search.data.items.length} de {search.data.total}. Escribe más para
                  afinar la búsqueda.
                </p>
              ) : null}
            </>
          )}
        </div>
      )}
    </section>
  );
}
