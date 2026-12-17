import { checkQrForAcademy, type ParsedQr, parseQrPayload } from '@alq/shared';
import type { QrPublicKey } from './qr-api';

/** Why the scanner refuses a code before calling the API. */
export type LocalRefusal = 'format' | 'signature' | 'other-academy';

export type LocalCheck =
  | { ok: true; qr: ParsedQr; text: string; verified: boolean }
  | { ok: false; reason: LocalRefusal };

let support: Promise<boolean> | null = null;

/**
 * WebCrypto Ed25519 is missing in older browsers (Safari < 17, Chrome < 137): there the scanner
 * skips the local check and the API decides alone (it always verifies). Cached per page.
 */
export function ed25519Supported(publicKeyRaw: Uint8Array): Promise<boolean> {
  support ??= (async () => {
    try {
      const subtle = globalThis.crypto?.subtle;
      if (!subtle) return false;
      await subtle.importKey('raw', new Uint8Array(publicKeyRaw), { name: 'Ed25519' }, false, [
        'verify',
      ]);
      return true;
    } catch {
      return false;
    }
  })();
  return support;
}

/** Test hook: forget the cached support answer. */
export function resetEd25519Support(): void {
  support = null;
}

/**
 * Immediate feedback before calling the API (ARQUITECTURA §7.1): a text that is not an
 * academy code, or whose signature does not match the academy's public key, is refused here and never
 * sent. Without a key or Ed25519 support the code goes to the API unverified (it re-checks).
 * F40: same rules as the API (`checkQrForAcademy`). A code of another academy of the pool is told
 * apart even without Ed25519 support, because it names its academy.
 */
export async function checkQrLocally(
  text: string,
  publicKey: Pick<QrPublicKey, 'raw' | 'dto'> | null,
): Promise<LocalCheck> {
  const qr = parseQrPayload(text);
  if (!qr) return { ok: false, reason: 'format' };
  const clean = text.trim();
  if (publicKey && qr.academyId !== null && qr.academyId !== (publicKey.dto.academyId ?? null)) {
    return { ok: false, reason: 'other-academy' };
  }
  if (!publicKey || !(await ed25519Supported(publicKey.raw))) {
    return { ok: true, qr, text: clean, verified: false };
  }
  const result = await checkQrForAcademy(qr, publicKey.dto);
  if (result === 'ok') return { ok: true, qr, text: clean, verified: true };
  return { ok: false, reason: result === 'other-academy' ? 'other-academy' : 'signature' };
}
