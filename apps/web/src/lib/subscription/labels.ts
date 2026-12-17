import {
  addDaysIso,
  can,
  type LicensePeriod,
  NEAR_LIMIT_PERCENT,
  PLAN_CATALOG,
  type SubscriptionPlan,
  type SubscriptionState,
  type SubscriptionStatusDto,
  type SuspensionReason,
  UNPAID_TRIAL_DELETE_DAYS,
  type UserRole,
  unpaidTrialDeletionDate,
  unpaidTrialPowerOffDate,
} from '@alq/shared';
import { formatDate } from '@/lib/format';
import { isPool } from '@/lib/tenancy/host';

/** F22 · "Mi plan" (B17). Spanish (Peru) texts of the subscription screens, all pure. */
export const MY_PLAN_HREF = '/admin/mi-plan';

export const STATE_LABELS: Readonly<Record<SubscriptionState, string>> = {
  TRIAL: 'En prueba',
  ACTIVE: 'Activa',
  GRACE: 'Vencida (en gracia)',
  SUSPENDED: 'Suspendida',
};

export const STATE_TONES: Readonly<
  Record<SubscriptionState, 'neutral' | 'success' | 'warning' | 'danger'>
> = {
  TRIAL: 'neutral',
  ACTIVE: 'success',
  GRACE: 'warning',
  SUSPENDED: 'danger',
};

export const PERIOD_LABELS: Readonly<Record<LicensePeriod, string>> = {
  MONTHLY: 'Mensual',
  ANNUAL: 'Anual',
};

export const REASON_TEXTS: Readonly<Record<SuspensionReason, string>> = {
  PAYMENT: 'La suscripción venció y terminaron los días de gracia.',
  TRIAL_ENDED: 'Terminó la prueba gratis y todavía no se activó una licencia.',
  LEGAL_ACCEPTANCE: 'Faltan aceptar los documentos legales de la academia.',
};

/** F40: in a pool there is no license to activate: the academy hires a plan. */
export function reasonText(reason: SuspensionReason): string {
  return isPool() && reason === 'TRIAL_ENDED'
    ? 'Terminó la prueba gratis y todavía no se contrató un plan.'
    : REASON_TEXTS[reason];
}

export function planName(plan: SubscriptionPlan | null): string {
  if (plan === null) return 'Prueba gratis';
  return PLAN_CATALOG.find((p) => p.plan === plan)?.name ?? plan;
}

/** "1 día" / "5 días". */
export function daysText(days: number): string {
  const n = Math.abs(days);
  return `${n} ${n === 1 ? 'día' : 'días'}`;
}

/** Day the staff lose access (the day after `accessUntil`). */
export function suspensionDate(status: SubscriptionStatusDto): string {
  return addDaysIso(status.accessUntil, 1);
}

/** Main line under the plan name. */
export function expiryText(status: SubscriptionStatusDto): string {
  switch (status.state) {
    case 'TRIAL':
      return status.daysLeft <= 0
        ? `La prueba termina hoy (${formatDate(status.accessUntil)}).`
        : `La prueba termina el ${formatDate(status.accessUntil)} (quedan ${daysText(status.daysLeft)}).`;
    case 'ACTIVE':
      return `Pagado hasta el ${formatDate(status.paidUntil ?? status.accessUntil)}${
        status.daysLeft <= 5
          ? status.daysLeft <= 0
            ? ' (vence hoy).'
            : ` (vence en ${daysText(status.daysLeft)}).`
          : '.'
      }`;
    case 'GRACE':
      return `Venció el ${formatDate(status.paidUntil ?? status.accessUntil)}. El acceso del personal se suspende el ${formatDate(suspensionDate(status))}.`;
    case 'SUSPENDED': {
      const reason = status.reason ? reasonText(status.reason) : 'El servicio está suspendido.';
      const deletion = trialDeletionText(status);
      return deletion ? `${reason} ${deletion}` : reason;
    }
  }
}

/**
 * B24/F29: without a license (`plan` null) the API reports the trial limit (Básico, 80).
 * Null while there is a plan or when the trial has no limit.
 */
export function trialLimit(status: SubscriptionStatusDto): number | null {
  return status.plan === null ? status.studentLimit : null;
}

/** "Prueba gratis: hasta 80 alumnos" (F29), null outside the trial. */
export function trialLimitText(status: SubscriptionStatusDto): string | null {
  const limit = trialLimit(status);
  return limit === null ? null : `Prueba gratis: hasta ${limit} alumnos`;
}

/**
 * F29 (decision 53): an unpaid trial is deleted 15 days after the suspension. Text for the
 * suspended screen and "Mi plan"; null in any other case (paid plans are never deleted).
 */
export function trialDeletionText(status: SubscriptionStatusDto): string | null {
  if (status.state !== 'SUSPENDED' || status.reason !== 'TRIAL_ENDED') return null;
  if (isPool()) {
    return `Si no se contrata un plan, todos los datos de la academia se borrarán el ${formatDate(unpaidTrialDeletionDate(status.accessUntil))}.`;
  }
  return `Si no se activa una licencia, la instalación y todos sus datos se borrarán el ${formatDate(unpaidTrialDeletionDate(status.accessUntil))}.`;
}

/**
 * While the trial lasts: what happens if it ends without a license. B29/F33 (decision 62): the
 * day after the trial the system is powered off (nobody can sign in, families included).
 */
