import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GuideDefinition } from './guide-types';
import { hasTargets, type ResolvedStep, resolveSteps, waitForSteps } from './tour-steps';

const node = (name: string) => ({ name }) as unknown as Element;

const GUIDE: GuideDefinition = {
  title: 'Prueba',
  summary: 'Resumen',
  routes: ['/admin/prueba'],
  steps: [
    { title: 'Intro', body: 'Sin elemento' },
    { target: ['nav', 'nav-toggle'], title: 'Menú', body: 'Menú principal', side: 'right' },
    { target: 'page-action', title: 'Nuevo', body: 'Botón que el rol no tiene' },
    {
      target: 'page-list',
      title: (role) => (role === 'GUARDIAN' ? 'Tus hijos' : 'Lista'),
      body: 'Elementos',
    },
  ],
};

afterEach(() => {
  vi.useRealTimers();
});

describe('F25 · resolveSteps', () => {
  it('keeps centered steps, takes the first visible alternative and drops missing targets', () => {
    const visible = new Map([
      ['nav-toggle', node('nav-toggle')],
      ['page-list', node('page-list')],
    ]);
    const steps = resolveSteps(GUIDE, 'SITE_ADMIN', (name) => visible.get(name) ?? null);
    expect(steps.map((s) => s.title)).toEqual(['Intro', 'Menú', 'Lista']);
    expect(steps[0]?.element).toBeNull();
    expect(steps[1]?.element).toBe(visible.get('nav-toggle'));
    expect(steps[1]?.side).toBe('right');
  });

  it('uses the texts of the role', () => {
    const steps = resolveSteps(GUIDE, 'GUARDIAN', () => node('x'));
    expect(steps.map((s) => s.title)).toContain('Tus hijos');
  });

  it('a guide with only centered steps has no targets', () => {
    const steps = resolveSteps(GUIDE, 'SITE_ADMIN', () => null);
    expect(steps).toHaveLength(1);
    expect(hasTargets(steps)).toBe(false);
  });
});

describe('F25 · waitForSteps', () => {
  const step = (element: Element | null): ResolvedStep => ({ element, title: 't', body: 'b' });

  it('waits until the screen settles (same steps on two polls)', async () => {
    vi.useFakeTimers();
    const results = [[], [step(node('a'))], [step(node('a')), step(node('b'))]];
    let calls = 0;
    const resolve = () => results[Math.min(calls++, results.length - 1)] as ResolvedStep[];
    const done = waitForSteps(resolve, { intervalMs: 100, timeoutMs: 5_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await done).toHaveLength(2);
    expect(calls).toBe(5); // 0, 1, 2 (changes), then 2 stable polls
  });

  it('gives up after the timeout and returns what there is', async () => {
    vi.useFakeTimers();
    const done = waitForSteps(() => [step(null)], { intervalMs: 100, timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(600);
    expect(await done).toHaveLength(1);
  });

  it('returns nothing once aborted', async () => {
    const abort = new AbortController();
    abort.abort();
    expect(await waitForSteps(() => [step(node('a'))], { signal: abort.signal })).toEqual([]);
  });
});
