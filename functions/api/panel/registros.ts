// B31 (decision 65) · Cloudflare Pages Function `GET`/`DELETE /api/panel/registros` of the Acadexy
// site: sealed signups for the Panel Acadexy (Bearer pull token, WAF rate limit `registro`).
export { onRequest } from '../../../apps/site/src/server/panel-registros';
