// B34 · Showcase plan (pure): one more site, seven more groups and ~76 fictitious students
// with a year of history, so every chart of the dashboard has something to show. Everything
// is derived from `today` with a seeded RNG: the same day always gives the same people.
import { addDays, diffDays, type Weekday } from '../dates.js';
import {
  ADULT_NAMES,
  createRng,
  emailSlug,
  FIRST_NAMES_BOYS,
  FIRST_NAMES_GIRLS,
  type Rng,
  SURNAMES,
  seedFromDate,
} from './random.js';

export type SiteCode = 'LIM-01' | 'LIM-02' | 'LIM-03';
export type Payer = 'punctual' | 'early' | 'late' | 'debtor';

export interface ShowcaseGroup {
  site: SiteCode;
  name: string;
  /** Ages (in years, this year) the group is for. */
  ages: [number, number];
  coachName: string;
  capacity: number;
  size: number;
  girlsOnly?: boolean;
  schedules: Array<[Weekday, string, string]>;
}

/** The only new site; LIM-01 and LIM-02 come from the base demo seed. */
export const SHOWCASE_SITE = {
  code: 'LIM-03' as const,
  name: 'Sede Surco',
  address: 'Av. Primavera 2100 (dirección de demostración)',
  district: 'Santiago de Surco',
  latitude: '-12.111200',
  longitude: '-76.985400',
  phone: '+51964000003',
  email: 'surco@example.com',
  admin: { email: 'admin.surco@example.com', firstName: 'Lucía', lastName: 'Campos (demo)' },
  feeCents: 16_000,
};

export const SHOWCASE_GROUPS: ShowcaseGroup[] = [
  {
    site: 'LIM-01',
    name: 'Sub-6 Mini',
    ages: [5, 6],
    coachName: 'Prof. Rocío Salas',
    capacity: 16,
    size: 10,
    schedules: [
      ['TUESDAY', '16:00', '17:00'],
      ['THURSDAY', '16:00', '17:00'],
    ],
  },
  {
    site: 'LIM-01',
    name: 'Sub-15',
    ages: [13, 15],
    coachName: 'Prof. Ricardo Paz',
    capacity: 18,
    size: 12,
    schedules: [
      ['MONDAY', '18:00', '19:30'],
      ['WEDNESDAY', '18:00', '19:30'],
      ['FRIDAY', '18:00', '19:30'],
    ],
  },
  {
    site: 'LIM-02',
    name: 'Sub-7',
    ages: [6, 7],
    coachName: 'Prof. Andrea Ruiz',
    capacity: 16,
    size: 10,
    schedules: [
      ['TUESDAY', '16:00', '17:00'],
      ['THURSDAY', '16:00', '17:00'],
    ],
  },
  {
    site: 'LIM-02',
    name: 'Sub-13',
    ages: [12, 13],
    coachName: 'Prof. Jorge Lazo',
    capacity: 18,
    size: 12,
    schedules: [
      ['TUESDAY', '18:00', '19:30'],
      ['THURSDAY', '18:00', '19:30'],
      ['SATURDAY', '10:00', '11:30'],
    ],
  },
  {
    site: 'LIM-03',
    name: 'Sub-9',
    ages: [8, 9],
    coachName: 'Prof. Diana Mora',
    capacity: 16,
    size: 10,
    schedules: [
      ['MONDAY', '16:30', '18:00'],
      ['WEDNESDAY', '16:30', '18:00'],
    ],
  },
  {
    site: 'LIM-03',
    name: 'Sub-11',
    ages: [10, 11],
    coachName: 'Prof. Hugo Ramos',
    capacity: 18,
    size: 12,
    schedules: [
      ['TUESDAY', '16:30', '18:00'],
      ['THURSDAY', '16:30', '18:00'],
      ['SATURDAY', '11:00', '12:30'],
    ],
  },
  {
    site: 'LIM-03',
    name: 'Femenino Sub-14',
    ages: [12, 14],
    coachName: 'Prof. Paola Quiroz',
    capacity: 16,
    size: 10,
    girlsOnly: true,
    schedules: [
      ['MONDAY', '18:00', '19:30'],
      ['WEDNESDAY', '18:00', '19:30'],
      ['FRIDAY', '18:00', '19:30'],
    ],
  },
];

export interface PlannedGuardian {
  index: number;
  firstName: string;
  lastName: string;
  dni: string;
  phone: string;
  email: string;
  relationship: 'MOTHER' | 'FATHER';
}

export interface PlannedStudent {
  index: number;
  firstName: string;
  lastName: string;
  dni: string;
  birthDate: string;
  site: SiteCode;
  group: string;
  startDate: string;
  /** Withdrawn students: last day of their enrollment. */
  endDate: string | null;
  payer: Payer;
  /** Share of scheduled classes attended (0..1). */
  attendanceRate: number;
  discountCents: number;
  discountReason: string | null;
  uniform: boolean;
  guardian: number;
}

