import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { MailProvider, OutgoingEmail } from './mail-provider.js';

/**
 * Development/tests: nothing leaves the API. The message counts as sent; only ids are logged
 * (never the address, the subject or the body: they carry personal data).
 */
export class LogMailProvider implements MailProvider {
  readonly name = 'log';
  private readonly logger = new Logger('LogMailProvider');

  async send(message: OutgoingEmail): Promise<{ messageId: string }> {
    const messageId = `log-${randomUUID()}`;
    this.logger.log(`email ${message.outboxId} (${message.template}) "sent" by the log provider`);
    return { messageId };
  }
}
