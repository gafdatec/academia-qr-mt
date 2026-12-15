/** One message handed to the mail provider (already rendered). */
export interface OutgoingEmail {
  /** Outbox row id (logs and provider metadata only). */
  outboxId: string;
  template: string;
  to: { email: string; name: string | null };
  subject: string;
  html: string;
  text: string;
  /** B41: sender and Reply-To of the academy (pool). Absent = the ones of the installation. */
  sender?: MailSender;
}

export interface MailSender {
  from: { email: string; name: string };
  replyTo?: string;
}

export interface MailProvider {
  readonly name: string;
  /** Resolves with the provider message id; throws {@link MailSendError} when not accepted. */
  send(message: OutgoingEmail): Promise<{ messageId: string }>;
}

export const MAIL_PROVIDER = Symbol('MAIL_PROVIDER');

/**
 * The provider did not accept the message. `permanent` = retrying will not help (invalid
 * address, rejected content); otherwise the dispatcher retries with backoff. `reason` is short
 * and never contains personal data (it is stored in `email_outbox.last_error`).
 */
export class MailSendError extends Error {
  constructor(
    readonly reason: string,
    readonly permanent: boolean,
  ) {
    super(reason);
    this.name = 'MailSendError';
  }
}

const EMAIL_IN_TEXT = /[^\s@]+@[^\s@]+/g;

/** Short, personal-data-free description of a provider error for `last_error`. */
export function safeReason(text: string): string {
  return text.replace(EMAIL_IN_TEXT, '<email>').replace(/\s+/g, ' ').trim().slice(0, 300);
}
