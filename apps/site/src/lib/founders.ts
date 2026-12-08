import type { CatalogOfferDto } from '@alq/shared';
import { type SitePlan, soles } from './plans';

/**
 * F37 · "Academias Fundadoras" on the site. Everything comes from the offer SIGNED by Gafda
 * (`useLiveCatalog().offer`, B36): the counter is the real number of slots the panel counted,
 * never a number written here (Indecopi, DL 1044). Without the offer nothing of this is shown.
 */
export interface FounderPrice {
  /** Whole soles for display ("69"). */
  monthly: string;
  annual: string;
}

/** The founders price of a site plan, or null when the offer does not price it. */
export function founderPriceOf(
  offer: CatalogOfferDto | null,
  plan: Pick<SitePlan, 'id'>,
): FounderPrice | null {
  const p = offer?.prices.find((x) => x.plan === plan.id.toUpperCase());
  if (!p || Number(p.monthlyPrice) <= 0 || Number(p.annualPrice) <= 0) return null;
  return { monthly: soles(p.monthlyPrice), annual: soles(p.annualPrice) };
}

/** "Quedan 7 de 10 cupos" ("Queda 1 de 10 cupos"). */
export function foundersSlotsText(offer: Pick<CatalogOfferDto, 'remaining' | 'slots'>): string {
  const verb = offer.remaining === 1 ? 'Queda' : 'Quedan';
  const noun = offer.slots === 1 ? 'cupo' : 'cupos';
  return `${verb} ${offer.remaining} de ${offer.slots} ${noun}`;
}

/** What the visitor gets, in one line (duration, both periods, then the regular price). */
export function foundersTerms(offer: Pick<CatalogOfferDto, 'slots' | 'months'>): string {
  return `Para las primeras ${offer.slots} academias: este precio por ${offer.months} meses, pagues al mes o al año. Después, el precio regular.`;
}

/** Share of the slots already taken, between 0 and 1 (the bar under the counter). */
export function foundersTakenShare(offer: Pick<CatalogOfferDto, 'taken' | 'slots'>): number {
  if (offer.slots <= 0) return 1;
  return Math.min(1, Math.max(0, offer.taken / offer.slots));
}