export interface ShowcasePlan {
  students: PlannedStudent[];
  guardians: PlannedGuardian[];
}

/** Students that leave during the year (they free their slot; reports show the churn). */
export const WITHDRAWN_COUNT = 8;
/** History of the showcase (first enrollments ~ one year ago). */
export const HISTORY_DAYS = 350;

function payerFor(rng: Rng): Payer {
  const r = rng.next();
  return r < 0.55 ? 'punctual' : r < 0.63 ? 'early' : r < 0.86 ? 'late' : 'debtor';
}

function birthDateFor(rng: Rng, year: number, ages: [number, number]): string {
  const age = rng.int(ages[0], ages[1]);
  return addDays(`${year - age - 1}-01-01`, rng.int(0, 364));
}

/** Builds the plan. Families: 1 child, or 2 siblings in two groups of the same site. */
export function buildShowcasePlan(today: string): ShowcasePlan {
  const rng = createRng(seedFromDate(today));
  const year = Number(today.slice(0, 4));
  const slots = new Map(SHOWCASE_GROUPS.map((g) => [g.name, g.size]));
  const students: PlannedStudent[] = [];
  const guardians: PlannedGuardian[] = [];

  const addStudent = (
    group: ShowcaseGroup,
    paternal: string,
    maternal: string,
    guardian: number,
  ) => {
    const index = students.length + 1;
    const girl = group.girlsOnly === true || rng.chance(0.25);
    // Recent months get more sign-ups (the academy grows): offset skewed towards today.
    const offset = 3 + Math.floor(HISTORY_DAYS * rng.next() ** 1.7);
    let payer = payerFor(rng);
    if (payer === 'debtor' && offset < 40) payer = 'late';
    const discount = rng.next();
    students.push({
      index,
      firstName: rng.pick(girl ? FIRST_NAMES_GIRLS : FIRST_NAMES_BOYS),
      lastName: `${paternal} ${maternal}`,
      dni: `71${String(index).padStart(6, '0')}`,
      birthDate: birthDateFor(rng, year, group.ages),
      site: group.site,
      group: group.name,
      startDate: addDays(today, -offset),
      endDate: null,
      payer,
      attendanceRate: payer === 'debtor' ? 0.6 + rng.next() * 0.2 : 0.74 + rng.next() * 0.23,
      discountCents: discount < 0.1 ? 2_000 : discount < 0.14 ? 7_500 : 0,
      discountReason:
        discount < 0.1 ? 'Descuento hermanos (demo)' : discount < 0.14 ? 'Media beca (demo)' : null,
      uniform: rng.chance(0.45),
      guardian,
    });
    slots.set(group.name, (slots.get(group.name) ?? 0) - 1);
  };

  for (;;) {
    const open = SHOWCASE_GROUPS.filter((g) => (slots.get(g.name) ?? 0) > 0);
    const first = open.length > 0 ? rng.pick(open) : null;
    if (!first) break;
    const paternal = rng.pick(SURNAMES);
    const maternal = rng.pick(SURNAMES);
    const relationship = rng.chance(0.6) ? 'MOTHER' : 'FATHER';
    const index = guardians.length + 1;
    const adultFirst = rng.pick(ADULT_NAMES[relationship]);
    const adultSurname = relationship === 'MOTHER' ? maternal : paternal;
    guardians.push({
      index,
      firstName: adultFirst,
      lastName: `${adultSurname} ${rng.pick(SURNAMES)}`,
      dni: `42${String(index).padStart(6, '0')}`,
      phone: `+5191${String(index).padStart(7, '0')}`,
      email: `${emailSlug(adultFirst)}.${emailSlug(adultSurname)}${index}@example.com`,
      relationship,
    });
    addStudent(first, paternal, maternal, index);
    const siblingGroups = open.filter(
      (g) =>
        g.site === first.site &&
        g.name !== first.name &&
        !g.girlsOnly &&
        (slots.get(g.name) ?? 0) > 0,
    );
    if (siblingGroups.length > 0 && rng.chance(0.18))
      addStudent(rng.pick(siblingGroups), paternal, maternal, index);
  }

  // Withdrawals: the oldest enrollments of different groups leave on good terms.
  const candidates = students
    .filter((s) => diffDays(today, s.startDate) >= 100)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (const s of candidates.slice(0, WITHDRAWN_COUNT)) {
    const span = diffDays(today, s.startDate);
    s.endDate = addDays(s.startDate, rng.int(60, span - 20));
    s.payer = 'punctual';
  }
  return { students, guardians };
}
