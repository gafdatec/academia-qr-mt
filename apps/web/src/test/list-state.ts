import { clearListParams, resetSessionTextMemory } from '@/lib/layout/list-params';

/** F19 · lists keep page and filters in the URL and the search text in this tab: reset both. */
export function resetListState(): void {
  clearListParams();
  resetSessionTextMemory();
  try {
    window.sessionStorage.clear();
  } catch {
    // no storage in this environment
  }
}
