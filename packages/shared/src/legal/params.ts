/**
 * Values of the legal templates that are the same for every academy (Gafda's own data and
 * commercial terms), given by Gafda on 22-nov-2026. A `null` would block the document (renderLegal
 * lists the names and "Mi plan" answers 503): never ship one. Changing a value changes the text
 * of the documents, so every academy must accept them again (14 days).
 */
export interface LegalParams {
  provider: {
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
    mailtrapLocation: string | null;
    /** Privacy policy: how long data are kept after the student leaves, e.g. "2 años". */
    retentionAfterLeaving: string | null;
  };
}

export const LEGAL_PARAMS: LegalParams = {
  provider: {
    legalName: 'Gafda E.I.R.L.',
    ruc: '20612538086',
    address: 'Calle Santo Toribio N.º 175, Huancayo, Junín, Perú',
    whatsapp: '+51 916 501 927',
    email: 'gafdatec@gmail.com',
    supportHours: 'de lunes a sábado de 9:00 a 18:00',
    courtCity: 'Huancayo',
  },
  terms: {
    pricesIgv: 'no incluyen el IGV (18 %), que se agrega en el comprobante de pago',
    // Proposed in the draft (in brackets, "to confirm"): kept until the lawyer says otherwise.
    refundOutageDays: '7',
    suspensionTerminationDays: '60',
    railwayLocation: 'Estados Unidos (región US East, Virginia)',
    mailtrapLocation: 'Estados Unidos (Railsware Products Studio LLC)',
    // Payment records follow the tax rules (Código Tributario: while the tax may be audited).
    retentionAfterLeaving:
      '2 años (los comprobantes y registros de pagos, durante el plazo que exigen las normas tributarias)',
  },
};
