import { describe, expect, it } from 'vitest';
import { SiteCreateSchema, SiteListQuerySchema, SiteUpdateSchema } from './sites.js';

const base = {
  code: 'LIM-01',
  name: 'Local Lima',
  address: 'Av. Real 123',
  district: 'San Borja',
};
const create = (extra: Record<string, unknown> = {}) =>
  SiteCreateSchema.safeParse({ ...base, ...extra });

describe('SiteCreateSchema', () => {
  it('accepts the minimal payload (DB defaults for the rest)', () => {
    const r = create();
    expect(r.success).toBe(true);
    expect(r.data).toEqual(base);
  });

  it('trims and uppercases the code, collapses inner spaces in text', () => {
    const r = create({ code: '  lim-02 ', name: '  Local   Miraflores ' });
    expect(r.data?.code).toBe('LIM-02');
    expect(r.data?.name).toBe('Local Miraflores');
  });

  it.each(['H-01', 'HYOLIM-01', 'HYO01', 'LIM-1', 'LIM-0001'])('rejects code %s', (code) => {
    expect(create({ code }).success).toBe(false);
  });

  it('accepts Google Maps / OpenStreetMap https links', () => {
    expect(create({ mapsUrl: 'https://maps.app.goo.gl/abc' }).success).toBe(true);
    expect(create({ mapsUrl: 'https://www.openstreetmap.org/#map=17/-12.06/-75.21' }).success).toBe(
      true,
    );
  });

  it.each([
    'javascript:alert(1)',
    'http://maps.google.com/x',
    'https://evil.example/maps',
    'https://maps.google.com.evil.example/x',
    'https://user:pass@maps.google.com/x',
    'not a url',
  ])('rejects mapsUrl %s', (mapsUrl) => {
    expect(create({ mapsUrl }).success).toBe(false);
  });

  it('coordinates go together and have at most 6 decimals', () => {
    expect(create({ latitude: -12.065432, longitude: -75.210123 }).success).toBe(true);
    expect(create({ latitude: 0, longitude: 0 }).success).toBe(true);
    expect(create({ latitude: -12.06 }).success).toBe(false);
    expect(create({ latitude: null, longitude: -75.2 }).success).toBe(false);
    expect(create({ latitude: -12.0654321, longitude: -75.21 }).success).toBe(false);
    expect(create({ latitude: -91, longitude: 0 }).success).toBe(false);
    expect(create({ latitude: '-12.06', longitude: '-75.21' }).success).toBe(false);
  });

  it('enforces setting ranges and real booleans', () => {
    expect(create({ lateToleranceMinutes: 120, paymentGraceDays: 60 }).success).toBe(true);
    expect(create({ lateToleranceMinutes: 121 }).success).toBe(false);
    expect(create({ checkInOpensMinutesBefore: -1 }).success).toBe(false);
    expect(create({ dueSoonReminderDays: 1.5 }).success).toBe(false);
    expect(create({ sendAttendanceEmails: 'false' }).success).toBe(false);
  });

  it('rejects unknown keys (mass assignment) and control characters', () => {
    expect(create({ deletedAt: '2020-01-01T00:00:00Z' }).success).toBe(false);
    expect(create({ status: 'INACTIVE' }).success).toBe(false);
    expect(create({ name: 'Local\u0000X' }).success).toBe(false);
  });

  it('lowercases the email', () => {
    expect(create({ email: ' Local@Example.COM ' }).data?.email).toBe('local@example.com');
  });
});

describe('SiteUpdateSchema', () => {
  it('accepts a partial patch', () => {
    expect(SiteUpdateSchema.safeParse({ name: 'Nuevo nombre' }).success).toBe(true);
    expect(SiteUpdateSchema.safeParse({ status: 'INACTIVE' }).success).toBe(true);
  });

  it('rejects code, empty patches and unknown keys', () => {
    expect(SiteUpdateSchema.safeParse({ code: 'LIM-09' }).success).toBe(false);
    expect(SiteUpdateSchema.safeParse({}).success).toBe(false);
    expect(SiteUpdateSchema.safeParse({ passwordHash: 'x' }).success).toBe(false);
  });

  it('needs both coordinates in the same patch (or both null)', () => {
    expect(SiteUpdateSchema.safeParse({ latitude: -12.06 }).success).toBe(false);
    expect(SiteUpdateSchema.safeParse({ latitude: -12.06, longitude: -75.2 }).success).toBe(true);
    expect(SiteUpdateSchema.safeParse({ latitude: null, longitude: null }).success).toBe(true);
    expect(SiteUpdateSchema.safeParse({ latitude: null, longitude: -75.2 }).success).toBe(false);
  });
});

describe('SiteListQuerySchema', () => {
  it('parses strings from the query string', () => {
    const r = SiteListQuerySchema.parse({ includeDeleted: 'true', page: '2', pageSize: '100' });
    expect(r).toMatchObject({ includeDeleted: true, page: 2, pageSize: 100 });
  });

  it('includeDeleted: false/absent → false; anything else → error', () => {
    expect(SiteListQuerySchema.parse({ includeDeleted: 'false' }).includeDeleted).toBe(false);
    expect(SiteListQuerySchema.parse({}).includeDeleted).toBe(false);
    expect(SiteListQuerySchema.safeParse({ includeDeleted: '1' }).success).toBe(false);
    expect(SiteListQuerySchema.safeParse({ includeDeleted: ['true', 'false'] }).success).toBe(
      false,
    );
  });

  it('caps pageSize at 100', () => {
    expect(SiteListQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
  });
});
