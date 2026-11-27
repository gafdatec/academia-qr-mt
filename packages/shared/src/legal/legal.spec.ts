import { describe, expect, it } from 'vitest';
import { legalMarkdownToHtml } from './markdown.js';
import { LEGAL_PARAMS, type LegalParams } from './params.js';
import {
  type LegalProfileData,
  LegalRenderError,
  legalDate,
  legalVariables,
  renderLegal,
} from './render.js';
import { LEGAL_DOCUMENT_IDS } from './types.js';
import { V1_1_EFFECTIVE_FROM } from './v1-1.js';
import {
  currentLegalTemplate,
  LEGAL_TEMPLATES,
  LEGAL_VERSIONS,
  upcomingLegalTemplate,
} from './versions.js';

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

const company: LegalProfileData = {
  customerType: 'COMPANY',
  legalName: 'Academia Ejemplo S.A.C.',
  documentType: 'RUC',
  documentNumber: '20612538086',
  address: 'Av. Ejemplo 123, Lima',
  representativeName: 'Ana Pérez Soto',
  representativeDocumentType: 'DNI',
  representativeDocumentNumber: '12345678',
  email: 'admin@academia.pe',
  phone: '999888777',
};
const person: LegalProfileData = {
  ...company,
  customerType: 'PERSON',
  legalName: 'Luis Ramos Díaz',
  documentType: 'DNI',
  documentNumber: '87654321',
  representativeName: null,
  representativeDocumentType: null,
  representativeDocumentNumber: null,
};

