import { AcademyContextError, currentAcademyScope } from '@alq/database';
import { academyOrigin } from '@alq/shared';
import type { AppConfig } from '../config/env.schema.js';

type UrlConfig = Pick<AppConfig, 'APP_URL' | 'TENANCY_MODE'>;

/**
 * B40 · address of the current academy for links (emails, legal copies) and the CSRF check:
 * APP_URL in a dedicated installation, https://<slug>.<base> in a pool. Never read APP_URL for a
 * link directly: in a pool it is the sales site, not the academy.
 */
export function academyUrl(config: UrlConfig): string {
  if (config.TENANCY_MODE !== 'pool') return config.APP_URL;
  const slug = currentAcademyScope()?.slug;
  if (!slug) throw new AcademyContextError('no subdomain in this context');
  return academyOrigin(config.APP_URL, slug);
}
