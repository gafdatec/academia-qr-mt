import { IMPORT_MAX_BYTES, IMPORT_MAX_ROWS } from '@alq/shared';
import { isApiError } from '@/lib/api/errors';

/** F17 · `/admin/carga-masiva` and the official template (no personal data: one fictitious example row). */
export const IMPORTS_HREF = '/admin/carga-masiva';
export const TEMPLATE_HREF = '/plantillas/Plantilla_carga_alumnos_apoderados.xlsx';

const MAX_NAME = 200;

/**
 * The file name as the API accepts it (`fileName` of B15: no path separators or control
 * characters, at most 200 characters). Only shown in the history.
 */
export function importFileName(file: Pick<File, 'name'>): string {
  const clean = [...file.name]
    .map((c) => (c.charCodeAt(0) < 0x20 || /[\\/:*?"<>|]/.test(c) ? '_' : c))
    .join('')
    .trim();
  if (!clean) return 'carga.xlsx';
  if (clean.length <= MAX_NAME) return clean;
  return `${clean.slice(0, MAX_NAME - 5).trimEnd()}.xlsx`;
}

/** Checks done before sending anything (the API checks the real bytes again). */
export function checkImportFile(file: Pick<File, 'name' | 'size'>): string | null {
  if (!/\.xlsx$/i.test(file.name.trim())) {
    return 'El archivo debe ser un Excel (.xlsx). Si está en .xls o .csv, ábrelo en Excel y usa "Guardar como" → "Libro de Excel".';
  }
  if (file.size === 0) return 'El archivo está vacío.';
  if (file.size > IMPORT_MAX_BYTES) return 'El archivo pesa más de 5 MB.';
  return null;
}

const FILE_PROBLEMS: Record<string, (where: string | null) => string> = {
  NOT_XLSX: () =>
    'El archivo no es un libro de Excel (.xlsx). Ábrelo en Excel y usa "Guardar como" → "Libro de Excel".',
  CORRUPT: () => 'El archivo está dañado o no se pudo leer. Guárdalo de nuevo en Excel.',
  TOO_LARGE: () => 'El libro es demasiado grande. Usa la plantilla sin hojas ni imágenes extra.',
  TOO_MANY_ROWS: (sheet) =>
    `${sheet ? `La hoja "${sheet}"` : 'Una hoja'} tiene más de ${IMPORT_MAX_ROWS} filas.`,
  SHEET_MISSING: (sheet) =>
    `Falta la hoja ${sheet ? `"${sheet}"` : 'Apoderados o Alumnos'}. Usa la plantilla oficial.`,
  SHEET_DUPLICATE: (sheet) =>
    `Hay dos hojas llamadas ${sheet ? `"${sheet}"` : 'igual'} (solo cambian tildes o mayúsculas).`,
  NO_ROWS: () => 'La hoja "Alumnos" no tiene alumnos (la fila 2 de ejemplo no cuenta).',
};

const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

/**
 * Lines that explain a 422 `IMPORT_FILE_INVALID` (B15 `errors[]`: `path` = sheet, `Hoja.Columna`
 * or `file`; `message` = reason code). Empty for any other error.
 */
export function fileProblems(error: unknown): string[] {
  if (!isApiError(error) || error.code !== 'IMPORT_FILE_INVALID') return [];
  const lines = error.fieldErrors.slice(0, 20).map(({ path, message }) => {
    if (message === 'COLUMN_MISSING') {
      const dot = path.indexOf('.');
      const sheet = dot > 0 ? path.slice(0, dot) : path;
      const column = dot > 0 ? path.slice(dot + 1) : '';
      return `Hoja "${clip(sheet)}": falta la columna "${clip(column)}". No cambies los títulos de la fila 1.`;
    }
    const where = path && path !== 'file' ? clip(path) : null;
    return FILE_PROBLEMS[message]?.(where) ?? 'El archivo no sigue la plantilla.';
  });
  return [...new Set(lines)];
}
