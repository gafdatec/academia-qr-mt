import { type ParsedQr, parseQrPayload, verifyQrSignature } from '@alq/shared';

export type LocalCheck =
  | { ok: true; qr: ParsedQr; text: string; verified: boolean }
  | { ok: false; reason: 'format' | 'signature' };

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
 * Immediate feedback before calling the API (ARQUITECTURA §7.1): a text that is not an ALQR1
 * code, or whose signature does not match the academy's public key, is refused here and never
 * sent. Without a key or Ed25519 support the code goes to the API unverified (it re-checks).
 */
export async function checkQrLocally(
  text: string,
  publicKey: { raw: Uint8Array; base64Url: string } | null,
): Promise<LocalCheck> {
  const qr = parseQrPayload(text);
  if (!qr) return { ok: false, reason: 'format' };
  const clean = text.trim();
  if (!publicKey || !(await ed25519Supported(publicKey.raw))) {
    return { ok: true, qr, text: clean, verified: false };
  }
  const valid = await verifyQrSignature(qr, publicKey.base64Url);
  return valid ? { ok: true, qr, text: clean, verified: true } : { ok: false, reason: 'signature' };
}