describe('legal templates (decision 37)', () => {
  it('every template renders completely with full data (no variable, bracket or block left)', () => {
    for (const id of LEGAL_DOCUMENT_IDS) {
      for (const profile of [company, person]) {
        const doc = renderLegal(LEGAL_TEMPLATES[id], legalVariables(profile, params, 'Academia'));
        expect(doc.content).not.toMatch(/\{\{|\}\}|\[|\]/);
        expect(doc.content).toContain('Gafda E.I.R.L.');
        expect(doc.content).toContain(`Vigente desde ${legalDate(V1_1_EFFECTIVE_FROM)}`);
        expect(doc.version).toBe('1.1');
      }
    }
  });

  it('party clause changes with the customer type', () => {
    const dpaCompany = renderLegal(
      LEGAL_TEMPLATES.dpa,
      legalVariables(company, params, 'A'),
    ).content;
    expect(dpaCompany).toContain(
      '**Academia Ejemplo S.A.C.**, con RUC N.º 20612538086, representada por Ana Pérez Soto, identificado con DNI N.º 12345678,',
    );
    const dpaPerson = renderLegal(LEGAL_TEMPLATES.dpa, legalVariables(person, params, 'A')).content;
    expect(dpaPerson).toContain(
      '**Luis Ramos Díaz**, persona natural identificada con DNI N.º 87654321,',
    );
    expect(dpaPerson).not.toContain('representada');
  });

  it('fails listing every missing variable (no academy profile yet)', () => {
    try {
      renderLegal(LEGAL_TEMPLATES.privacy, legalVariables(null, params, 'Academia'));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(LegalRenderError);
      expect((error as LegalRenderError).missing).toEqual(
        expect.arrayContaining(['academy.legalName', 'academy.email', 'academy.address']),
      );
    }
    const noAddress = { ...params, provider: { ...params.provider, address: null } };
    expect(() =>
      renderLegal(LEGAL_TEMPLATES.terms, legalVariables(company, noAddress, 'A')),
    ).toThrow(/provider\.address/);
  });

  it('production values of Gafda are complete: the three documents render with a profile', () => {
    const all = [...Object.values(LEGAL_PARAMS.provider), ...Object.values(LEGAL_PARAMS.terms)];
    expect(all.every((v) => typeof v === 'string' && v.trim().length > 0)).toBe(true);
    for (const id of LEGAL_DOCUMENT_IDS) {
      const doc = renderLegal(LEGAL_TEMPLATES[id], legalVariables(company, LEGAL_PARAMS, 'A'));
      expect(doc.content).not.toMatch(/\{\{|\[/);
    }
    const terms = renderLegal(LEGAL_TEMPLATES.terms, legalVariables(null, LEGAL_PARAMS, 'A'));
    expect(terms.content).toContain('Calle Santo Toribio N.º 175, Huancayo, Junín, Perú');
    expect(terms.content).toContain('Los precios no incluyen el IGV (18 %)');
    expect(terms.content).toContain('se someten a los jueces de Huancayo.');
  });

  it('values cannot inject Markdown, placeholders or line breaks', () => {
    const evil = { ...company, legalName: 'X** | [NOMBRE]\n# {{academy.email}}' };
    const doc = renderLegal(LEGAL_TEMPLATES.dpa, legalVariables(evil, params, 'A'));
    expect(doc.content).not.toContain('[NOMBRE]');
    expect(doc.content).toContain('**X NOMBRE academy.email**');
  });

  it('the printable HTML escapes data and keeps tables and lists', () => {
    const html = legalMarkdownToHtml(
      '# T\n\nHola **<b>a</b>**\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n- x\n- y',
    );
    expect(html).toContain('<h1>T</h1>');
    expect(html).toContain('<strong>&lt;b&gt;a&lt;/b&gt;</strong>');
    expect(html).toContain(
      '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
    );
    expect(html).toContain('<ul><li>x</li><li>y</li></ul>');
  });

  it('terms and privacy are public; the DPA carries the owner document', () => {
    expect(LEGAL_TEMPLATES.terms.body).not.toContain('academy.document');
    expect(LEGAL_TEMPLATES.dpa.body).toContain('academy.document');
    expect([LEGAL_TEMPLATES.terms.required, LEGAL_TEMPLATES.dpa.required]).toEqual([true, true]);
    expect(LEGAL_TEMPLATES.privacy.required).toBe(false);
  });
});

/** B25 · version 1.1: free-trial limit (decision 52) and deletion of unpaid trials (decision 53). */
describe('legal version 1.1 (B25)', () => {
  const render = (id: 'terms' | 'dpa' | 'privacy') =>
    renderLegal(LEGAL_TEMPLATES[id], legalVariables(company, LEGAL_PARAMS, 'Academia')).content;

  it('terms: 80 students in the trial, deletion 15 days after the suspension, 9.3 only for paid plans', () => {
    const terms = render('terms');
    expect(terms).toContain('con un máximo de 80 alumnos, que es el límite del plan Básico');
    expect(terms).toContain('4.5. **Prueba no contratada.**');
    expect(terms).toContain('dentro de los **15 días calendario** siguientes a la suspensión');
    // B29 (decision 62): the unpaid trial is powered off on the suspension day.
    expect(terms).toContain(
      'apaga la Plataforma de la Academia, de modo que ni el personal ni las familias pueden ingresar',
    );
    expect(terms).toContain(
      '4.3. Salvo lo dispuesto en la cláusula 4.5, la suspensión no borra datos.',
    );
    expect(terms).toContain('9.3. Al terminar un plan contratado, la Academia tiene **60 días**');
  });

  it('DPA and privacy policy say the 15 days; nothing else of 1.0 is lost', () => {
    expect(render('dpa')).toContain('Gafda elimina los datos **15 días calendario** después');
    expect(render('privacy')).toContain('se eliminan de la plataforma **15 días** después');
    for (const id of LEGAL_DOCUMENT_IDS) {
      const [v10, v11] = LEGAL_VERSIONS[id];
      // every line of 1.0 is still in 1.1, except the ones the amendment replaced
      const kept = (v10?.body ?? '').split('\n').filter((l) => !(v11?.body ?? '').includes(l));
      expect(kept.length, `${id}: ${kept.join(' | ')}`).toBeLessThanOrEqual(6);
      expect(v11?.changes.length).toBeGreaterThan(0);
    }
  });

  it('Acadexy, product of Gafda E.I.R.L., contact on acadexy.app and Resend instead of Mailtrap', () => {
    const terms = render('terms');
    expect(terms).toContain('Estos Términos regulan el uso de **Acadexy**, la plataforma');
    expect(terms).toContain('en un subdominio de acadexy.app o en un dominio propio');
    expect(terms).toContain('7.1. La Plataforma, la marca Acadexy, su código');
    expect(terms).toContain('o por correo a contacto@acadexy.app');
    const dpa = render('dpa');
    expect(dpa).toContain(
      '| Resend (Plus Five Five, Inc.) | Envío de correos transaccionales | Estados Unidos |',
    );
    expect(dpa).not.toMatch(/mailtrap/i);
    expect(dpa).toContain('solo para prestarle la Plataforma **Acadexy**:');
    expect(render('privacy')).toContain('usamos **Acadexy**, la plataforma de **Gafda E.I.R.L.**');
    // 1.0 keeps its frozen wording (Mailtrap) until 1.1 comes into force
    const dpa10 = renderLegal(
      LEGAL_VERSIONS.dpa[0] as never,
      legalVariables(company, LEGAL_PARAMS, 'A'),
    );
    expect(dpa10.content).toContain('| Mailtrap (Railsware) |');
  });

  it('1.1 is published ahead: 1.0 stays in force until its date', () => {
    for (const id of LEGAL_DOCUMENT_IDS) {
      expect(currentLegalTemplate(LEGAL_VERSIONS, id, '2026-12-31').version).toBe('1.0');
      expect(upcomingLegalTemplate(LEGAL_VERSIONS, id, '2026-12-31')?.version).toBe('1.1');
      expect(currentLegalTemplate(LEGAL_VERSIONS, id, V1_1_EFFECTIVE_FROM).version).toBe('1.1');
    }
  });
});
