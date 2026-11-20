import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { readCookie, requestMeta } from './request-meta.js';

const req = (headers: Record<string, string>, ip?: string) =>
  ({ headers, ip }) as unknown as Request;

describe('request meta', () => {
  it('reads one cookie, tolerating spaces and bad encodings', () => {
    const r = req({ cookie: 'a=1; alq_at=tok%2Ben; bad=%E0%A4%A' });
    expect(readCookie(r, 'alq_at')).toBe('tok+en');
    expect(readCookie(r, 'bad')).toBeUndefined();
    expect(readCookie(r, 'missing')).toBeUndefined();
    expect(readCookie(req({}), 'alq_at')).toBeUndefined();
  });

  it('bounds the user agent and the ip', () => {
    const meta = requestMeta(req({ 'user-agent': 'x'.repeat(500) }, '203.0.113.9'));
    expect(meta.userAgent).toHaveLength(300);
    expect(meta.ip).toBe('203.0.113.9');
    expect(requestMeta(req({})).userAgent).toBeNull();
  });
});
