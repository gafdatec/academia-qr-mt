import {
  BRAND,
  centsToMoney,
  IGV_PERCENT,
  type LicenseHistoryItemDto,
  moneyToCents,
  PLAN_CATALOG,
  type PlanCatalogEntry,
  type SalesContactDto,
  type SubscriptionPlan,
  type SubscriptionStatusDto,
} from '@alq/shared';
import { formatMoney } from '@/lib/format';
import { isPool, poolBaseHost } from '@/lib/tenancy/host';
import { daysText } from './labels';

/**
 * F22 (user review 22-nov-2026): prices are shown with IGV (transparent total) and each plan
 * above the current one has its own upgrade request by WhatsApp and email. Going down is done
 * at renewal (Gafda issues the next license with the smaller plan; no data is deleted).
 */
export interface PlanPrice {
  /** What the academy pays (with IGV), API money string. */
  total: string;
  /** Catalog price before IGV. */
  base: string;
  includesIgv: boolean;
}

/** Integer cents: never float arithmetic on money (AGENTS rule 3). */
export function withIgv(price: string): string {
  return centsToMoney(Math.round((moneyToCents(price) * (100 + IGV_PERCENT)) / 100));
}

export function planPrice(price: string, pricesIncludeIgv: boolean): PlanPrice {
  return pricesIncludeIgv
    ? { total: price, base: price, includesIgv: true }
    : { total: withIgv(price), base: price, includesIgv: false };
}

const RANK: Readonly<Record<SubscriptionPlan, number>> = Object.fromEntries(
  PLAN_CATALOG.map((p, i) => [p.plan, i]),
) as Record<SubscriptionPlan, number>;

export type PlanMove = 'current' | 'upgrade' | 'downgrade' | 'hire';

/** Trial (no plan): every plan can be hired. */
export function planMove(target: SubscriptionPlan, current: SubscriptionPlan | null): PlanMove {
  if (current === null) return 'hire';
  if (target === current) return 'current';
  return RANK[target] > RANK[current] ? 'upgrade' : 'downgrade';
}

export function upgradeMessage(
  entry: PlanCatalogEntry,
  current: SubscriptionPlan | null,
  instanceId: string,
  pricesIncludeIgv: boolean,
  academyName: string = BRAND.name,
): string {
  const price = planPrice(entry.monthlyPrice, pricesIncludeIgv);
  const limit =
    entry.studentLimit === null ? 'alumnos sin límite' : `hasta ${entry.studentLimit} alumnos`;
  const from = current ? PLAN_CATALOG.find((p) => p.plan === current)?.name : null;
  const what = from
    ? `cambiar del plan ${from} al plan ${entry.name}`
    : `contratar el plan ${entry.name}`;
  // F40: in a pool the academy is known by its address, not by an installation code.
  const where = isPool() ? `${instanceId}.${poolBaseHost()}` : `instalación ${instanceId}`;
  return `Hola, soy de ${academyName} (${where}). Quiero ${what} (${limit}, ${formatMoney(price.total)} al mes con IGV).`;
}

export interface UpgradeLinks {
  whatsappUrl: string | null;
  mailtoUrl: string | null;
}

/** WhatsApp and email of Gafda (`salesContact`) with the request for THIS plan prefilled. */
export function upgradeLinks(
  contact: SalesContactDto,
  entry: PlanCatalogEntry,
  current: SubscriptionPlan | null,
  instanceId: string,
  pricesIncludeIgv: boolean,
  academyName?: string,
): UpgradeLinks {
  const text = encodeURIComponent(
    upgradeMessage(entry, current, instanceId, pricesIncludeIgv, academyName),
  );
  const digits = contact.whatsapp?.replaceAll(/\D/g, '') ?? '';
  const subject = encodeURIComponent(
    current ? `Mejorar al plan ${entry.name}` : `Contratar el plan ${entry.name}`,
  );
  return {
    whatsappUrl: digits ? `https://wa.me/${digits}?text=${text}` : null,
    mailtoUrl: contact.email ? `mailto:${contact.email}?subject=${subject}&body=${text}` : null,
  };
}

export type LicenseTone = 'success' | 'warning' | 'danger' | 'muted';

export interface LicenseBadge {
  tone: LicenseTone;
  label: string;
}

/**
 * Marker of each license in the history (user review): green in force, amber about to end
 * (≤ 5 days) or in grace, red expired. Only the newest license is the one in force; an older
 * one that had not ended yet was replaced (upgrade or early renewal).
 */
export function licenseBadge(
  license: LicenseHistoryItemDto,
  inForce: boolean,
  status: SubscriptionStatusDto,
  today: string,
): LicenseBadge {
  if (!inForce) {
    return license.paidUntil < today
      ? { tone: 'danger', label: 'Vencida' }
      : { tone: 'muted', label: 'Reemplazada' };
  }
  if (status.state === 'SUSPENDED') return { tone: 'danger', label: 'Vencida' };
  if (status.state === 'GRACE') return { tone: 'warning', label: 'Vencida · en gracia' };
  if (status.daysLeft <= 5) {
    return {
      tone: 'warning',
      label: status.daysLeft <= 0 ? 'Vence hoy' : `Vence en ${daysText(status.daysLeft)}`,
    };
  }
  return { tone: 'success', label: 'Vigente' };
}
