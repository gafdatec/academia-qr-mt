// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearStoredSites,
  isSiteFixed,
  readStoredSite,
  resolveSiteSelection,
  siteLabel,
  storeSite,
} from './site-selection';

const A = { id: '0190a000-0000-7000-8000-00000000000a', code: 'LIM-01', name: 'Lima Centro' };
const B = { id: '0190a000-0000-7000-8000-00000000000b', code: 'LIM-02', name: 'San Borja' };

afterEach(() => window.sessionStorage.clear());

describe('resolveSiteSelection', () => {
  it('pins a single-site user to that site, whatever was asked', () => {
    expect(resolveSiteSelection({ sites: [A] }, null)).toBe(A.id);
    expect(resolveSiteSelection({ sites: [A] }, B.id)).toBe(A.id);
    expect(isSiteFixed({ sites: [A] })).toBe(true);
  });

  it('keeps a valid choice and drops unknown or forged ids to "all"', () => {
    expect(resolveSiteSelection({ sites: [A, B] }, B.id)).toBe(B.id);
    expect(resolveSiteSelection({ sites: [A, B] }, 'not-mine')).toBeNull();
    expect(resolveSiteSelection({ sites: [A, B] }, undefined)).toBeNull();
    expect(resolveSiteSelection({ sites: [] }, A.id)).toBeNull();
  });

  it('labels the selection in Spanish', () => {
    expect(siteLabel({ sites: [A, B] }, null)).toBe('Todos los locales');
    expect(siteLabel({ sites: [A, B] }, B.id)).toBe('San Borja');
    expect(siteLabel({ sites: [] }, null)).toBe('Sin locales asignados');
  });
});

describe('site storage', () => {
  it('remembers the choice per user and tab, "all" included', () => {
    expect(readStoredSite('u1')).toBeUndefined();
    storeSite('u1', B.id);
    storeSite('u2', null);
    expect(readStoredSite('u1')).toBe(B.id);
    expect(readStoredSite('u2')).toBeNull();
  });

  it('clears only its own keys on logout', () => {
    storeSite('u1', A.id);
    window.sessionStorage.setItem('other', 'x');
    clearStoredSites();
    expect(readStoredSite('u1')).toBeUndefined();
    expect(window.sessionStorage.getItem('other')).toBe('x');
  });
});
