import type { EmailTemplateName } from '@alq/shared';

/**
 * Which email templates are queued at all (EMAIL_ENABLED_TEMPLATES, B11). Disabled templates
 * keep their in-app notification; their email is simply never written to the outbox.
 */
export interface EmailGate {
  isEnabled(template: EmailTemplateName): boolean;
}

export function emailGate(enabled: readonly string[]): EmailGate {
  const set = new Set(enabled);
  return { isEnabled: (template) => set.has(template) };
}
