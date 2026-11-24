import { describe, expect, it } from 'vitest';
import { LEGAL_PARAMS, type LegalParams } from './legal/params.js';
import { legalVariables, renderLegal } from './legal/render.js';
import { LEGAL_TEMPLATES } from './legal/versions.js';
import { PLAN_CATALOG, planEntry } from './subscription.js';

const params: LegalParams = {
  provider: {
    ...LEGAL_PARAMS.provider,
    address: 'Av. Gafda 100, Lima',
    supportHours: 'de lunes a viernes de 9:00 a 18:00',
    courtCity: 'Lima',
  },
  terms: {
    ...LEGAL_PARAMS.terms,
    pricesIgv: 'incluyen IGV',
    railwayLocation: 'Estados Unidos',
    mailtrapLocation: 'Unión Europea',
    retentionAfterLeaving: '2 años',
  },
};

/** B22 (decision 46): the plan without a limit is called "Ilimitado"; its code stays MULTISITE. */
describe('B22 plan names', () => {
  it('catalog: Básico, Estándar, Ilimitado; codes and limits unchanged', () => {
    expect(PLAN_CATALOG.map((p) => [p.plan, p.name, p.studentLimit])).toEqual([
      ['BASIC', 'Básico', 80],
      ['STANDARD', 'Estándar', 250],
      ['MULTISITE', 'Ilimitado', null],
    ]);
    expect(planEntry('MULTISITE').name).toBe('Ilimitado');
  });

  it('the terms table shows "Ilimitado", never the old name', () => {
    const vars = legalVariables(null, params, 'Academia Demo');
    const terms = renderLegal(LEGAL_TEMPLATES.terms, {
      ...vars,
      values: {
        ...vars.values,
        'academy.legalName': 'x',
        'academy.document': 'x',
        'academy.address': 'x',
        'academy.email': 'x',
        'academy.phone': 'x',
      },
    });
    expect(terms.content).toMatch(/\| Ilimitado \| sin límite \|/);
    expect(terms.content).not.toMatch(/multisede/i);
  });
});
