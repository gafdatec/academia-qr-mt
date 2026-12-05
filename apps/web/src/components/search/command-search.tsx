'use client';

import { SEARCH_MAX_CHARS, type SearchHit, type SearchKind } from '@alq/shared';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Highlight } from '@/components/highlight';
import { Alert } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { isSearchable, useSmartSearch } from '@/lib/search/search-api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { cn } from '@/lib/utils';
import { HitBadges, HitDetail, HitIcon, hitHref } from './search-hit';

const KINDS: { value: SearchKind; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'students', label: 'Alumnos' },
  { value: 'guardians', label: 'Apoderados' },
];

/** Ctrl+K (Windows, Linux) or ⌘K (Mac), outside text fields too: it is a global shortcut. */
export function isSearchShortcut(
  event: Pick<globalThis.KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'k'
  );
}

/**
 * F34 · smart search in the top bar (it lived on the dashboard since F2): a button that says
 * the shortcut, and a command palette (Radix Dialog) with a combobox: type a name, DNI or phone,
 * move with ↑ ↓, open the record with Enter. Same API (`GET /search`, site scope of the active
 * site) and filters as before; the text is cleared when it closes.
 */
export function CommandSearch() {
  const [open, setOpen] = useState(false);
  const [mac, setMac] = useState(false);

  useEffect(() => {
    setMac(/mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent));
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!isSearchShortcut(event)) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const shortcut = mac ? '⌘ K' : 'Ctrl K';
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger
        data-tour="search"
        aria-keyshortcuts="Control+K Meta+K"
        aria-label={`Buscar alumno o apoderado (${shortcut.replace(' ', '+')})`}
        className="inline-flex size-11 shrink-0 items-center justify-center gap-2 rounded-lg text-heading hover:bg-accent-soft sm:w-64 sm:justify-start sm:border sm:border-field sm:bg-surface sm:px-3 lg:w-80"
      >
        <Search aria-hidden="true" className="size-5 shrink-0 text-accent sm:size-4" />
        <span className="hidden flex-1 truncate text-left text-sm text-muted sm:block">
          Buscar alumno o apoderado…
        </span>
        <kbd className="hidden rounded border border-line bg-mist px-1.5 py-0.5 font-sans text-xs text-muted sm:inline">
          {shortcut}
        </kbd>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-brand-950/60" />
        <DialogPrimitive.Content
          className="fixed top-3 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-2xl -translate-x-1/2 flex-col rounded-xl bg-surface shadow-xl focus:outline-none sm:top-[10dvh] sm:max-h-[80dvh]"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById('alq-command-search-input')?.focus();
          }}
        >
          {open ? <Palette onDone={() => setOpen(false)} /> : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Palette({ onDone }: { onDone: () => void }) {
  const id = useId();
  const router = useRouter();
  const listRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [kind, setKind] = useState<SearchKind>('all');
  const [onlyActive, setOnlyActive] = useState(true);
  const [active, setActive] = useState(0);
  const q = useDebouncedValue(text, 250).trim();
  const search = useSmartSearch({ q, kind, status: onlyActive ? 'active' : 'all' });
  const searchable = isSearchable(q);
  const items: SearchHit[] = searchable && search.data ? search.data.items : [];
  const stale = text.trim() !== q || search.isFetching;
  const current = items[Math.min(active, items.length - 1)];
  const optionId = (index: number) => `${id}-o${index}`;

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${Math.min(active, items.length - 1)}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [active, items.length]);

  const go = (hit: SearchHit | undefined) => {
    if (!hit) return;
    onDone();
    router.push(hitHref(hit));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (items.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => (Math.min(index, items.length - 1) + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => (Math.min(index, items.length - 1) - 1 + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(current);
    }
  };

  let status = '';
  if (searchable && search.data && !stale) {
    status =
      search.data.total === 0
        ? 'Sin resultados.'
        : `${search.data.total} ${search.data.total === 1 ? 'resultado' : 'resultados'}. Usa las flechas para elegir y Enter para abrir.`;
  }

  return (
    <>
      <DialogPrimitive.Title className="sr-only">Búsqueda inteligente</DialogPrimitive.Title>
      <DialogPrimitive.Description className="sr-only">
        Busca alumnos y apoderados por nombre, apellido, DNI o celular. No importan las tildes ni un
        error de tipeo.
      </DialogPrimitive.Description>
      <div className="flex items-center gap-2 border-b border-line px-3">
        <Search aria-hidden="true" className="size-5 shrink-0 text-accent" />
        <label htmlFor="alq-command-search-input" className="sr-only">
          Buscar alumno o apoderado
        </label>
        <input
          id="alq-command-search-input"
          type="text"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={current ? optionId(items.indexOf(current)) : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={SEARCH_MAX_CHARS}
          placeholder="Nombre, DNI o celular. Ej.: quispe, 71234567"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="min-h-14 min-w-0 flex-1 bg-transparent text-base text-ink placeholder:text-muted focus:outline-none"
        />
        <DialogPrimitive.Close
          aria-label="Cerrar búsqueda"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-accent-soft hover:text-heading"
        >
          <X aria-hidden="true" className="size-5" />
        </DialogPrimitive.Close>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-3 py-2">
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
                onChange={() => {
                  setKind(option.value);
                  setActive(0);
                }}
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
            onChange={(event) => {
              setOnlyActive(event.target.checked);
              setActive(0);
            }}
            className="size-4 accent-primary"
          />
          Solo activos
        </label>
      </div>

      <p aria-live="polite" className="sr-only">
        {status}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {!searchable ? (
          <p className="px-2 py-6 text-center text-sm text-muted">
            Escribe al menos 2 caracteres para buscar.
          </p>
        ) : search.isError ? (
          <Alert tone="error">{errorMessage(search.error)}</Alert>
        ) : !search.data ? (
          <div className="flex justify-center py-6 text-heading">
            <Spinner className="size-6" label="Buscando" />
          </div>
        ) : items.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted">
            No encontramos coincidencias. Revisa el nombre o busca por DNI.
          </p>
        ) : (
          <div
            ref={listRef}
            id={`${id}-list`}
            role="listbox"
            aria-label="Resultados"
            className={cn('space-y-0.5', stale && 'opacity-60')}
          >
            {items.map((hit, index) => {
              const selected = hit === current;
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard goes through the combobox (↑ ↓ Enter), as the ARIA combobox pattern says
                <div
                  key={`${hit.kind}:${hit.id}`}
                  id={optionId(index)}
                  data-index={index}
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  onMouseMove={() => setActive(index)}
                  onClick={() => go(hit)}
                  className={cn(
                    'flex cursor-pointer gap-3 rounded-lg px-3 py-2.5',
                    selected && 'bg-accent-soft',
                  )}
                >
                  <HitIcon hit={hit} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold text-heading">
                        <Highlight text={hit.fullName} query={q} />
                      </span>
                      <HitBadges hit={hit} />
                    </p>
                    <HitDetail hit={hit} query={q} />
                  </div>
                  {selected ? (
                    <CornerDownLeft
                      aria-hidden="true"
                      className="mt-2 size-4 shrink-0 text-muted"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {searchable && search.data && search.data.total > items.length ? (
        <p className="border-t border-line px-4 py-2 text-sm text-muted">
          Mostrando {items.length} de {search.data.total}. Escribe más para afinar la búsqueda.
        </p>
      ) : null}
    </>
  );
}
