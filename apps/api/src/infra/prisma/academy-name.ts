import { AcademyContextError, currentAcademyScope } from '@alq/database';
import { BRAND } from '@alq/shared';
import type { AppConfig } from '../config/env.schema.js';

/**
 * B41 · commercial name of the current academy for emails, WhatsApp and legal texts: the brand of
 * the build in a dedicated installation, `academies.name` in a pool. Never read BRAND.name for a
 * text of the academy: in a pool it is the product, not the academy.
 */
export function academyName(config: Pick<AppConfig, 'TENANCY_MODE'>): string {
  if (config.TENANCY_MODE !== 'pool') return BRAND.name;
  const name = currentAcademyScope()?.name;
  if (!name) throw new AcademyContextError('no academy name in this context');
  return name;
}
