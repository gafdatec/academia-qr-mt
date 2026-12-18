import type { CustomerType } from '../academy-profile.js';
import { documentLabel } from '../academy-profile.js';
import { EMAIL_MONTHLY_QUOTA } from '../email-quota.js';
import { LICENSE_GRACE_DAYS_DEFAULT } from '../license.js';
import {
  ANNUAL_MONTHS_CHARGED,
  NEAR_LIMIT_PERCENT,
  PLAN_CATALOG,
  TRIAL_DAYS,
  TRIAL_STUDENT_LIMIT,
  UNPAID_TRIAL_DELETE_DAYS,
} from '../subscription.js';
import type { LegalParams } from './params.js';
import type { LegalDocumentId, LegalTemplate, RenderedLegalDocument } from './types.js';

/** Profile data the documents need (the DB row or the API DTO both fit). */
export interface LegalProfileData {
  customerType: CustomerType;
  legalName: string;
  documentType: string;
  documentNumber: string;
  address: string;
  representativeName: string | null;
  representativeDocumentType: string | null;
  representativeDocumentNumber: string | null;
  email: string;
  phone: string;
}

export interface LegalVariables {
  company: boolean;
  values: Readonly<Record<string, string | null>>;
}

/** Thrown when a variable has no value: no "[ ]" or empty gap ever reaches a customer. */
export class LegalRenderError extends Error {
  constructor(
    readonly documentId: LegalDocumentId,
    readonly missing: string[],
  ) {
    super(`Legal document ${documentId} is missing: ${missing.join(', ')}`);
    this.name = 'LegalRenderError';
  }
}

/** dd/mm/yyyy of a YYYY-MM-DD date. */
export function legalDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** 3000 → "3 000" (Peruvian usage), the same in every runtime. */
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');

const planKey = { BASIC: 'basic', STANDARD: 'standard', MULTISITE: 'multisite' } as const;

/** Every variable of the templates: academy profile (null = no profile yet), Gafda, plans. */
export function legalVariables(
  profile: LegalProfileData | null,
  params: LegalParams,
  brandName: string,
): LegalVariables {
  const values: Record<string, string | null> = {
    'academy.brandName': brandName,
    'academy.legalName': profile?.legalName ?? null,
    'academy.documentType': profile?.documentType ?? null,
    'academy.documentNumber': profile?.documentNumber ?? null,
    'academy.document': profile
      ? documentLabel(profile.documentType, profile.documentNumber)
      : null,
    'academy.address': profile?.address ?? null,
    'academy.representativeName': profile?.representativeName ?? null,
    'academy.representativeDocument':
      profile?.representativeDocumentType && profile.representativeDocumentNumber
        ? documentLabel(profile.representativeDocumentType, profile.representativeDocumentNumber)
        : null,
    'academy.email': profile?.email ?? null,
    'academy.phone': profile?.phone ?? null,
    'plan.annualMonths': String(ANNUAL_MONTHS_CHARGED),
    'plan.nearLimitPercent': String(NEAR_LIMIT_PERCENT),
    'plan.trialDays': String(TRIAL_DAYS),
    // B25 (version 1.1): trial limit (B24) and deletion of unpaid trials (F29).
    'plan.trialStudents': String(TRIAL_STUDENT_LIMIT),
    'plan.trialDeleteDays': String(UNPAID_TRIAL_DELETE_DAYS),
    // B42 (version 1.2): emails of a pool academy.
    'plan.trialEmails': thousands(EMAIL_MONTHLY_QUOTA.TRIAL),
    'plan.graceDays': String(LICENSE_GRACE_DAYS_DEFAULT),
  };
  for (const [group, entries] of Object.entries(params) as [string, Record<string, unknown>][]) {
    for (const [key, value] of Object.entries(entries)) {
      values[`${group}.${key}`] = typeof value === 'string' ? value : null;
    }
  }
  for (const p of PLAN_CATALOG) {
    const k = planKey[p.plan];
    values[`plan.${k}.name`] = p.name;
    values[`plan.${k}.students`] =
      p.studentLimit === null ? 'sin límite' : `hasta ${p.studentLimit}`;
    values[`plan.${k}.emails`] = thousands(EMAIL_MONTHLY_QUOTA[p.plan]);
    values[`plan.${k}.price`] = `S/ ${p.monthlyPrice.replace(/\.00$/, '')}`;
  }
  return { company: profile?.customerType === 'COMPANY', values };
}

const IF_BLOCK = /\{\{#if company\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/g;
const VARIABLE = /\{\{\s*([a-zA-Z]+(?:\.[a-zA-Z]+)+)\s*\}\}/g;

/** Values are plain text: no line breaks or Markdown markers that could change the layout. */
function clean(value: string): string {
  return value
    .replaceAll(/[\r\n\t|*#`<>[\]{}]/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/**
 * Fills a template. Throws {@link LegalRenderError} listing every variable without a value,
 * and refuses any text that still looks like a placeholder.
 */
export function renderLegal(template: LegalTemplate, vars: LegalVariables): RenderedLegalDocument {
  const values: Record<string, string | null> = {
    ...vars.values,
    'doc.version': template.version,
    'doc.effectiveFrom': legalDate(template.effectiveFrom),
  };
  const missing = new Set<string>();
  const content = template.body
    .replaceAll(IF_BLOCK, (_m, yes: string, no: string | undefined) =>
      vars.company ? yes : (no ?? ''),
    )
    .replaceAll(VARIABLE, (_m, name: string) => {
      const value = values[name];
      const text = typeof value === 'string' ? clean(value) : '';
      if (!text) missing.add(name);
      return text;
    });
  if (missing.size > 0) throw new LegalRenderError(template.id, [...missing].sort());
  if (/\{\{|\}\}|\[/.test(content)) throw new LegalRenderError(template.id, ['(placeholder)']);
  return {
    documentId: template.id,
    title: template.title,
    version: template.version,
    effectiveFrom: template.effectiveFrom,
    required: template.required,
    changes: template.changes,
    content,
  };
}
