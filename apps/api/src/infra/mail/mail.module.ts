import { Global, Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { LogMailProvider } from './log-provider.js';
import { MailService } from './mail.service.js';
import { MailDispatcher } from './mail-dispatcher.service.js';
import { MAIL_PROVIDER, type MailProvider } from './mail-provider.js';
import { MailtrapMailProvider } from './mailtrap-provider.js';

/** B11 · email outbox delivery: Mailtrap in production, the log provider in development/tests. */
@Global()
@Module({
  providers: [
    {
      provide: MAIL_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): MailProvider => {
        if (config.MAIL_PROVIDER === 'log' || !config.MAILTRAP_API_TOKEN || !config.MAIL_FROM) {
          return new LogMailProvider();
        }
        return new MailtrapMailProvider({
          token: config.MAILTRAP_API_TOKEN,
          from: { email: config.MAIL_FROM, name: config.MAIL_FROM_NAME },
          replyTo: config.MAIL_REPLY_TO,
          sandboxInboxId:
            config.MAIL_PROVIDER === 'mailtrap-sandbox'
              ? config.MAILTRAP_SANDBOX_INBOX_ID
              : undefined,
        });
      },
    },
    MailDispatcher,
    MailService,
  ],
  exports: [MailService, MailDispatcher, MAIL_PROVIDER],
})
export class MailModule {}
