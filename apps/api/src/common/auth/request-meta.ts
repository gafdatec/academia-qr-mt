import type { Request } from 'express';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

/** Client IP (honours the validated TRUST_PROXY setting) and a bounded user agent. */
export function requestMeta(req: Request): RequestMeta {
  const ua = req.headers['user-agent'];
  return {
    ip: req.ip ? req.ip.slice(0, 64) : null,
    userAgent: typeof ua === 'string' && ua.length > 0 ? ua.slice(0, 300) : null,
  };
}

/** Reads one cookie from the raw header (no cookie-parser dependency, no signed cookies). */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const raw = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
