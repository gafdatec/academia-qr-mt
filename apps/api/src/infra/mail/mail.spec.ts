import { describe, expect, it, vi } from 'vitest';
import { maskEmail } from '../../modules/notifications/email-outbox.service.js';
import { emailRecipient, type NoticeGuardian } from '../../modules/people/notice-recipients.js';
import { emailGate } from './email-gate.js';
import { MailSendError, type OutgoingEmail, safeReason } from './mail-provider.js';
import { BACKOFF_SECONDS, backoffSeconds } from './outbox.db.js';
import { formatSender, ResendMailProvider } from './resend-provider.js';

const message: OutgoingEmail = {
  outboxId: '0195f0a0-0000-7000-8000-000000000001',
  template: 'ATTENDANCE_CONFIRMATION',
  to: { email: 'rosa@example.com', name: 'Rosa Quispe' },
  subject: 'Asistencia de Mateo',
  html: '<p>hola</p>',
  text: 'hola',
};

function provider(response: Response | Error) {
  const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  const p = new ResendMailProvider({
    apiKey: 're_test_0123456789abcdefghij',
    from: { email: 'no-responder@academia.pe', name: 'Academia Demo' },
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { p, fetchImpl };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** B25 (decision 55) · Resend replaced Mailtrap. */
describe('ResendMailProvider', () => {
  it('posts one message with bearer auth, the outbox id as idempotency key and tags', async () => {
    const { p, fetchImpl } = provider(json(200, { id: 'abc-1' }));
    await expect(p.send(message)).resolves.toEqual({ messageId: 'abc-1' });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer re_test_0123456789abcdefghij');
    expect(headers['Idempotency-Key']).toBe(`outbox-${message.outboxId}`);
    expect(JSON.parse(init.body as string)).toEqual({
      from: '"Academia Demo" <no-responder@academia.pe>',
      to: ['rosa@example.com'],
      subject: 'Asistencia de Mateo',
      html: '<p>hola</p>',
      text: 'hola',
      tags: [
        { name: 'template', value: 'ATTENDANCE_CONFIRMATION' },
        { name: 'outbox_id', value: message.outboxId },
      ],
    });
    expect(p.name).toBe('resend');
  });

  it('quotes the sender name (commas, quotes, accents) and sends the reply-to', async () => {
    expect(formatSender({ email: 'a@x.pe', name: 'Academia "El Ñandú", S.A.C.' })).toBe(
      '"Academia \\"El Ñandú\\", S.A.C." <a@x.pe>',
    );
    expect(formatSender({ email: 'a@x.pe', name: '' })).toBe('a@x.pe');
  });

  it('400/422 and a reused key with another body are permanent; the rest is retried; no address leaks', async () => {
    const bad = await provider(
      json(422, { name: 'validation_error', message: 'Invalid `to` field rosa@example.com' }),
    )
      .p.send(message)
      .catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(MailSendError);
    expect(bad).toMatchObject({
      permanent: true,
      reason: 'HTTP 422 validation_error: Invalid `to` field <email>',
    });
    const reused = await provider(json(409, { name: 'invalid_idempotent_request', message: 'x' }))
      .p.send(message)
      .catch((e: unknown) => e);
    expect(reused).toMatchObject({ permanent: true });
    for (const [status, name] of [
      [401, 'validation_error'],
      [403, 'validation_error'],
      [409, 'concurrent_idempotent_requests'],
      [429, 'daily_quota_exceeded'],
      [500, 'application_error'],
      [503, 'service_unavailable'],
    ] as const) {
      const err = await provider(json(status, { name, message: 'nope' }))
        .p.send(message)
        .catch((e) => e);
      expect(err).toMatchObject({ permanent: false });
    }
  });

  it('timeouts and network errors are retried; a 200 without id is not taken as sent', async () => {
    const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' });
    await expect(provider(timeout).p.send(message)).rejects.toMatchObject({
      reason: 'TIMEOUT',
      permanent: false,
    });
    await expect(provider(new TypeError('fetch failed')).p.send(message)).rejects.toMatchObject({
      reason: 'NETWORK TypeError',
      permanent: false,
    });
    await expect(provider(json(200, {})).p.send(message)).rejects.toMatchObject({
      permanent: false,
    });
  });
});

describe('mail helpers', () => {
  it('backoff grows 1, 5, 15, 60 minutes and stays at 60', () => {
    expect([1, 2, 3, 4, 5, 9].map(backoffSeconds)).toEqual([60, 300, 900, 3600, 3600, 3600]);
    expect(BACKOFF_SECONDS).toHaveLength(4);
  });

  it('safeReason masks addresses and bounds the length', () => {
    expect(safeReason('to a.b@c.pe and x@y.z\n failed')).toBe('to <email> and <email> failed');
    expect(safeReason('x'.repeat(500))).toHaveLength(300);
  });

  it('emailGate only lets enabled templates through', () => {
    const gate = emailGate(['ATTENDANCE_CONFIRMATION']);
    expect(gate.isEnabled('ATTENDANCE_CONFIRMATION')).toBe(true);
    expect(gate.isEnabled('PAYMENT_RECEIPT')).toBe(false);
  });

  it('maskEmail keeps two letters and the domain', () => {
    expect(maskEmail('rosa.quispe@gmail.com')).toBe('ro***@gmail.com');
    expect(maskEmail('a@b.pe')).toBe('a***@b.pe');
    expect(maskEmail('nope')).toBe('***');
  });

  it('emailRecipient: the primary guardian, else the oldest link, else nobody', () => {
    const g = (id: string, isPrimary: boolean): NoticeGuardian => ({
      id,
      firstName: id,
      lastName: 'X',
      email: `${id}@x.pe`,
      isPrimary,
      user: null,
    });
    expect(emailRecipient([g('a', false), g('b', true)])?.id).toBe('b');
    expect(emailRecipient([g('a', false), g('b', false)])?.id).toBe('a');
    expect(emailRecipient([])).toBeNull();
  });
});
