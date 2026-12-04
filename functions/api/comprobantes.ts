// B33 (decision 67) · Cloudflare Pages Function `POST /api/comprobantes` of the Acadexy site: the
// buyer's web access to Gafda's electronic invoices for one year (sealed by the Panel Acadexy,
// secret RECEIPT_PEPPER, KV RECEIPT_KV, WAF rate limit rule).
export { onRequest } from '../../apps/site/src/server/comprobantes';
