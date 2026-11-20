import {
  type MailProvider,
  MailSendError,
  type OutgoingEmail,
  safeReason,
} from './mail-provider.js';

const LIVE_URL = 'https://send.api.mailtrap.io/api/send';
const SANDBOX_URL = 'https://sandbox.api.mailtrap.io/api/send/';
const TIMEOUT_MS = 15_000;

export interface MailtrapOptions {
  token: string;
  from: { email: string; name: string };
  replyTo?: string;
  /** Set = Email Sandbox (test inbox), not real delivery. */
  sandboxInboxId?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Mailtrap Email API (transactional stream). Plain `fetch`, no SDK. Mailtrap has no
 * idempotency key: the outbox claim (one PROCESSING owner per row) prevents double sends; a
 * timeout after the request left is the only window for a duplicate.
 */
export class MailtrapMailProvider implements MailProvider {
  readonly name: string;
  private readonly url: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: MailtrapOptions) {
    this.name = options.sandboxInboxId ? 'mailtrap-sandbox' : 'mailtrap';
    this.url = options.sandboxInboxId
      ? `${SANDBOX_URL}${encodeURIComponent(options.sandboxInboxId)}`
      : LIVE_URL;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async send(message: OutgoingEmail): Promise<{ messageId: string }> {
    const body = {
      from: this.options.from,
      to: [
        message.to.name
          ? { email: message.to.email, name: message.to.name }
          : { email: message.to.email },
      ],
      ...(this.options.replyTo ? { reply_to: { email: this.options.replyTo } } : {}),
      subject: message.subject,
      html: message.html,
      text: message.text,
      category: message.template,
      custom_variables: { outbox_id: message.outboxId },
    };
    let res: Response;
    try {
      res = await this.fetchImpl(this.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.options.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error';
      throw new MailSendError(name === 'TimeoutError' ? 'TIMEOUT' : `NETWORK ${name}`, false);
    }
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      message_ids?: unknown;
      errors?: unknown;
    } | null;
    if (res.ok && json?.success === true && Array.isArray(json.message_ids)) {
      const id = json.message_ids[0];
      if (typeof id === 'string' && id) return { messageId: id.slice(0, 100) };
    }
    const first = Array.isArray(json?.errors) ? String(json.errors[0] ?? '') : '';
    const reason = safeReason(`HTTP ${res.status}${first ? `: ${first}` : ''}`);
    // 400/422 = the message itself is wrong. 401/403 (token), 429 (quota) and 5xx may recover.
    throw new MailSendError(reason, res.status === 400 || res.status === 422);
  }
}
