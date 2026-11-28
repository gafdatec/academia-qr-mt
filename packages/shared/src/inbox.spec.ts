import { describe, expect, it } from 'vitest';
import {
  INBOX_ENVELOPE_VERSION,
  INBOX_PLAINTEXT_MAX_BYTES,
  InboxCryptoError,
  inboxAad,
  inboxKeyId,
  inboxKvKey,
  openInbox,
  parseInboxEnvelope,
  parseInboxPublicKey,
  sealInbox,
} from './inbox.js';
import { bytesToBase64Url } from './qr.js';

const ID = '0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f';
const AT = new Date('2026-11-29T15:00:00Z');
const DOC = JSON.stringify({ schemaVersion: 'acadexy.signup/1', name: 'Academia Ñandú' }, null, 2);

async function panelKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, publicKey: bytesToBase64Url(raw) };
}

const seal = (publicKey: string, plaintext = DOC) =>
  sealInbox({ plaintext, recipientPublicKey: publicKey, id: ID, createdAt: AT });

async function reason(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'none';
  } catch (e) {
    return e instanceof InboxCryptoError ? e.reason : String(e);
  }
}

describe('signup inbox envelope (B31, acadexy.inbox/1)', () => {
  it('seals and opens the exact text; Cloudflare only sees ciphertext', async () => {
    const k = await panelKeys();
    const env = await seal(k.publicKey);
    expect(env).toMatchObject({ v: INBOX_ENVELOPE_VERSION, id: ID, createdAt: AT.toISOString() });
    expect(env.kid).toBe(await inboxKeyId(parseInboxPublicKey(k.publicKey) as Uint8Array));
    const stored = JSON.stringify(env);
    expect(stored).not.toContain('Academia');
    expect(stored).not.toContain('signup/1');
    const parsed = parseInboxEnvelope(stored);
    if (!parsed) throw new Error('must parse');
    expect(await openInbox(parsed, k.privateKey, k.publicKey)).toBe(DOC);
  });

  it('uses a fresh ephemeral key and IV every time', async () => {
    const k = await panelKeys();
    const [a, b] = await Promise.all([seal(k.publicKey), seal(k.publicKey)]);
    expect(a.epk).not.toBe(b.epk);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it('refuses tampered ciphertext and swapped header fields (AAD)', async () => {
    const k = await panelKeys();
    const env = await seal(k.publicKey);
    const flip = `${env.ct.slice(0, 5)}${env.ct[5] === 'A' ? 'B' : 'A'}${env.ct.slice(6)}`;
    expect(await reason(openInbox({ ...env, ct: flip }, k.privateKey, k.publicKey))).toBe(
      'DECRYPT',
    );
    const otherId = { ...env, id: '11111111-2222-4333-8444-555555555555' };
    expect(await reason(openInbox(otherId, k.privateKey, k.publicKey))).toBe('DECRYPT');
    const otherDate = { ...env, createdAt: '2026-11-30T15:00:00.000Z' };
    expect(await reason(openInbox(otherDate, k.privateKey, k.publicKey))).toBe('DECRYPT');
    expect(inboxAad(env)).toBe(`${INBOX_ENVELOPE_VERSION}|${env.kid}|${ID}|${env.createdAt}`);
  });

  it('a different panel key is detected by kid before decrypting', async () => {
    const k = await panelKeys();
    const other = await panelKeys();
    const env = await seal(k.publicKey);
    expect(await reason(openInbox(env, other.privateKey, other.publicKey))).toBe('KID');
    // Same kid claimed but the wrong private key: still no plaintext.
    expect(await reason(openInbox(env, other.privateKey, k.publicKey))).toBe('DECRYPT');
  });

  it('rejects bad public keys and oversized documents', async () => {
    const k = await panelKeys();
    for (const bad of [
      '',
      'abc',
      `${k.publicKey}A`,
      `A${k.publicKey.slice(1)}`,
      `${k.publicKey.slice(0, 40)}${'A'.repeat(47)}`,
    ]) {
      expect(await reason(seal(bad))).toBe('KEY');
    }
    expect(parseInboxPublicKey(k.publicKey)?.length).toBe(65);
    const big = 'x'.repeat(INBOX_PLAINTEXT_MAX_BYTES + 1);
    expect(await reason(seal(k.publicKey, big))).toBe('TOO_LARGE');
  });

  it('parses envelopes strictly (exact version, no extra keys, capped size)', async () => {
    const k = await panelKeys();
    const env = await seal(k.publicKey);
    expect(parseInboxEnvelope(JSON.stringify(env))).toEqual(env);
    expect(parseInboxEnvelope(JSON.stringify({ ...env, extra: 1 }))).toBeNull();
    expect(parseInboxEnvelope(JSON.stringify({ ...env, v: 'acadexy.inbox/2' }))).toBeNull();
    expect(parseInboxEnvelope(JSON.stringify({ ...env, id: ID.toUpperCase() }))).toBeNull();
    expect(parseInboxEnvelope('not json')).toBeNull();
    expect(parseInboxEnvelope(`{"pad":"${'x'.repeat(48_000)}"}`)).toBeNull();
    expect(inboxKvKey(ID)).toBe(`signup:${ID}`);
  });
});
