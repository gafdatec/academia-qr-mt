import {
  base64UrlToBytes,
  RECEIPT_DOCUMENT_RE,
  RECEIPT_SERIES_RE,
  type ReceiptLookup,
  type ReceiptPayload,
} from '@alq/shared';

/**
 * B33 · what the buyer types on /comprobantes, turned into the exact lookup of the contract
 * (acadexy.receipt/1). Forgiving with the format (`b001-00000012`, `S/ 1,234.50`, spaces) but
 * strict with the result: the panel sealed the document with these normalized values.
 */
export interface ReceiptForm {
  fullNumber: string;
  issueDate: string;
  total: string;
  document: string;
}
export type ReceiptFormField = keyof ReceiptForm;
export type ReceiptFormErrors = Partial<Record<ReceiptFormField, string>>;

export const EMPTY_RECEIPT_FORM: ReceiptForm = {
  fullNumber: '',
  issueDate: '',
  total: '',
  document: '',
};

const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** `B001-12`, `b001 - 00000012`, `B001 12` → { series: 'B001', number: 12 }. */
export function parseFullNumber(text: string): { series: string; number: number } | null {
  const m = /^\s*([A-Za-z][A-Za-z0-9]{3})\s*[-–—\s]\s*0*(\d{1,8})\s*$/.exec(text);
  if (!m?.[1] || !m[2]) return null;
  const series = m[1].toUpperCase();
  const number = Number(m[2]);
  return RECEIPT_SERIES_RE.test(series) && number >= 1 ? { series, number } : null;
}

/** `110`, `110.5`, `S/ 1,234.50` → cents (integer arithmetic on the text, never floats). */
export function parseTotalCents(text: string): number | null {
  const clean = text.replace(/^\s*S\/\.?\s*/i, '').replace(/[\s,]/g, '');
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!m?.[1]) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return cents >= 1 && Number.isSafeInteger(cents) ? cents : null;
}

export const normalizeDocument = (text: string) => text.replace(/[\s.-]/g, '').toUpperCase();

export function readReceiptForm(
  form: ReceiptForm,
): { ok: true; lookup: ReceiptLookup } | { ok: false; errors: ReceiptFormErrors } {
  const errors: ReceiptFormErrors = {};
  const num = parseFullNumber(form.fullNumber);
  if (!num)
    errors.fullNumber =
      'Escribe la serie y el número como figura en el comprobante, por ejemplo B001-12.';
  if (!ISO_DATE.test(form.issueDate)) errors.issueDate = 'Elige la fecha de emisión.';
  const totalCents = parseTotalCents(form.total);
  if (totalCents === null) errors.total = 'Escribe el importe total, por ejemplo 110.00.';
  const document = normalizeDocument(form.document);
  if (!RECEIPT_DOCUMENT_RE.test(document))
    errors.document = 'Escribe tu DNI (8 dígitos), RUC (11) o carné de extranjería.';
  if (!num || totalCents === null || Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    lookup: { ...num, issueDate: form.issueDate, totalCents, customerDocument: document },
  };
}

/** The document as the API answers it (without the version and the typed document). */
export type ReceiptView = Omit<ReceiptPayload, 'v' | 'customerDocument'>;

export const RECEIPT_TYPE_NAMES = {
  '01': 'Factura electrónica',
  '03': 'Boleta de venta electrónica',
  '07': 'Nota de crédito electrónica',
} as const;

/** `B001-00000012` (as printed on the PDF). */
export const printedNumber = (series: string, number: number) =>
  `${series}-${String(number).padStart(8, '0')}`;
export const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export function soles(cents: number): string {
  const int = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+$)/g, ',');
  return `S/ ${int}.${String(cents % 100).padStart(2, '0')}`;
}

export type ReceiptFileKind = 'pdf' | 'xml' | 'cdr';

/** `20612538086-03-B001-12.pdf`, the XML and `R-…xml` for SUNAT's answer (same names as SUNAT). */
export function receiptFileName(r: ReceiptView, kind: ReceiptFileKind): string {
  const base = `${r.issuer.ruc}-${r.type}-${r.series}-${r.number}`;
  if (kind === 'pdf') return `${base}.pdf`;
  return kind === 'xml' ? `${base}.xml` : `R-${base}.xml`;
}

/** The bytes of one file of the answer (null when absent or not base64url). */
export function receiptFileBytes(r: ReceiptView, kind: ReceiptFileKind): Uint8Array | null {
  const text = r.files[kind];
  return text ? base64UrlToBytes(text) : null;
}

export const RECEIPT_MIME: Record<ReceiptFileKind, string> = {
  pdf: 'application/pdf',
  xml: 'application/xml',
  cdr: 'application/xml',
};
