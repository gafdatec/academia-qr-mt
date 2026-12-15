import {
  type MailProvider,
  MailSendError,
  type OutgoingEmail,
  safeReason,
} from './mail-provider.js';

const RESEND_URL = 'https://api.resend.com/emails';
const TIMEOUT_MS = 15_000;

export interface ResendOptions {
  apiKey: string;
  from: { email: string; name: string };
  replyTo?: string;
  fetchImpl?: typeof fetch;
}

/** `"Academia Ñandú" <x@notificaciones.acadexy.app>`: the name always quoted (RFC 5322). */
export function formatSender(from: { email: string; name: string }): string {
  const name = from.name.replace(/[\\"]/g, '\\$&');
  return name ? `"${name}" <${from.email}>` : from.email;
}

/** Resend tags only take ASCII letters, digits, `_` and `-` (max 256). */
function tag(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 256) || '_';
}

/**
 * B25 (decision 55) · Resend Email API, plain `fetch`, no SDK. The outbox row id is the
 * `Idempotency-Key` (kept 24 h by Resend), so a retry after a timeout whose request did reach
 * Resend returns the first answer instead of sending a second email. The recipient goes as the
 * bare address (no display name to escape); the name stays in the template greeting.
 */
export class ResendMailProvider implements MailProvider {
  readonly name = 'resend';
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: ResendOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async send(message: OutgoingEmail): Promise<{ messageId: string }> {
    const { from, replyTo } = message.sender ?? this.options;
    const body = {
      from: formatSender(from),
      to: [message.to.email],
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject: message.subject,
      html: message.html,
      text: message.text,
      tags: [
        { name: 'template', value: tag(message.template) },
        { name: 'outbox_id', value: tag(message.outboxId) },
      ],
    };
    let res: Response;
    try {
      res = await this.fetchImpl(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Idempotency-Key': `outbox-${message.outboxId}`.slice(0, 256),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error';
      throw new MailSendError(name === 'TimeoutError' ? 'TIMEOUT' : `NETWORK ${name}`, false);
    }
    const json = (await res.json().catch(() => null)) as {
      id?: unknown;
      name?: unknown;
      message?: unknown;
    } | null;
    if (res.ok && typeof json?.id === 'string' && json.id) {
      return { messageId: json.id.slice(0, 100) };
    }
    const code = typeof json?.name === 'string' ? json.name : '';
    const detail = typeof json?.message === 'string' ? json.message : '';
    const reason = safeReason(
      `HTTP ${res.status}${code ? ` ${code}` : ''}${detail ? `: ${detail}` : ''}`,
    );
    // 400/422 = the message itself is wrong; 409 invalid_idempotent_request = same key, other
    // body. 401/403 (key, domain), 409 concurrent, 429 (quota/rate) and 5xx may recover.
    const permanent =
      res.status === 400 || res.status === 422 || code === 'invalid_idempotent_request';
    throw new MailSendError(reason, permanent);
  }
}
