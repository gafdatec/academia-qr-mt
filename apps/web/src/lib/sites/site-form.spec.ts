import { SiteCreateSchema, SiteUpdateSchema } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { site } from '@/test/fixtures';
import {
  newSiteFormValues,
  type SiteFormInput,
  siteFormSchema,
  siteFormValues,
  toSiteCreatePayload,
  toSiteUpdatePayload,
} from './site-form';

const filled = (over: Partial<SiteFormInput> = {}): SiteFormInput => ({
  ...newSiteFormValues(),
  code: ' lim-01 ',
  name: '  Lima   Centro ',
  address: 'Av. Giráldez 123',
  district: 'Lima',
  ...over,
});

describe('site form → API', () => {
  it('a new site with the defaults passes SiteCreateSchema', () => {
    const data = siteFormSchema.parse(filled());
    const payload = toSiteCreatePayload(data);
    expect(payload.code).toBe('LIM-01');
    expect(payload.name).toBe('Lima Centro');
    expect(payload).not.toHaveProperty('status');
    expect(SiteCreateSchema.safeParse(payload).success).toBe(true);
  });

  it.each([
    {
      name: 'complete',
      over: {
        latitude: '-12,065',
        longitude: '-75.2049',
        phone: '964 123 456',
        email: ' Sede@ALQ.pe ',
        mapsUrl: 'https://www.google.com/maps/@-12.06,-75.2,17z',
        reference: 'Frente al parque',
      },
    },
    {
      name: 'empty optionals',
      over: { latitude: '', longitude: '', phone: '', email: '', mapsUrl: '', reference: '   ' },
    },
    {
      name: 'limits',
      over: {
        checkInOpensMinutesBefore: '180',
        lateToleranceMinutes: '0',
        paymentGraceDays: '60',
        dueSoonReminderDays: '30',
        makeupCreditDays: '365',
        latitude: '90',
        longitude: '-180',
      },
    },
  ])('$name: whatever the form accepts, the API accepts', ({ over }) => {
    const data = siteFormSchema.parse(filled(over));
    expect(SiteCreateSchema.safeParse(toSiteCreatePayload(data)).success).toBe(true);
  });

  it.each([
    ['code', { code: 'HYO1' }],
    ['latitude', { latitude: '-91', longitude: '-75' }],
    ['latitude', { latitude: '-12.1234567', longitude: '-75' }],
    ['longitude', { latitude: '-12.06', longitude: '' }],
    ['latitude', { latitude: '', longitude: '-75.2' }],
    ['mapsUrl', { mapsUrl: 'javascript:alert(1)' }],
    ['mapsUrl', { mapsUrl: 'https://evil.example/maps' }],
    ['phone', { phone: '12ab' }],
    ['email', { email: 'nope' }],
    ['checkInOpensMinutesBefore', { checkInOpensMinutesBefore: '181' }],
    ['paymentGraceDays', { paymentGraceDays: '1.5' }],
    ['makeupCreditDays', { makeupCreditDays: '0' }],
    ['name', { name: 'ab' }],
  ])('rejects a bad %s with a Spanish message', (field, over) => {
    const result = siteFormSchema.safeParse(filled(over as Partial<SiteFormInput>));
    expect(result.success).toBe(false);
    const issue = result.error?.issues.find((i) => i.path[0] === field);
    expect(issue?.message).toMatch(/[a-záéíóú]/i);
    expect(issue?.message).not.toMatch(/^(Invalid|Too|must)/);
  });
});

describe('toSiteUpdatePayload', () => {
  const current = site({ mapsUrl: 'https://www.google.com/maps/@-12.065,-75.2049,17z' });

  it('is empty when nothing changed (the dialog then skips the request)', () => {
    const data = siteFormSchema.parse(siteFormValues(current));
    expect(toSiteUpdatePayload(current, data)).toEqual({});
  });

  it('sends only the changed fields, never the code', () => {
    const data = siteFormSchema.parse({
      ...siteFormValues(current),
      code: 'XXX-99',
      name: 'Nuevo nombre',
      status: 'INACTIVE',
      sendAttendanceEmails: false,
    });
    const patch = toSiteUpdatePayload(current, data);
    expect(patch).toEqual({
      name: 'Nuevo nombre',
      status: 'INACTIVE',
      sendAttendanceEmails: false,
    });
    expect(SiteUpdateSchema.safeParse(patch).success).toBe(true);
  });

  it('sends both coordinates when one changes, and clears both together', () => {
    const moved = toSiteUpdatePayload(
      current,
      siteFormSchema.parse({ ...siteFormValues(current), latitude: '-12.07' }),
    );
    expect(moved).toEqual({ latitude: -12.07, longitude: -75.2049 });
    expect(SiteUpdateSchema.safeParse(moved).success).toBe(true);

    const cleared = toSiteUpdatePayload(
      current,
      siteFormSchema.parse({ ...siteFormValues(current), latitude: '', longitude: '' }),
    );
    expect(cleared).toEqual({ latitude: null, longitude: null });
    expect(SiteUpdateSchema.safeParse(cleared).success).toBe(true);
  });

  it('turns an emptied optional field into null', () => {
    const patch = toSiteUpdatePayload(
      current,
      siteFormSchema.parse({ ...siteFormValues(current), phone: '', mapsUrl: '' }),
    );
    expect(patch).toEqual({ phone: null, mapsUrl: null });
    expect(SiteUpdateSchema.safeParse(patch).success).toBe(true);
  });
});
