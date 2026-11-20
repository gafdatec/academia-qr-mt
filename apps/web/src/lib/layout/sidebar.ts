'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * F18 · the admin sidebar can fold to icons on screens with a fixed sidebar (≥ 1024 px), so
 * laptops get the width back. The choice lives in this browser only (`localStorage`, not
 * personal data); storage can throw (private mode) and then it just is not remembered.
 */
export const SIDEBAR_STORAGE_KEY = 'alq-sidebar';
const CHANGE_EVENT = 'alq-sidebar-change';

export function parseSidebarCollapsed(value: unknown): boolean {
  return value === 'collapsed';
}

export function readSidebarCollapsed(): boolean {
  try {
    return parseSidebarCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY));
  } catch {
    return false;
  }
}

let memory: boolean | null = null;

function current(): boolean {
  return memory ?? readSidebarCollapsed();
}

export function setSidebarCollapsed(collapsed: boolean): void {
  memory = collapsed;
  try {
    if (collapsed) window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'collapsed');
    else window.localStorage.removeItem(SIDEBAR_STORAGE_KEY);
  } catch {
    // not remembered (storage blocked): still applied to this page
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Test helper: forget the in-memory value (the next read goes to storage). */
export function resetSidebarMemory(): void {
  memory = null;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SIDEBAR_STORAGE_KEY) {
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

export function useSidebarCollapsed(): [boolean, (collapsed: boolean) => void] {
  const collapsed = useSyncExternalStore(subscribe, current, () => false);
  const set = useCallback((value: boolean) => setSidebarCollapsed(value), []);
  return [collapsed, set];
}
