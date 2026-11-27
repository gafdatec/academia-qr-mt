// B29 · pure rules of trial-power.mjs (no I/O): which services are powered off and in which
// order, and the dates of an unpaid trial. Self-contained like check-lib.mjs; the dates must
// match @alq/shared (unpaidTrialPowerOffDate / unpaidTrialDeletionDate, checked by
// apps/api/src/infra/config/install-check.spec.ts).
import { CRON_SERVICES } from './check-lib.mjs';

export const TRIAL_DAYS = 7;
export const UNPAID_TRIAL_DELETE_DAYS = 15;
/** Never touched: the data stays for 15 days in case the academy pays (decision 62). */
export const KEPT_SERVICES = ['Postgres'];
/** OFF order: nothing calls the API once the crons and the web are off; Redis last. */
export const OFF_ORDER = [...CRON_SERVICES, 'web', 'api', 'Redis'];
/** ON order: dependencies first (Redis, then the API that the web and the crons call). */
export const ON_ORDER = ['Redis', 'api', 'web', ...CRON_SERVICES];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Lima business date (UTC-5, no daylight saving). */
export function limaToday(now = new Date()) {
  return new Date(now.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);
}

/** Dates of a trial that started on `trialStart` (Lima), same rules as "Mi plan". */
export function trialTimeline(trialStart) {
  if (!DATE_RE.test(trialStart ?? '') || Number.isNaN(Date.parse(trialStart))) return null;
  const accessUntil = addDays(trialStart, TRIAL_DAYS);
  return {
    accessUntil,
    powerOffOn: addDays(accessUntil, 1),
    deleteOn: addDays(accessUntil, 1 + UNPAID_TRIAL_DELETE_DAYS),
  };
}

/**
 * Can the install be powered off today? Only an unpaid trial on or after its suspension day.
 * Returns null when allowed, otherwise the reason (Spanish, for the operator).
 */
export function refuseOff({ trialStart, today, unpaidConfirmed }) {
  const t = trialTimeline(trialStart);
  if (!t) return 'falta --trial-start AAAA-MM-DD (fecha de inicio de la prueba, la de "Mi plan")';
  if (today < t.powerOffOn) {
    return `la prueba sigue vigente: se puede apagar desde el ${t.powerOffOn}`;
  }
  if (!unpaidConfirmed) {
    return 'confirma con --unpaid que la academia no activó ninguna licencia (un plan pagado nunca se apaga)';
  }
  return null;
}

/** Plan of CLI calls (argument arrays, never a shell string). */
export function plan(command) {
  if (command === 'off') {
    return OFF_ORDER.map((service) => ({ service, args: ['down', '--service', service, '--yes'] }));
  }
  if (command === 'on') {
    return ON_ORDER.map((service) => ({
      service,
      args: ['redeploy', '--service', service, '--yes'],
    }));
  }
  throw new Error(`unknown command ${command}`);
}
