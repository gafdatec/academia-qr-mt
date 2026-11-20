import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { neutralizeFormula, toCsv } from './csv.js';
import { limaDateTime, peruDate, type Sheet } from './table.js';
import { columnName, excelSerial, toXlsx, xmlText } from './xlsx.js';

const sheet: Sheet = {
  name: 'Pagos',
  columns: [
    { header: 'Alumno', type: 'text' },
    { header: 'Fecha', type: 'date' },
    { header: 'Hora', type: 'datetime' },
    { header: 'Cuotas', type: 'int' },
    { header: 'Monto', type: 'money' },
    { header: '%', type: 'percent' },
  ],
  rows: [
    ['=HYPERLINK("http://x","clic")', '2026-11-05', '2026-11-05T16:07', 3, '120.50', 0.857],
    ['Pérez; "Juan" <b>&', '2026-01-31', null, 0, '-5', null],
    ['@SUM(A1)', null, null, null, null, 1],
    ['+51 987', null, null, null, null, null],
  ],
};

describe('CSV export', () => {
  const text = toCsv(sheet).toString('utf8');

  it('UTF-8 BOM, ; separator, CRLF, Peru dates and money with 2 decimals', () => {
    expect(text.startsWith('﻿Alumno;Fecha;Hora;Cuotas;Monto;%\r\n')).toBe(true);
    expect(text.endsWith('\r\n')).toBe(true);
    expect(text).toContain(';05/11/2026;05/11/2026 16:07;3;120.50;85.7%');
    expect(text).toContain(';31/01/2026;;0;-5.00;');
  });

  it('neutralizes formulas in text cells and quotes separators and quotes', () => {
    const lines = text.split('\r\n');
    expect(lines[1]?.startsWith(`"'=HYPERLINK(""http://x"",""clic"")"`)).toBe(true);
    expect(lines[2]?.startsWith('"Pérez; ""Juan"" <b>&"')).toBe(true);
    expect(lines[3]?.startsWith("'@SUM(A1)")).toBe(true);
    expect(lines[4]?.startsWith("'+51 987")).toBe(true);
    for (const p of ['=', '+', '-', '@', '\t', '\r']) {
      expect(neutralizeFormula(`${p}1`)).toBe(`'${p}1`);
    }
    expect(neutralizeFormula('Juan')).toBe('Juan');
    // B12.1 (audit B12-010): leading spaces and full-width signs are neutralized too
    for (const v of [
      ' =1+2',
      '  @SUM(A1)',
      '\u3000-1',
      '\uFF1D1+1',
      '\uFF0B1',
      '\uFF0D1',
      '\uFF20x',
    ]) {
      expect(neutralizeFormula(v)).toBe(`'${v}`);
    }
    expect(neutralizeFormula('Ana = Luis')).toBe('Ana = Luis');
    expect(neutralizeFormula('  Ana')).toBe('  Ana');
  });
});

describe('XLSX export', () => {
  const book = toXlsx({ sheets: [sheet, { ...sheet, name: 'Resumen', rows: [] }] });
  const files = unzipSync(new Uint8Array(book));
  const s1 = strFromU8(files['xl/worksheets/sheet1.xml'] ?? new Uint8Array());

  it('is a zip with the workbook parts and one worksheet per sheet', () => {
    expect(book.subarray(0, 2).toString('latin1')).toBe('PK');
    for (const part of [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]) {
      expect(files[part], part).toBeDefined();
    }
    const wb = strFromU8(files['xl/workbook.xml'] ?? new Uint8Array());
    expect(wb).toContain('<sheet name="Pagos" sheetId="1" r:id="rId1"/>');
    expect(wb).toContain('<sheet name="Resumen" sheetId="2" r:id="rId2"/>');
  });

  it('text is an escaped inline string, never a formula', () => {
    expect(s1).not.toContain('<f>');
    expect(s1).toContain(
      '<c r="A2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://x&quot;,&quot;clic&quot;)</t></is></c>',
    );
    expect(s1).toContain('Pérez; &quot;Juan&quot; &lt;b&gt;&amp;');
    expect(s1).toContain('<c r="A1" t="inlineStr" s="1">');
  });

  it('numbers, money, dates and percents are typed cells', () => {
    expect(s1).toContain('<c r="B2" s="4"><v>46331</v></c>');
    expect(s1).toContain(`<c r="C2" s="5"><v>${46331 + (16 * 60 + 7) / 1440}</v></c>`);
    expect(s1).toContain('<c r="D2" s="2"><v>3</v></c>');
    expect(s1).toContain('<c r="E2" s="3"><v>120.5</v></c>');
    expect(s1).toContain('<c r="F2" s="6"><v>0.857</v></c>');
    expect(s1).toContain('<autoFilter ref="A1:F5"/>');
    expect(s1).toContain('state="frozen"');
  });

  it('helpers: columns, serials, XML text, dates', () => {
    expect([0, 25, 26, 51, 701].map(columnName)).toEqual(['A', 'Z', 'AA', 'AZ', 'ZZ']);
    expect(excelSerial('1900-03-01')).toBe(61);
    expect(xmlText('a\u0001b\u0007<')).toBe('ab&lt;');
    expect(peruDate('2026-11-05')).toBe('05/11/2026');
    expect(limaDateTime(new Date('2026-11-05T02:30:00Z'))).toBe('2026-11-04T21:30');
  });
});
