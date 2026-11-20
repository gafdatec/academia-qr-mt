import { describe, expect, it, vi } from 'vitest';
import { maskEmail } from '../../modules/notifications/email-outbox.service.js';
import { emailRecipient, type NoticeGuardian } from '../../modules/people/notice-recipients.js';
import { emailGate } from './email-gate.js';
import { MailSendError, type OutgoingEmail, safeReason } from './mail-provider.js';
import { MailtrapMailProvider } from './mailtrap-provider.js';
import { BACKOFF_SECONDS, backoffSeconds } from './outbox.db.js';

const message: OutgoingEmail = {
  outboxId: '0195f0a0-0000-7000-8000-000000000001',
  template: 'ATTENDANCE_CONFIRMATION',
  to: { email: 'rosa@example.com', name: 'Rosa Quispe' },
  subject: 'Asistencia de Mateo',
  html: '<p>hola</p>',
  text: 'hola',
};

function provider(response: Response | Error, sandbox?: string) {
  const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  const p = new MailtrapMailProvider({
    token: 'token-0123456789abcdefghij',
    from: { email: 'no-responder@academia.pe', name: 'Academia Demo' },
    sandboxInboxId: sandbox,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { p, fetchImpl };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('MailtrapMailProvider', () => {
  it('posts one transactional message with bearer auth and returns the message id', async () => {
    const { p, fetchImpl } = provider(json(200, { success: true, message_ids: ['abc-1'] }));
    await expect(p.send(message)).resolves.toEqual({ messageId: 'abc-1' });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://send.api.mailtrap.io/api/send');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer token-0123456789abcdefghij',
    );
    expect(JSON.parse(init.body as string)).toMatchObject({
      from: { email: 'no-responder@academia.pe' },
      to: [{ email: 'rosa@example.com', name: 'Rosa Quispe' }],
      subject: 'Asistencia de Mateo',
      text: 'hola',
      category: 'ATTENDANCE_CONFIRMATION',
      custom_variables: { outbox_id: message.outboxId },
    });
    expect(p.name).toBe('mailtrap');
  });

  it('sandbox: posts to the test inbox', async () => {
    const { p, fetchImpl } = provider(json(200, { success: true, message_ids: ['x'] }), '123');
    await p.send(message);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('https://sandbox.api.mailtrap.io/api/send/123');
    expect(p.name).toBe('mailtrap-sandbox');
  });

  it('400/422 are permanent; 401, 429 and 5xx are retried; the address never leaks', async () => {
    const bad = await provider(json(400, { errors: ['Invalid recipient rosa@example.com'] }))
      .p.send(message)
      .catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(MailSendError);
    expect(bad).toMatchObject({ permanent: true, reason: 'HTTP 400: Invalid recipient <email>' });
    for (const status of [401, 403, 429, 500, 503]) {
      const err = await provider(json(status, { errors: ['nope'] }))
        .p.send(message)
        .catch((e) => e);
      expect(err).toMatchObject({ permanent: false });
    }
  });

  it('timeouts and network errors are retried; an odd 200 is not taken as sent', async () => {
    const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' });
    await expect(provider(timeout).p.send(message)).rejects.toMatchObject({
      reason: 'TIMEOUT',
      permanent: false,
    });
    await expect(provider(new TypeError('fetch failed')).p.send(message)).rejects.toMatchObject({
      reason: 'NETWORK TypeError',
      permanent: false,
    });
    await expect(provider(json(200, { success: false })).p.send(message)).rejects.toMatchObject({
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
