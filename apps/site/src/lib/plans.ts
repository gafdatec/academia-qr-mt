import {
  ANNUAL_MONTHS_CHARGED,
  IGV_PERCENT,
  PLAN_CATALOG,
  PRICES_INCLUDE_IGV,
  TRIAL_DAYS,
} from '@alq/shared';

/**
 * F27 · the plans shown on the site come from the same catalog as "Mi plan" (B17/B22), so a
 * price or name change in `@alq/shared` reaches the site and its JSON-LD on the next build.
 */
export interface SitePlan {
  id: string;
  name: string;
  students: string;
  /** Whole soles for display ("79"); the catalog keeps `numeric(10,2)` strings. */
  monthly: string;
  annual: string;
  /** Catalog string, for JSON-LD. */
  monthlyPrice: string;
  recommended: boolean;
  note: string;
}

const NOTES: Record<string, string> = {
  BASIC: 'Para una academia que empieza o tiene pocos grupos.',
  STANDARD: 'Para academias con varias categorías, horarios o sedes.',
  MULTISITE: 'Para academias grandes, sin tope de alumnos.',
};

export function soles(price: string): string {
  const [whole = '0', cents = '00'] = price.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return cents === '00' ? grouped : `${grouped}.${cents}`;
}

export const SITE_PLANS: readonly SitePlan[] = PLAN_CATALOG.map((p) => ({
  id: p.plan.toLowerCase(),
  name: p.name,
  students: p.studentLimit === null ? 'Alumnos sin límite' : `Hasta ${p.studentLimit} alumnos`,
  monthly: soles(p.monthlyPrice),
  annual: soles(p.annualPrice),
  monthlyPrice: p.monthlyPrice,
  recommended: p.plan === 'STANDARD',
  note: NOTES[p.plan] ?? '',
}));

export const PRICING = {
  trialDays: TRIAL_DAYS,
  annualMonths: ANNUAL_MONTHS_CHARGED,
  freeMonths: 12 - ANNUAL_MONTHS_CHARGED,
  taxNote: PRICES_INCLUDE_IGV ? 'IGV incluido' : `+ IGV (${IGV_PERCENT} %)`,
  includesTax: PRICES_INCLUDE_IGV,
} as const;
