import { describe, expect, it } from 'vitest';
import { legalMarkdownToHtml } from './markdown.js';
import { LEGAL_PARAMS, type LegalParams } from './params.js';
import { type LegalProfileData, LegalRenderError, legalVariables, renderLegal } from './render.js';
import { LEGAL_DOCUMENT_IDS } from './types.js';
import { LEGAL_TEMPLATES } from './versions.js';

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
        expect(doc.content).toContain('Vigente desde 22/11/2026');
        expect(doc.version).toBe('1.0');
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
