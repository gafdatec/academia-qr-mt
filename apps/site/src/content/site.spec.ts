import { describe, expect, it } from 'vitest';
import { FAQS, SITE, SPORTS, WA_TRIAL, waLink } from './site';

describe('site content', () => {
  it('builds WhatsApp links to the sales number with an encoded text', () => {
    const url = new URL(waLink('Hola & ¿plan?'));
    expect(url.origin).toBe('https://wa.me');
    expect(url.pathname).toBe(`/${SITE.whatsapp}`);
    expect(url.searchParams.get('text')).toBe('Hola & ¿plan?');
    expect(WA_TRIAL.startsWith(`https://wa.me/${SITE.whatsapp}?text=`)).toBe(true);
  });

  it('shows several sports, each with a description for screen readers', () => {
    expect(SPORTS.length).toBeGreaterThanOrEqual(5);
    for (const s of SPORTS) expect(s.alt.length).toBeGreaterThan(20);
  });

  it('has unique FAQ questions', () => {
    expect(new Set(FAQS.map((f) => f.q)).size).toBe(FAQS.length);
  });

  it('F29: the FAQ tells the trial limit and when an unpaid trial is deleted', () => {
    const text = FAQS.map((f) => f.a).join(' ');
    expect(text).toContain('Hasta 80 alumnos, el tope del plan Básico');
    expect(text).toContain('se guardan 15 días más');
    // F33 (B29): the unpaid trial is powered off the day after it ends.
    expect(text).toContain('al día siguiente tu personal deja de tener acceso');
    // B42: true for a pool and for a dedicated installation.
    expect(text).not.toMatch(/propia instalación|apagamos/);
    expect(text).not.toContain('el acceso del personal se pausa');
    expect(text).not.toContain('no se borran y puedes activarlo después');
  });

  it('B25: Acadexy is a product of Gafda E.I.R.L., contact on acadexy.app', () => {
    expect([SITE.name, SITE.legalName, SITE.ruc]).toEqual([
      'Acadexy',
      'Gafda E.I.R.L.',
      '20612538086',
    ]);
    expect(SITE.email).toBe('contacto@acadexy.app');
    expect(SITE.company).toBe('Gafda E.I.R.L.');
  });
});
