import {
  ANNUAL_MONTHS_CHARGED,
  IGV_PERCENT,
  PLAN_CATALOG,
  type PlanCatalogEntry,
  PRICES_INCLUDE_IGV,
  TRIAL_DAYS,
  TRIAL_STUDENT_LIMIT,
  UNPAID_TRIAL_DELETE_DAYS,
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

/** B30: the same cards from any catalog (built-in at build time, or the published one). */
export function sitePlansOf(entries: readonly PlanCatalogEntry[]): SitePlan[] {
  return entries.map((p) => ({
    id: p.plan.toLowerCase(),
    name: p.name,
    students: p.studentLimit === null ? 'Alumnos sin límite' : `Hasta ${p.studentLimit} alumnos`,
    monthly: soles(p.monthlyPrice),
    annual: soles(p.annualPrice),
    monthlyPrice: p.monthlyPrice,
    recommended: p.plan === 'STANDARD',
    note: NOTES[p.plan] ?? '',
  }));
}

/** Built-in catalog: what the static build renders (and what search engines read). */
export const SITE_PLANS: readonly SitePlan[] = sitePlansOf(PLAN_CATALOG);

/** "7 días gratis con hasta 80 alumnos" for any trial limit (B30: Básico of the catalog). */
export function trialTextOf(trialStudents: number): string {
  return `${TRIAL_DAYS} días gratis con hasta ${trialStudents} alumnos`;
}

export const PRICING = {
  trialDays: TRIAL_DAYS,
  /** F29: the trial always has the Básico limit (B24, decision 52). */
  trialStudents: TRIAL_STUDENT_LIMIT,
  /** "7 días gratis con hasta 80 alumnos". */
  trialText: trialTextOf(TRIAL_STUDENT_LIMIT),
  /** F29: unpaid trials are deleted 15 days after the suspension (decision 53). */
  trialDeleteDays: UNPAID_TRIAL_DELETE_DAYS,
  annualMonths: ANNUAL_MONTHS_CHARGED,
  freeMonths: 12 - ANNUAL_MONTHS_CHARGED,
  taxNote: PRICES_INCLUDE_IGV ? 'IGV incluido' : `+ IGV (${IGV_PERCENT} %)`,
  includesTax: PRICES_INCLUDE_IGV,
  /** F37: one line under the plans (what the price includes and what the receipt shows). */
  taxLead: PRICES_INCLUDE_IGV
    ? 'Precios finales con IGV incluido: lo que ves es lo que pagas. Te emitimos boleta o factura electrónica.'
    : `Precios sin IGV: se suma el ${IGV_PERCENT} % en la boleta o factura electrónica.`,
} as const;

/**
 * F37: option of the plan select in `/registro` ("Básico · hasta 80 alumnos · S/ 89 al mes, IGV
 * incluido"); with the signed founders offer, its price first and the regular one in brackets.
 */
export function planOptionLabel(p: SitePlan, founder?: { monthly: string } | null): string {
  const tax = PRICING.includesTax ? ', IGV incluido' : ' + IGV';
  const price = founder
    ? `S/ ${founder.monthly} al mes${tax} (Fundadoras; regular S/ ${p.monthly})`
    : `S/ ${p.monthly} al mes${tax}`;
  return `${p.name} · ${p.students.toLowerCase()} · ${price}`;
}

/** F29: WhatsApp text of "Elegir el plan X" (the trial comes first, always with 80 students). */
export function choosePlanMessage(plan: SitePlan): string {
  return `Hola, elegí el plan ${plan.name} de Acadexy (${plan.students.toLowerCase()}). Quiero empezar con la prueba de ${PRICING.trialText}.`;
}