export const TRIAL_END_TEXT = `Si la prueba termina sin licencia, al día siguiente el sistema se apaga (nadie podrá ingresar, tampoco las familias) y la instalación se borra ${UNPAID_TRIAL_DELETE_DAYS} días después.`;

/** Days before the power-off when the trial notice turns into a warning (F33). */
export const TRIAL_WARNING_DAYS = 3;

/** F33 · the two dates of an unpaid trial, for "Mi plan" while the trial lasts. */
export function trialTimelineText(status: SubscriptionStatusDto): string | null {
  if (status.state !== 'TRIAL' || status.plan !== null) return null;
  const off = formatDate(unpaidTrialPowerOffDate(status.accessUntil));
  const gone = formatDate(unpaidTrialDeletionDate(status.accessUntil));
  if (isPool()) {
    return `Si no contratas un plan: desde el ${off} el personal no podrá ingresar y el ${gone} se borran todos los datos.`;
  }
  return `Si no activas una licencia: el ${off} el sistema se apaga (ni el personal ni las familias podrán ingresar) y el ${gone} se borran todos los datos.`;
}

export interface Usage {
  used: number;
  limit: number | null;
  /** 0–100 (capped) for the bar; null without limit. */
  percent: number | null;
  text: string;
}

export function usage(status: SubscriptionStatusDto): Usage {
  const { studentsUsed: used, studentLimit: limit } = status;
  if (limit === null) {
    return {
      used,
      limit,
      percent: null,
      text: `${used} ${used === 1 ? 'alumno' : 'alumnos'} · sin límite`,
    };
  }
  const percent = Math.min(100, Math.floor((used * 100) / limit));
  return { used, limit, percent, text: `${used} de ${limit} alumnos` };
}

export type NoticeTone = 'info' | 'warning' | 'danger';

export interface SubscriptionNotice {
  tone: NoticeTone;
  text: string;
  /** Link to "Mi plan" (only for the roles that can see it). */
  action: string | null;
}

/**
 * One line on top of every admin screen (highest priority first). Grace and a full plan reach
 * every staff role (they will be blocked too); the trial, the renewal, the legal documents and
 * the 90 % notice only reach the SYSTEM_ADMIN, who can act on them.
 */
export function subscriptionNotice(
  status: SubscriptionStatusDto,
  role: UserRole,
): SubscriptionNotice | null {
  const owner = can(role, 'subscription', 'write');
  const action = owner ? 'Ir a Mi plan' : null;
  if (status.state === 'SUSPENDED') return null; // the whole screen says it
  if (status.state === 'GRACE') {
    return {
      tone: 'danger',
      text: owner
        ? `La suscripción venció. Renuévala antes del ${formatDate(suspensionDate(status))} para que el personal no pierda el acceso.`
        : `La suscripción de la academia venció. Desde el ${formatDate(suspensionDate(status))} el personal no podrá ingresar: avisa al administrador del sistema.`,
      action,
    };
  }
  if (owner && status.legalPending) {
    const until = status.legalDeadline ? ` antes del ${formatDate(status.legalDeadline)}` : '';
    return {
      tone: 'warning',
      text: `Hay documentos legales por aceptar${until}.`,
      action: 'Revisar',
    };
  }
  const inTrial = trialLimit(status) !== null;
  if (status.atLimit && can(role, 'students', 'write')) {
    const of = inTrial ? 'de la prueba gratis' : owner ? 'de tu plan' : 'de su plan';
    return {
      tone: 'warning',
      text: owner
        ? `Llegaste al límite de ${status.studentLimit} alumnos ${of}: no se pueden agregar más.`
        : `La academia llegó al límite de ${status.studentLimit} alumnos ${of}: no se pueden agregar más.`,
      action: owner ? (inTrial ? 'Ver planes' : 'Mejorar plan') : null,
    };
  }
  if (!owner) return null;
  if (status.state === 'TRIAL') {
    // F33: in the last days the notice warns that the whole system is powered off (B29).
    const soon = status.daysLeft <= TRIAL_WARNING_DAYS;
    const pool = isPool();
    const powerOff = pool
      ? ' Desde ese día el personal no podrá ingresar.'
      : ' Ese día el sistema se apaga y nadie podrá ingresar, tampoco las familias.';
    const off = soon ? powerOff : '';
    const act = pool ? 'Contrata un plan' : 'Activa una licencia';
    return {
      tone: soon ? 'warning' : 'info',
      text:
        (status.daysLeft <= 0
          ? `La prueba gratis termina hoy. ${act} antes del ${formatDate(suspensionDate(status))}.${off}`
          : `Prueba gratis: quedan ${daysText(status.daysLeft)}. ${act} antes del ${formatDate(suspensionDate(status))}.${off}`) +
        (status.nearLimit
          ? ` Usas ${status.studentsUsed} de ${status.studentLimit} alumnos de la prueba.`
          : ''),
      action: pool ? 'Ver planes' : 'Activar licencia',
    };
  }
  if (status.state === 'ACTIVE' && status.daysLeft <= 5) {
    return {
      tone: 'warning',
      text:
        status.daysLeft <= 0
          ? 'Tu suscripción vence hoy.'
          : `Tu suscripción vence en ${daysText(status.daysLeft)}.`,
      action,
    };
  }
  if (status.nearLimit) {
    return {
      tone: 'info',
      text: `Usas ${status.studentsUsed} de ${status.studentLimit} alumnos (más del ${NEAR_LIMIT_PERCENT} % de tu plan).`,
      action: 'Mejorar plan',
    };
  }
  return null;
}
