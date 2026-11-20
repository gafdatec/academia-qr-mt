import { vi } from 'vitest';

type Listener = () => void;

/** A fake `matchMedia` whose viewport width can change (min-width queries in rem, 16 px). */
export function mockViewport(width: number) {
  const listeners = new Set<Listener>();
  const state = { width };
  const matches = (query: string) => {
    const rem = /min-width:\s*([\d.]+)rem/.exec(query)?.[1];
    return rem !== undefined && state.width >= Number(rem) * 16;
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      get matches() {
        return matches(query);
      },
      media: query,
      addEventListener: (_: string, fn: Listener) => listeners.add(fn),
      removeEventListener: (_: string, fn: Listener) => listeners.delete(fn),
    })),
  );
  return {
    resize(next: number) {
      state.width = next;
      for (const fn of [...listeners]) fn();
    },
    listeners,
  };
}
