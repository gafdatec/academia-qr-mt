import { PLAN_CATALOG, TRIAL_DAYS, TRIAL_STUDENT_LIMIT } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { choosePlanMessage, PRICING, planOptionLabel, SITE_PLANS, soles } from './plans';

describe('site plans', () => {
  it('follow the shared catalog (names, limits, prices)', () => {
    expect(SITE_PLANS.map((p) => p.name)).toEqual(PLAN_CATALOG.map((p) => p.name));
    expect(SITE_PLANS.map((p) => p.students)).toEqual([
      'Hasta 80 alumnos',
      'Hasta 250 alumnos',
      'Alumnos sin límite',
    ]);
    // B36: regular prices WITH IGV (S/ 89 · 149 · 229 al mes); founders come from the catalog offer.
    expect(SITE_PLANS.map((p) => p.monthly)).toEqual(['89', '149', '229']);
    expect(SITE_PLANS.map((p) => p.annual)).toEqual(['890', '1 490', '2 290']);
    expect(SITE_PLANS.filter((p) => p.recommended)).toHaveLength(1);
  });

  it('shows the trial, the annual months and the IGV note from shared', () => {
    expect(PRICING.trialDays).toBe(TRIAL_DAYS);
    expect(PRICING.freeMonths).toBe(2);
    expect(PRICING.taxNote).toBe('IGV incluido');
    expect(PRICING.includesTax).toBe(true);
    // F37: the line under the plans and the plan select of /registro say IGV is included.
    expect(PRICING.taxLead).toMatch(/^Precios finales con IGV incluido/);
    const basic = SITE_PLANS[0];
    expect(basic && planOptionLabel(basic)).toBe(
      'Básico · hasta 80 alumnos · S/ 89 al mes, IGV incluido',
    );
    expect(basic && planOptionLabel(basic, { monthly: '69' })).toBe(
      'Básico · hasta 80 alumnos · S/ 69 al mes, IGV incluido (Fundadoras; regular S/ 89)',
    );
  });

  it('formats soles with a thin group separator and keeps cents', () => {
    expect(soles('2348.20')).toBe('2 348.20');
    expect(soles('79.00')).toBe('79');
  });

  it('F29: the trial says its limit (Básico, 80) and the deletion days', () => {
    expect(PRICING.trialStudents).toBe(TRIAL_STUDENT_LIMIT);
    expect(PRICING.trialText).toBe('7 días gratis con hasta 80 alumnos');
    expect(PRICING.trialDeleteDays).toBe(15);
  });

  it('F29: "Elegir el plan X" asks for that plan and the 80-student trial', () => {
    const standard = SITE_PLANS.find((p) => p.id === 'standard');
    expect(standard && choosePlanMessage(standard)).toBe(
      'Hola, elegí el plan Estándar de Acadexy (hasta 250 alumnos). Quiero empezar con la prueba de 7 días gratis con hasta 80 alumnos.',
    );
  });
});
