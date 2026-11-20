'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * F18 · rows per page of the office lists (25 / 50 / 100; the API caps `pageSize` at 100).
 * A wide screen shows more rows comfortably, so the choice is remembered in this browser
 * (`localStorage`, shared by every list; storage can throw and then it is not remembered).
 */
export const PAGE_SIZES = [25, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 25;
export const PAGE_SIZE_STORAGE_KEY = 'alq-page-size';
const CHANGE_EVENT = 'alq-page-size-change';

export function parsePageSize(value: unknown): PageSize {
  const n = typeof value === 'string' ? Number(value) : value;
  return PAGE_SIZES.find((size) => size === n) ?? DEFAULT_PAGE_SIZE;
}

let memory: PageSize | null = null;

export function readPageSize(): PageSize {
  if (memory !== null) return memory;
  try {
    return parsePageSize(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

export function setPageSize(size: PageSize): void {
  memory = parsePageSize(size);
  try {
    if (memory === DEFAULT_PAGE_SIZE) window.localStorage.removeItem(PAGE_SIZE_STORAGE_KEY);
    else window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(memory));
  } catch {
    // not remembered (storage blocked): still used on this page
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Test helper: forget the in-memory value (the next read goes to storage). */
export function resetPageSizeMemory(): void {
  memory = null;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === PAGE_SIZE_STORAGE_KEY) {
      memory = null;
      onChange();
    }
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function usePageSize(): [PageSize, (size: PageSize) => void] {
  const size = useSyncExternalStore(subscribe, readPageSize, () => DEFAULT_PAGE_SIZE);
  const set = useCallback((value: PageSize) => setPageSize(value), []);
  return [size, set];
}
