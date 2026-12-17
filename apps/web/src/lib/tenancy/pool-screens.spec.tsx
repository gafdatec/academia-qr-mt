// @vitest-environment happy-dom
// F40 · what changes on the screens of a pool: brand from the context and plan texts.
import { academyBrandOf, PLAN_CATALOG, type SubscriptionStatusDto } from '@alq/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AcademyNotFound } from '@/components/brand/academy-not-found';
import { Wordmark } from '@/components/brand/wordmark';
import { expiryText, subscriptionNotice, trialTimelineText } from '@/lib/subscription/labels';
import { upgradeMessage } from '@/lib/subscription/upgrade';
import { BrandProvider } from './brand-context';

const brand = academyBrandOf(
  {
    slug: 'andes',
    name: 'Academia Los Andes',
    shortName: 'Los Andes',
    initials: 'LA',
    subtitle: 'Escuela de vóley',
    primaryColor: '#c8102e',
    province: 'Huancayo',
    sport: 'voley',
  },
  'a1b2c3d4',
);
const trial: SubscriptionStatusDto = {
  state: 'TRIAL',
  reason: null,
  plan: null,
  paidUntil: null,
  accessUntil: '2026-12-24',
  daysLeft: 2,
  studentLimit: 80,
  studentsUsed: 1,
  nearLimit: false,
  atLimit: false,
  legalPending: false,
  legalDeadline: null,
};

beforeEach(() => vi.stubEnv('NEXT_PUBLIC_POOL_BASE_HOST', 'acadexy.app'));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('brand of the academy', () => {
  it('logo of the academy, or its name in text', () => {
    render(
      <BrandProvider brand={brand}>
        <Wordmark />
      </BrandProvider>,
    );
    const logo = screen.getByRole('img', { name: 'Academia Los Andes' });
    expect(logo.getAttribute('src')).toBe('/api/v1/academy/logo?v=a1b2c3d4');
    cleanup();
    render(
      <BrandProvider brand={{ ...brand, logo: null }}>
        <Wordmark />
      </BrandProvider>,
    );
    expect(screen.getByText('Los Andes')).toBeTruthy();
    expect(screen.getByText('Escuela de vóley')).toBeTruthy();
  });

  it('a wrong address says what to do', () => {
    render(<AcademyNotFound />);
    expect(screen.getByRole('heading', { name: 'No encontramos esta academia' })).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://acadexy.app');
  });
});

describe('plan texts of a pool', () => {
  it('never ask for a license nor say that the system is powered off', () => {
    const suspended = { ...trial, state: 'SUSPENDED', reason: 'TRIAL_ENDED' } as const;
    const texts = [
      trialTimelineText(trial),
      subscriptionNotice(trial, 'SYSTEM_ADMIN')?.text,
      subscriptionNotice(trial, 'SYSTEM_ADMIN')?.action,
      expiryText(suspended),
    ].join(' ');
    expect(texts).not.toMatch(/licencia|instalación|se apaga|familias/i);
    expect(texts).toContain('Contrata un plan');
    expect(texts).toContain('se borran todos los datos');
  });

  it('the request to hire names the academy and its address', () => {
    const basic = PLAN_CATALOG[0];
    if (!basic) throw new Error('catalog');
    expect(upgradeMessage(basic, null, 'andes', true, brand.name)).toContain(
      'Hola, soy de Academia Los Andes (andes.acadexy.app).',
    );
  });
});
