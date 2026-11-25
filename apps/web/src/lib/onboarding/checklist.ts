import type {
  OnboardingChecklistItemDto,
  OnboardingChecklistItemId,
  OnboardingGuideKey,
} from '@alq/shared';

export interface ChecklistEntry {
  title: string;
  /** What to do, one line. */
  hint: string;
  /** Screen that completes the item. */
  href: string;
  /** Guide offered next to the item ("Ver cómo"). */
  guide: OnboardingGuideKey;
}

/**
 * F25 · "Primeros pasos": texts and screens of each item of `@alq/shared`
 * ONBOARDING_CHECKLISTS (the API decides which ones are done).
 */
export const CHECKLIST_ENTRIES: Readonly<Record<OnboardingChecklistItemId, ChecklistEntry>> = {
  overview: {
    title: 'Conoce el panel',
    hint: 'Un recorrido de un minuto por el menú, el selector de local y el resumen del día.',
    href: '/admin',
    guide: 'admin.overview',
  },
  sites: {
    title: 'Registra tus locales',
    hint: 'Cada sede con su dirección y sus reglas de asistencia y pagos.',
    href: '/admin/locales',
    guide: 'admin.sites',
  },
  users: {
    title: 'Crea a los administradores de local',
    hint: 'Las personas que tomarán la asistencia y cobrarán en cada sede.',
    href: '/admin/usuarios',
    guide: 'admin.users',
  },
  'fee-plans': {
    title: 'Define los planes de cuota',
    hint: 'El monto y la forma de cobro mensual de cada tarifa.',
    href: '/admin/planes',
    guide: 'admin.fee-plans',
  },
  groups: {
    title: 'Crea los grupos y horarios',
    hint: 'Las clases con sus días, horas, categoría y profesor.',
    href: '/admin/grupos',
    guide: 'admin.groups',
  },
  students: {
    title: 'Registra a tus alumnos',
    hint: 'Con su apoderado, uno por uno o con la carga masiva. Luego matricúlalos en un grupo.',
    href: '/admin/alumnos',
    guide: 'admin.students',
  },
  attendance: {
    title: 'Toma la primera asistencia',
    hint: 'Abre el escáner en el celular y lee el QR de un alumno.',
    href: '/admin/escaner',
    guide: 'admin.scanner',
  },
  payments: {
    title: 'Registra el primer pago',
    hint: 'Cobra una cuota y entrega el recibo.',
    href: '/admin/pagos',
    guide: 'admin.billing',
  },
  'guide-attendance': {
    title: 'Revisa las asistencias',
    hint: 'Cómo ver quién vino, por día y por clase.',
    href: '/admin/asistencia',
    guide: 'admin.attendance',
  },
  'guide-billing': {
    title: 'Revisa cuotas y pagos',
    hint: 'Deudas, cobros y recibos de todos los locales.',
    href: '/admin/pagos',
    guide: 'admin.billing',
  },
  'guide-reports': {
    title: 'Descarga un reporte',
    hint: 'Padrón, asistencia, pagos y morosidad en Excel.',
    href: '/admin/reportes',
    guide: 'admin.reports',
  },
  'portal-home': {
    title: 'Conoce tu portal',
    hint: 'Dónde ver el horario, las asistencias y los pagos.',
    href: '/portal',
    guide: 'portal.home',
  },
  'portal-qr': {
    title: 'Ten listo el código QR',
    hint: 'Cómo mostrarlo al llegar, también sin Internet.',
    href: '/portal/qr',
    guide: 'portal.qr',
  },
  'portal-profile': {
    title: 'Revisa tu perfil',
    hint: 'Tu celular y correo para recibir los avisos.',
    href: '/portal/perfil',
    guide: 'portal.profile',
  },
};

export function checklistProgress(items: readonly OnboardingChecklistItemDto[]) {
  const done = items.filter((item) => item.done).length;
  const total = items.length;
  return { done, total, ratio: total === 0 ? 1 : done / total, complete: done === total };
}

/** The first item not done (the card highlights it as "Siguiente paso"). */
export function nextItem(
  items: readonly OnboardingChecklistItemDto[],
): OnboardingChecklistItemId | null {
  return items.find((item) => !item.done)?.id ?? null;
}
