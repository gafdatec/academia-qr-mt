import type { EmailTemplateName } from '@alq/shared';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { type EmailGate, emailGate } from './email-gate.js';
import { MailDispatcher } from './mail-dispatcher.service.js';
import { MAIL_PROVIDER, type MailProvider } from './mail-provider.js';

/**
 * What business code needs from email (AGENTS rule 6): write outbox rows only for enabled
 * templates (`isEnabled`, inside the transaction) and `kick()` after the commit.
 */
@Injectable()
export class MailService implements EmailGate {
  private readonly gate: EmailGate;

  constructor(
    private readonly dispatcher: MailDispatcher,
    @Inject(MAIL_PROVIDER) private readonly provider: MailProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.gate = emailGate(config.EMAIL_ENABLED_TEMPLATES);
  }

  isEnabled(template: EmailTemplateName): boolean {
    return this.gate.isEnabled(template);
  }

  get enabledTemplates(): EmailTemplateName[] {
    return [...this.config.EMAIL_ENABLED_TEMPLATES];
  }

  get providerName(): string {
    return this.provider.name;
  }

  /** Background send of what the last commit queued (no-op when auto dispatch is off). */
  kick(): void {
    this.dispatcher.kick();
  }
}
