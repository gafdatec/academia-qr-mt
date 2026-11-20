'use client';

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { z } from 'zod';

/**
 * F19 · page and filters of the office lists live in the URL (`?pagina=2&estado=ACTIVE`), so
 * "Atrás" from a record comes back to the same page and filters and the link can be copied.
 *
 * - Every value is parsed on read: a missing, invalid or hand-edited value falls back to its
 *   default (the screen never breaks).
 * - Defaults are left out of the URL (short links); page 1 too.
 * - Writes use `history.replaceState` (supported by the Next.js App Router, which keeps
 *   `useSearchParams` in sync): changing a filter does not add history entries.
 * - Free-text search is NOT a URL param (names and DNI of minors would end up in the browser
 *   history and in logs): see `useSessionText`.
 */
export type Param<T> = {
  /** Name in the URL (Spanish, lower case). */
  name: string;
  parse(raw: string | null): T;
  /** `null` = default value: left out of the URL. (Method syntax: a `Param<'A'>` is a `Param<unknown>`.) */
  format(value: T): string | null;
};

type Spec = Record<string, Param<unknown>>;
export type ListValues<S extends Spec> = {
  [K in keyof S]: S[K] extends Param<infer T> ? T : never;
};

export const PAGE_PARAM = 'pagina';
const MAX_PAGE = 100_000;
const CHANGE_EVENT = 'alq-list-params-change';

export function enumParam<V extends string>(
  name: string,
  values: readonly V[],
  fallback: V,
): Param<V> {
  return {
    name,
    parse: (raw) =>
      raw !== null && (values as readonly string[]).includes(raw) ? (raw as V) : fallback,
    format: (value) => (value === fallback ? null : value),
  };
}

/** Yes/no option: `1` / `0` in the URL, the default left out. */
export function flagParam(name: string, fallback = false): Param<boolean> {
  return {
    name,
    parse: (raw) => (raw === '1' ? true : raw === '0' ? false : fallback),
    format: (value) => (value === fallback ? null : value ? '1' : '0'),
  };
}

const isoDate = z.iso.date();

/** Calendar date `YYYY-MM-DD` (a real date); `fallback` may be `''` (no date). */
export function dateParam(name: string, fallback = ''): Param<string> {
  return {
    name,
    parse: (raw) => (raw !== null && isoDate.safeParse(raw).success ? raw : fallback),
    format: (value) => (value === fallback || !isoDate.safeParse(value).success ? null : value),
  };
}

const uuid = z.uuid();

/** Internal id (group, site, user…); anything that is not a UUID falls back. */
export function idParam<F extends string | null>(name: string, fallback: F): Param<string | F> {
  return {
    name,
    parse: (raw) => (raw !== null && uuid.safeParse(raw).success ? raw.toLowerCase() : fallback),
    format: (value) => (value === fallback || value === null ? null : value),
  };
}

export function parsePage(raw: string | null): number {
  if (raw === null || !/^\d{1,6}$/.test(raw)) return 1;
  const n = Number(raw);
  return n >= 1 && n <= MAX_PAGE ? n : 1;
}

