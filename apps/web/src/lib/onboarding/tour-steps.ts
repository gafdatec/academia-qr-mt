import { BRAND, type UserRole } from '@alq/shared';
import { copyFor, type GuideDefinition, type GuideStep } from './guide-types';

export interface ResolvedStep {
  /** null = centered card (step without target). */
  element: Element | null;
  title: string;
  body: string;
  side?: GuideStep['side'];
  align?: GuideStep['align'];
}

export type ElementFinder = (name: string) => Element | null;

/** On screen and not hidden by CSS (`hidden lg:block`, `sr-only`, a closed drawer…). */
export function isVisible(element: Element): boolean {
  const box = element.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

/** First visible `[data-tour="<name>"]` of the page (several may exist, e.g. hidden layouts). */
export function findTarget(name: string, root: ParentNode = document): Element | null {
  const all = root.querySelectorAll(`[data-tour="${CSS.escape(name)}"]`);
  for (const element of all) {
    if (isVisible(element)) return element;
  }
  return null;
}

/**
 * Steps of a guide that can be shown now: texts for the role, the first visible target of each
 * step; a step whose target is not on screen is dropped (a button the role lacks, an empty
 * list, a section of the other layout).
 */
export function resolveSteps(
  guide: GuideDefinition,
  role: UserRole,
  find: ElementFinder = (name) => findTarget(name),
  /** F40: replaces `{academia}` in the titles. */
  academyName: string = BRAND.name,
): ResolvedStep[] {
  const steps: ResolvedStep[] = [];
  for (const step of guide.steps) {
    let element: Element | null = null;
    if (step.target !== undefined) {
      const names = typeof step.target === 'string' ? [step.target] : step.target;
      for (const name of names) {
        element = find(name);
        if (element) break;
      }
      if (!element) continue;
    }
    steps.push({
      element,
      title: copyFor(step.title, role).replace('{academia}', academyName),
      body: copyFor(step.body, role),
      side: step.side,
      align: step.align,
    });
  }
  return steps;
}

/** True when the guide has something to show (at least one step with a target on screen). */
export function hasTargets(steps: readonly ResolvedStep[]): boolean {
  return steps.some((step) => step.element !== null);
}

/**
 * Waits until the screen settled (data loaded, lists drawn): the resolvable steps stop changing
 * for two polls, or `timeoutMs` passed. Resolves with the steps (maybe empty).
 */
export function waitForSteps(
  resolve: () => ResolvedStep[],
  {
    intervalMs = 200,
    timeoutMs = 4_000,
    signal,
  }: {
    intervalMs?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<ResolvedStep[]> {
  return new Promise((done) => {
    const started = Date.now();
    let last = -1;
    let stable = 0;
    const tick = () => {
      if (signal?.aborted) return done([]);
      const steps = resolve();
      const count = hasTargets(steps) ? steps.length : 0;
      stable = count > 0 && count === last ? stable + 1 : 0;
      last = count;
      if (stable >= 2 || Date.now() - started >= timeoutMs) return done(steps);
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}
