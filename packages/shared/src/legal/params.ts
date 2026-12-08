import { PRODUCT } from '../product.js';

/**
 * Values of the legal templates that are the same for every academy (Gafda's own data and
 * commercial terms), given by Gafda on 22-nov-2026. A `null` would block the document (renderLegal
 * lists the names and "Mi plan" answers 503): never ship one. Changing a value changes the text
 * of the documents, so every academy must accept them again (14 days).
 */
export interface LegalParams {
  provider: {
    /** B25: the product the academies hire (Acadexy), a product of `legalName`. */
    productName: string;
    /** B25: its domain (subdomain of each academy). */
    website: string;
    legalName: string;
    ruc: string;
    /** Domicilio fiscal of Gafda E.I.R.L. */
    address: string | null;
    whatsapp: string;
    email: string;
    /** e.g. "de lunes a viernes de 9:00 a 18:00". */
    supportHours: string | null;
    /** Courts of the contracts, e.g. "Lima". */
    courtCity: string | null;
  };
  terms: {
    /** "incluyen IGV" or "no incluyen IGV". */
    pricesIgv: string | null;
    refundOutageDays: string | null;
    suspensionTerminationDays: string | null;
    /** e.g. "Estados Unidos (región us-east4)". */
    railwayLocation: string | null;
    /** Version 1.0 only (B25 replaced Mailtrap with Resend). */
    mailtrapLocation: string | null;
    /** B25 (version 1.1): where Resend (Plus Five Five, Inc.) processes the emails. */
    resendLocation: string | null;
    /** Privacy policy: how long data are kept after the student leaves, e.g. "2 años". */
    retentionAfterLeaving: string | null;
  };
}

export const LEGAL_PARAMS: LegalParams = {
  // B25 (decision 55): Acadexy is a product of Gafda E.I.R.L. (`PRODUCT`), contact on acadexy.app.
  provider: {
    productName: PRODUCT.name,
    website: PRODUCT.domain,
    legalName: PRODUCT.company.legalName,
    ruc: PRODUCT.company.ruc,
    address: PRODUCT.company.address,
    whatsapp: PRODUCT.whatsappDisplay,
    email: PRODUCT.email,
    supportHours: 'de lunes a sábado de 9:00 a 18:00',
    courtCity: 'Huancayo',
  },
  terms: {
    // B36 (user, 08-dic-2026): the prices include IGV; the receipt shows the value and the IGV.
    pricesIgv: 'incluyen el IGV (18 %), que el comprobante de pago muestra por separado',
    // Proposed in the draft (in brackets, "to confirm"): kept until the lawyer says otherwise.
    refundOutageDays: '7',
    suspensionTerminationDays: '60',
    railwayLocation: 'Estados Unidos (región US East, Virginia)',
    mailtrapLocation: 'Estados Unidos (Railsware Products Studio LLC)',
    resendLocation: 'Estados Unidos',
    // Payment records follow the tax rules (Código Tributario: while the tax may be audited).
    retentionAfterLeaving:
      '2 años (los comprobantes y registros de pagos, durante el plazo que exigen las normas tributarias)',
  },
};
