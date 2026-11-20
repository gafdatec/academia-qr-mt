import { strToU8, zipSync } from 'fflate';

/**
 * Tiny .xlsx writer for the B15 tests: inline strings and numbers, one part per sheet (enough
 * for the reader; real Excel/LibreOffice files with shared strings are covered by the
 * template fixture in test/fixtures).
 */
export type TestCell = string | number | boolean | null;
export type TestSheets = Record<string, TestCell[][]>;

const esc = (v: string) =>
  v
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

function col(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function sheetXml(rows: TestCell[][]): string {
  const body = rows
    .map((cells, r) => {
      const cs = cells
        .map((v, c) => {
          const ref = `${col(c)}${r + 1}`;
          if (v === null) return '';
          if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
          if (typeof v === 'boolean') return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cs}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

export function buildXlsx(sheets: TestSheets): Buffer {
  const names = Object.keys(sheets);
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
    ),
  };
  names.forEach((n, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sheets[n] ?? []));
  });
  return Buffer.from(zipSync(files));
}

/** Template headers (as in the file sent to the client, with their asterisks). */
export const HEADERS = {
  Locales: ['N°', 'Nombre del local *', 'Dirección *', 'Distrito *'],
  Grupos: [
    'N°',
    'Local *',
    'Nombre del grupo *',
    'Categoría',
    'Año de nacimiento desde',
    'Año de nacimiento hasta',
    'Profesor',
    'Cupo máximo',
    'Día *',
    'Hora inicio *',
    'Hora fin *',
    'Cancha / lugar',
  ],
  Planes: [
    'N°',
    'Local *',
    'Nombre del plan *',
    'Monto S/ *',
    'Forma de cobro *',
    'Día de vencimiento (solo mes calendario)',
    'Descripción',
  ],
  Apoderados: [
    'N°',
    'Tipo de documento *',
    'N° de documento *',
    'Apellidos *',
    'Nombres *',
    'Celular *',
    'Correo electrónico *',
    'Dirección',
    'Recibir comunicados por correo',
    'Autoriza tratamiento de datos (Ley 29733) *',
    'Autoriza uso de imagen del menor',
    'ESTADO (automático)',
  ],
  Alumnos: [
    'N°',
    'Local *',
    'Apellidos *',
    'Nombres *',
    'Tipo de documento *',
    'N° de documento *',
    'Fecha de nacimiento *',
    'Fecha de inscripción *',
    'Grupo *',
    'Plan de cuota',
    'Descuento S/',
    'Motivo del descuento',
    'Fecha del próximo pago',
    'Deuda pendiente hoy S/',
    'Uniforme entregado',
    'DNI apoderado principal *',
    'Parentesco apoderado principal *',
    'DNI segundo apoderado',
    'Parentesco segundo apoderado',
    'Observaciones',
    'ESTADO (automático)',
  ],
} as const;

/** Excel serial of an ISO date (1900 system). */
export function excelDate(iso: string): number {
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000);
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
