import { createHash, randomBytes } from 'node:crypto';

/** 256-bit random token, base64url (43 chars). Only its SHA-256 is stored. */
export function newOpaqueToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export const OPAQUE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
