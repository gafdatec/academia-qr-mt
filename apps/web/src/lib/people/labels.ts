import type {
  DocumentTypeName,
  GuardianRelationshipName,
  PersonAccountDto,
  StudentStatusName,
} from '@alq/shared';

/** Spanish (Peru) labels for the B6 enums. */
export const DOCUMENT_TYPE_LABELS: Record<DocumentTypeName, string> = {
  DNI: 'DNI',
  CE: 'Carné de extranjería',
  PASSPORT: 'Pasaporte',
  OTHER: 'Otro documento',
};

/** Short form for lists ("DNI 12345678", "CE 001234567"). */
export const DOCUMENT_TYPE_SHORT: Record<DocumentTypeName, string> = {
  DNI: 'DNI',
  CE: 'CE',
  PASSPORT: 'Pasaporte',
  OTHER: 'Doc.',
};

export const RELATIONSHIP_LABELS: Record<GuardianRelationshipName, string> = {
  FATHER: 'Padre',
  MOTHER: 'Madre',
  LEGAL_GUARDIAN: 'Tutor legal',
  GRANDPARENT: 'Abuelo(a)',
  SIBLING: 'Hermano(a)',
  OTHER: 'Otro familiar',
};

export const STUDENT_STATUS_LABELS: Record<StudentStatusName, string> = {
  ACTIVE: 'Activo',
  SUSPENDED: 'Suspendido',
  WITHDRAWN: 'Retirado',
};

export const STUDENT_STATUS_TONES = {
  ACTIVE: 'success',
  SUSPENDED: 'warning',
  WITHDRAWN: 'muted',
} as const satisfies Record<StudentStatusName, 'success' | 'warning' | 'muted'>;

export const ACCOUNT_STATUS_LABELS: Record<PersonAccountDto['status'], string> = {
  ACTIVE: 'Activa',
  INACTIVE: 'Desactivada',
  LOCKED: 'Bloqueada',
};

export function fullName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`;
}

/** "Rosa Huamán" → "RH" (avatar placeholder when there is no photo). */
export function initials(person: { firstName: string; lastName: string }): string {
  const first = person.firstName.trim().charAt(0);
  const last = person.lastName.trim().charAt(0);
  return `${first}${last}`.toLocaleUpperCase('es-PE');
}

/** Whole years between a birth date and a business date (both YYYY-MM-DD, Lima). */
export function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  const age = ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
  return Math.max(0, age);
}

/** "12 años", "1 año". */
export function formatAge(years: number): string {
  return years === 1 ? '1 año' : `${years} años`;
}

const CALENDAR = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'UTC', // calendar dates: never shift them
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** "2015-03-07" → "07/03/2015". */
export function formatCalendarDate(isoDate: string): string {
  return CALENDAR.format(new Date(`${isoDate}T00:00:00Z`));
}
