import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readXlsx, XlsxReadError } from './xlsx-reader.js';
import { parseSharedStrings, parseSheetXml } from './xlsx-xml.js';
import { elements, XmlScanError } from './xml-scan.js';

const key = (s: string) => s.toLowerCase();
const OPTS = { sheets: ['Alumnos'], maxRows: 10, maxColumns: 5, sheetKey: key };
const WB = (sheets: string, rels: string) => ({
  'xl/workbook.xml': strToU8(`<workbook xmlns:r="r"><sheets>${sheets}</sheets></workbook>`),
  'xl/_rels/workbook.xml.rels': strToU8(`<Relationships>${rels}</Relationships>`),
});
const SHEET =
  '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>9</v></c></row></sheetData></worksheet>';
const reason = (files: Record<string, Uint8Array>) => {
  try {
    return readXlsx(zipSync(files), OPTS);
  } catch (e) {
    return e instanceof XlsxReadError ? e.reason : e;
  }
};

describe('B15-B · xlsx reader hardening', () => {
  it('a part whose zip header lies about its size comes out truncated (never inflated past it)', () => {
    const zip = zipSync({ 'xl/worksheets/s.xml': new Uint8Array(5_000_000) }, { level: 9 });
    const view = new DataView(zip.buffer);
    for (let i = 0; i < zip.length - 4; i++) {
      if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 100, true);
      if (view.getUint32(i, true) === 0x04034b50) view.setUint32(i + 22, 100, true);
    }
    // fflate allocates the DECLARED size and stops there: this is what bounds the memory.
    expect(unzipSync(zip)['xl/worksheets/s.xml']?.length).toBe(100);
  });

  it('unclosed or huge tags are refused in linear time (no ReDoS)', () => {
    const big = '<row r="1">'.repeat(500_000);
    const start = Date.now();
    expect(() => parseSheetXml(big, [], 40)).toThrow(XmlScanError);
    expect(() => parseSharedStrings('<si>'.repeat(500_000))).toThrow(XmlScanError);
    expect(() => [...elements(`<c ${'a'.repeat(10_000)}>x</c>`, 'c')]).toThrow(XmlScanError);
    expect(parseSheetXml('<a'.repeat(500_000), [], 40).size).toBe(0);
    const cells = `<row r="1">${'<c r="A1"><v>1</v></c>'.repeat(200_000)}</row>`;
    expect(parseSheetXml(cells, [], 40).get(1)).toEqual([1]);
    expect(Date.now() - start).toBeLessThan(3_000);
  });

  it('relationship targets outside xl/ are ignored; duplicate sheet names are refused', () => {
    const shared = {
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Hola &amp; adiós</t></si></sst>'),
    };
    const ok = reason({
      ...WB(
        '<sheet name="Alumnos" r:id="rId1"/>',
        '<Relationship Id="rId1" Target="worksheets/a.xml"/>',
      ),
      ...shared,
      'xl/worksheets/a.xml': strToU8(SHEET),
    });
    // Shared string out of range → empty cell, never an error or another value.
    expect((ok as { sheets: Map<string, unknown> }).sheets.get('Alumnos')).toEqual(
      new Map([[1, ['Hola & adiós', null]]]),
    );
    const outside = reason({
      ...WB(
        '<sheet name="Alumnos" r:id="rId1"/>',
        '<Relationship Id="rId1" Target="../../etc/passwd"/>',
      ),
      'etc/passwd': strToU8(SHEET),
    });
    expect((outside as { sheets: Map<string, unknown> }).sheets.size).toBe(0);
    const twice = reason({
      ...WB(
        '<sheet name="Alumnos" r:id="rId1"/><sheet name="ALUMNOS" r:id="rId2"/>',
        '<Relationship Id="rId1" Target="worksheets/a.xml"/><Relationship Id="rId2" Target="worksheets/b.xml"/>',
      ),
      'xl/worksheets/a.xml': strToU8(SHEET),
      'xl/worksheets/b.xml': strToU8(SHEET),
    });
    expect(twice).toBe('SHEET_DUPLICATE');
    const broken = reason({
      ...WB(
        '<sheet name="Alumnos" r:id="rId1"/>',
        '<Relationship Id="rId1" Target="worksheets/a.xml"/>',
      ),
      'xl/worksheets/a.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1">'),
    });
    expect(broken).toBe('CORRUPT');
  });
});
