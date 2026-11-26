import { Global, Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { LogMailProvider } from './log-provider.js';
import { MailService } from './mail.service.js';
import { MailDispatcher } from './mail-dispatcher.service.js';
import { MAIL_PROVIDER, type MailProvider } from './mail-provider.js';
import { ResendMailProvider } from './resend-provider.js';

/** B11 · email outbox delivery: Resend in production (B25), the log provider in development/tests. */
@Global()
@Module({
  providers: [
    {
      provide: MAIL_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): MailProvider => {
        if (config.MAIL_PROVIDER === 'log' || !config.RESEND_API_KEY || !config.MAIL_FROM) {
          return new LogMailProvider();
        }
        return new ResendMailProvider({
          apiKey: config.RESEND_API_KEY,
          from: { email: config.MAIL_FROM, name: config.MAIL_FROM_NAME },
          replyTo: config.MAIL_REPLY_TO,
        });
      },
    },
    MailDispatcher,
    MailService,
  ],
  exports: [MailService, MailDispatcher, MAIL_PROVIDER],
})
export class MailModule {}
