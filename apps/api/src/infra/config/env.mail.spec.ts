import { describe, expect, it, vi } from 'vitest';
import type { OutgoingEmail } from '../mail/mail-provider.js';
import { MailtrapMailProvider } from '../mail/mailtrap-provider.js';
import { InvalidEnvironmentError, loadConfig, type RawEnv } from './env.schema.js';

const base: RawEnv = {
  APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:secret-db-pw@localhost:5433/academia_qr',
  REDIS_URL: 'redis://:secret-redis-pw@localhost:6380',
  JWT_ACCESS_SECRET: 'dev-only-access-secret-0123456789abcdef',
  QR_SIGNING_PRIVATE_KEY: 'q8m1Vz3x0bYb2l9Kc4Qf7Rr6Ss5Tt4Uu3Vv2Ww1Xx0Y',
  MAIL_PROVIDER: 'mailtrap',
  MAILTRAP_API_TOKEN: 'token-0123456789abcdefghij',
};

/** One GafdaTec sending subdomain for every academy; the local part is the INSTANCE_ID. */
const SHARED_FROM = 'Academia Los Andes <academia-x@notificaciones.example.com>';

const problemsOf = (env: RawEnv): string[] => {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof InvalidEnvironmentError) return error.problems;
    throw error;
  }
  throw new Error('expected loadConfig to throw');
};

/** B21 (decision 45): sender per installation on the shared subdomain + Reply-To of the academy. */
describe('B21 sender per academy', () => {
  it('MAIL_FROM "Name <address>" on the shared subdomain: the name wins over MAIL_FROM_NAME', () => {
    const config = loadConfig({ ...base, MAIL_FROM: SHARED_FROM, MAIL_FROM_NAME: 'Otro nombre' });
    expect(config.MAIL_FROM).toBe('academia-x@notificaciones.example.com');
    expect(config.MAIL_FROM_NAME).toBe('Academia Los Andes');
  });

  it('MAIL_REPLY_TO is optional and may be any mailbox of the academy (even Gmail)', () => {
    expect(loadConfig({ ...base, MAIL_FROM: SHARED_FROM }).MAIL_REPLY_TO).toBeUndefined();
    const config = loadConfig({
      ...base,
      MAIL_FROM: SHARED_FROM,
      MAIL_REPLY_TO: 'losandes.academia@gmail.com',
    });
    expect(config.MAIL_REPLY_TO).toBe('losandes.academia@gmail.com');
  });

  it('a malformed MAIL_REPLY_TO stops the boot', () => {
    const problems = problemsOf({ ...base, MAIL_FROM: SHARED_FROM, MAIL_REPLY_TO: 'academia' });
    expect(problems.some((p) => p.startsWith('MAIL_REPLY_TO:'))).toBe(true);
  });

  it('B21-A: line breaks or control characters in the sender name stop the boot', () => {
    for (const env of [
      { MAIL_FROM: 'Academia\r\nBcc: x@example.com <academia-x@notificaciones.example.com>' },
      { MAIL_FROM: 'Academia\tX <academia-x@notificaciones.example.com>' },
      { MAIL_FROM_NAME: 'Academia\nBcc: x@example.com' },
    ]) {
      const problems = problemsOf({ ...base, ...env });
      expect(problems.some((p) => /^MAIL_FROM(_NAME)?:/.test(p))).toBe(true);
    }
    expect(
      problemsOf({ ...base, MAIL_REPLY_TO: 'a@example.com\r\nBcc: x@example.com' }).some((p) =>
        p.startsWith('MAIL_REPLY_TO:'),
      ),
    ).toBe(true);
  });

  it('Mailtrap receives the academy name as sender and its address as reply_to', async () => {
    const fetchImpl = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ success: true, message_ids: ['m-1'] }), { status: 200 }),
    );
    const provider = new MailtrapMailProvider({
      token: 'token-0123456789abcdefghij',
      from: { email: 'academia-x@notificaciones.example.com', name: 'Academia Los Andes' },
      replyTo: 'losandes.academia@gmail.com',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const message: OutgoingEmail = {
      outboxId: '0195f0a0-0000-7000-8000-000000000021',
      template: 'ATTENDANCE_CONFIRMATION',
      to: { email: 'rosa@example.com', name: 'Rosa Quispe' },
      subject: 'Asistencia de Mateo',
      html: '<p>hola</p>',
      text: 'hola',
    };
    await provider.send(message);
    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.from).toEqual({
      email: 'academia-x@notificaciones.example.com',
      name: 'Academia Los Andes',
    });
    expect(body.reply_to).toEqual({ email: 'losandes.academia@gmail.com' });
  });
});
