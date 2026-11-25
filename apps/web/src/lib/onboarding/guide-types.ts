import type { UserRole } from '@alq/shared';

/** Text that may change with the role (e.g. a guardian reads "tus hijos", a student "tú"). */
export type GuideCopy = string | ((role: UserRole) => string);

/**
 * One step of a guide. `target` names a `data-tour` attribute of the screen (never a CSS class:
 * the guides survive design changes); with several names the first one VISIBLE is used (e.g.
 * the sidebar on a PC, the "Abrir menú" button on a phone). Without `target` the step is a
 * centered card. A step whose target is not on screen (e.g. a button the role does not have,
 * an empty list) is skipped.
 */
export interface GuideStep {
  target?: string | readonly string[];
  title: GuideCopy;
  body: GuideCopy;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
}

export interface GuideDefinition {
  /** Name in the help menu and the guide's eyebrow ("Guía · Alumnos"). */
  title: string;
  /** One line under the name in the help menu. */
  summary: GuideCopy;
  /** Screens where the guide runs (exact paths, without a trailing slash). */
  routes: readonly string[];
  steps: readonly GuideStep[];
}

export function copyFor(copy: GuideCopy, role: UserRole): string {
  return typeof copy === 'function' ? copy(role) : copy;
}