function readSearch(): string {
  return typeof window === 'undefined' ? '' : window.location.search;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** Builds the next query string: `patch` over the current one; `null` values are removed. */
export function nextSearch(
  current: string,
  patch: Record<string, string | null>,
  options: { only?: readonly string[] } = {},
): string {
  const params = new URLSearchParams(current);
  if (options.only) {
    for (const key of [...params.keys()]) if (!options.only.includes(key)) params.delete(key);
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

function writeSearch(search: string): void {
  if (search === window.location.search) return;
  const url = `${window.location.pathname}${search}${window.location.hash}`;
  // `null` state: Next.js copies its own history state and syncs `useSearchParams`.
  window.history.replaceState(null, '', url);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export type ListParams<S extends Spec> = {
  values: ListValues<S>;
  page: number;
  /** Changes filters and goes back to page 1. */
  set: (patch: Partial<ListValues<S>>) => void;
  setPage: (page: number) => void;
  /** Back to page 1 (e.g. when the rows per page change or the search text changes). */
  resetPage: () => void;
};

/**
 * Page + filters of one list. `spec` must be a module-level constant. Two lists of one screen
 * use different param names (the `Cuotas y pagos` panels: `cuota`/`pago`…).
 */
export function useListParams<S extends Spec>(spec: S): ListParams<S> {
  const search = useSyncExternalStore(subscribe, readSearch, () => '');
  const values = useMemo(() => {
    const params = new URLSearchParams(search);
    const out: Record<string, unknown> = {};
    for (const [key, param] of Object.entries(spec)) out[key] = param.parse(params.get(param.name));
    return out as ListValues<S>;
  }, [search, spec]);
  const page = useMemo(() => parsePage(new URLSearchParams(search).get(PAGE_PARAM)), [search]);
  // The record's "← Alumnos" link comes back to this page and these filters (`useListHref`).
  useEffect(() => rememberList(window.location.pathname, search), [search]);

  const set = useCallback(
    (patch: Partial<ListValues<S>>) => {
      const changes: Record<string, string | null> = { [PAGE_PARAM]: null };
      for (const [key, value] of Object.entries(patch)) {
        const param = spec[key] as Param<unknown> | undefined;
        if (param) changes[param.name] = param.format(value);
      }
      writeSearch(nextSearch(window.location.search, changes));
    },
    [spec],
  );
  const setPage = useCallback((next: number) => {
    const safe = Math.min(MAX_PAGE, Math.max(1, Math.trunc(next)));
    writeSearch(
      nextSearch(window.location.search, { [PAGE_PARAM]: safe === 1 ? null : String(safe) }),
    );
  }, []);
  const resetPage = useCallback(() => setPage(1), [setPage]);
  return { values, page, set, setPage, resetPage };
}

/** Replaces the whole query string with `patch` (e.g. switching the `Cuotas y pagos` view). */
export function replaceListParams(patch: Record<string, string | null>): void {
  writeSearch(nextSearch('', patch));
}

/** Test helper: back to a URL without params. */
export function clearListParams(): void {
  writeSearch('');
}

// ---------------------------------------------------------------------------------------------
// Back links of the records ("← Alumnos"): the list as it was left (its query string only, which
// never has the search text). `sessionStorage`: this tab only.
// ---------------------------------------------------------------------------------------------

const LIST_PREFIX = 'alq-list:';
const listKey = (pathname: string) => LIST_PREFIX + (pathname.replace(/\/+$/, '') || '/');

function rememberList(pathname: string, search: string): void {
  try {
    if (search) window.sessionStorage.setItem(listKey(pathname), search);
    else window.sessionStorage.removeItem(listKey(pathname));
  } catch {
    // storage blocked: the back link opens the list from the start
  }
}

function savedSearch(href: string): string {
  try {
    const search = window.sessionStorage.getItem(listKey(href)) ?? '';
    // only a query string written by `useListParams` (`?a=b&c=d`), never a path or another host
    return /^\?[\w%.~+=&-]*$/.test(search) ? search : '';
  } catch {
    return '';
  }
}

const noop = () => () => {};

/** `href` of a list (e.g. `/admin/alumnos`) with the page and filters it was left on. */
export function useListHref(href: string): string {
  const search = useSyncExternalStore(
    noop,
    () => savedSearch(href),
    () => '',
  );
  return `${href}${search}`;
}

// ---------------------------------------------------------------------------------------------
// Free-text search: kept per list in `sessionStorage` (this tab only, gone when it closes).
// ---------------------------------------------------------------------------------------------

const TEXT_PREFIX = 'alq-q:';
const TEXT_EVENT = 'alq-session-text-change';
const memoryText = new Map<string, string>();

function readText(key: string): string {
  const cached = memoryText.get(key);
  if (cached !== undefined) return cached;
  try {
    return window.sessionStorage.getItem(TEXT_PREFIX + key) ?? '';
  } catch {
    return '';
  }
}

function writeText(key: string, value: string): void {
  memoryText.set(key, value);
  try {
    if (value === '') window.sessionStorage.removeItem(TEXT_PREFIX + key);
    else window.sessionStorage.setItem(TEXT_PREFIX + key, value);
  } catch {
    // storage blocked: kept in memory for this page only
  }
  window.dispatchEvent(new Event(TEXT_EVENT));
}

function subscribeText(onChange: () => void): () => void {
  window.addEventListener(TEXT_EVENT, onChange);
  return () => window.removeEventListener(TEXT_EVENT, onChange);
}

/** Test helper: forget the in-memory texts (the next read goes to storage). */
export function resetSessionTextMemory(): void {
  memoryText.clear();
}

/** Search box text of one list (`key` = list name), restored when coming back to the list. */
export function useSessionText(key: string): [string, (value: string) => void] {
  const value = useSyncExternalStore(
    subscribeText,
    () => readText(key),
    () => '',
  );
  const set = useCallback((next: string) => writeText(key, next), [key]);
  return [value, set];
}

/**
 * A page past the end (a copied link, rows deleted meanwhile, more rows per page) jumps to the
 * last page instead of showing an empty list.
 */
export function useClampPage(
  page: number,
  total: number | undefined,
  pageSize: number,
  setPage: (page: number) => void,
): void {
  useEffect(() => {
    if (total === undefined) return;
    const last = Math.max(1, Math.ceil(total / pageSize));
    if (page > last) setPage(last);
  }, [page, total, pageSize, setPage]);
}
