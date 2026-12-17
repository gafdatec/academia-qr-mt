/**
 * B25 (decision 55) · Acadexy is a product of Gafda E.I.R.L.: the brand the academies see
 * (site, "Mi plan", licenses, support) is Acadexy; the company that signs the contracts and
 * issues the receipts is Gafda E.I.R.L. One place for both, used by the site, the web, the API
 * defaults and the legal documents. Not the academy brand (`brand.ts`).
 */
export const PRODUCT = {
  name: 'Acadexy',
  domain: 'acadexy.app',
  /** Public contact (forwarded to Gafda's inbox). */
  email: 'contacto@acadexy.app',
  /** WhatsApp, country code + digits. */
  whatsapp: '51916501927',
  whatsappDisplay: '+51 916 501 927',
  company: {
    legalName: 'Gafda E.I.R.L.',
    ruc: '20612538086',
    address: 'Calle Santo Toribio N.º 175, Huancayo, Junín, Perú',
  },
} as const;

/**
 * Version of the system that the screens show next to the product credit. The only place to change
 * it: raise it when a release reaches the academies (major.minor.patch).
 */
export const APP_VERSION = '1.0.0';

/** "Acadexy, de Gafda E.I.R.L." */
export const PRODUCT_BYLINE = `${PRODUCT.name}, de ${PRODUCT.company.legalName}`;
