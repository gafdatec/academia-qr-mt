// B2 · Demo dataset (fictitious: example.com emails, fake DNIs, +51 900... phones)
import type { Weekday } from './dates.js';

export const DEMO_SITE_CODES = ['LIM-01', 'LIM-02'] as const;
export type Scenario = 'paid' | 'dueSoon' | 'overdue' | 'partial';

export interface DemoGroup {
  name: string;
  minBirthYear: number;
  maxBirthYear: number;
  coachName: string;
  schedules: Array<[Weekday, string, string]>;
}
export interface DemoSite {
  code: (typeof DEMO_SITE_CODES)[number];
  name: string;
  address: string;
  district: string;
  latitude: string;
  longitude: string;
  phone: string;
  email: string;
  admin: { email: string; firstName: string; lastName: string };
  groups: DemoGroup[];
}

export const DEMO_SITES: DemoSite[] = [
  {
    code: 'LIM-01',
    name: 'Sede San Borja',
    address: 'Av. Javier Prado 1500 (dirección de demostración)',
    district: 'San Borja',
    latitude: '-12.100300',
    longitude: '-77.001000',
    phone: '+51964000001',
    email: 'sanborja@example.com',
    admin: { email: 'admin.sanborja@example.com', firstName: 'Ana', lastName: 'Torres (demo)' },
    groups: [
      {
        name: 'Sub-8',
        minBirthYear: 2018,
        maxBirthYear: 2019,
        coachName: 'Prof. Luis Demo',
        schedules: [
          ['MONDAY', '16:00', '17:30'],
          ['WEDNESDAY', '16:00', '17:30'],
          ['FRIDAY', '16:00', '17:30'],
        ],
      },
      {
        name: 'Sub-12',
        minBirthYear: 2014,
        maxBirthYear: 2015,
        coachName: 'Prof. Marco Demo',
        schedules: [
          ['TUESDAY', '17:00', '18:30'],
          ['THURSDAY', '17:00', '18:30'],
          ['SATURDAY', '09:00', '10:30'],
        ],
      },
    ],
  },
  {
    code: 'LIM-02',
    name: 'Sede Miraflores',
    address: 'Av. Larco 800 (dirección de demostración)',
    district: 'Miraflores',
    latitude: '-12.121100',
    longitude: '-77.029700',
    phone: '+51964000002',
    email: 'miraflores@example.com',
    admin: { email: 'admin.miraflores@example.com', firstName: 'Pedro', lastName: 'Rojas (demo)' },
    groups: [
      {
        name: 'Sub-10',
        minBirthYear: 2016,
        maxBirthYear: 2017,
        coachName: 'Prof. Elena Demo',
        schedules: [
          ['MONDAY', '17:00', '18:30'],
          ['WEDNESDAY', '17:00', '18:30'],
          ['FRIDAY', '17:00', '18:30'],
        ],
      },
    ],
  },
];

export const DEMO_GUARDIANS = {
  rosa: {
    firstName: 'Rosa',
    lastName: 'Quispe Huamán',
    dni: '40000001',
    phone: '+51900000001',
    email: 'rosa.quispe@example.com',
  },
  carlos: {
    firstName: 'Carlos',
    lastName: 'Quispe Lozano',
    dni: '40000002',
    phone: '+51900000002',
    email: 'carlos.quispe@example.com',
  },
  lucia: {
    firstName: 'Lucía',
    lastName: 'Ramos Paredes',
    dni: '40000003',
    phone: '+51900000003',
    email: 'lucia.ramos@example.com',
  },
  jorge: {
    firstName: 'Jorge',
    lastName: 'Ñahui Córdova',
    dni: '40000004',
    phone: '+51900000004',
    email: 'jorge.nahui@example.com',
  },
} as const;
export type GuardianKey = keyof typeof DEMO_GUARDIANS;

export interface DemoStudent {
  firstName: string;
  lastName: string;
  dni: string;
  birthDate: string;
  site: DemoSite['code'];
  group: string;
  /** Enrollment date = today + startOffset (chosen so the current cycle lands in `scenario`). */
  startOffset: number;
  scenario: Scenario;
  discountCents: number;
  guardians: Array<{
    key: GuardianKey;
    relationship: 'MOTHER' | 'FATHER' | 'LEGAL_GUARDIAN';
    isPrimary: boolean;
  }>;
}

// Siblings across sites (Mateo/Valentina), siblings in the same site (Diego/Thiago),
// a scholarship with discount (Sofía) and an accented/ñ surname for smart-search tests.
export const DEMO_STUDENTS: DemoStudent[] = [
  {
    firstName: 'Mateo',
    lastName: 'Quispe Huamán',
    dni: '70000001',
    birthDate: '2018-03-14',
    site: 'LIM-01',
    group: 'Sub-8',
    startOffset: -80,
    scenario: 'paid',
    discountCents: 0,
    guardians: [
      { key: 'rosa', relationship: 'MOTHER', isPrimary: true },
      { key: 'carlos', relationship: 'FATHER', isPrimary: false },
    ],
  },
  {
    firstName: 'Valentina',
    lastName: 'Quispe Huamán',
    dni: '70000002',
    birthDate: '2016-07-02',
    site: 'LIM-02',
    group: 'Sub-10',
    startOffset: -58,
    scenario: 'dueSoon',
    discountCents: 0,
    guardians: [
      { key: 'rosa', relationship: 'MOTHER', isPrimary: true },
      { key: 'carlos', relationship: 'FATHER', isPrimary: false },
    ],
  },
  {
    firstName: 'Diego',
    lastName: 'Ramos Paredes',
    dni: '70000003',
    birthDate: '2014-11-20',
    site: 'LIM-01',
    group: 'Sub-12',
    startOffset: -77,
    scenario: 'overdue',
    discountCents: 0,
    guardians: [{ key: 'lucia', relationship: 'MOTHER', isPrimary: true }],
  },
  {
    firstName: 'Thiago',
    lastName: 'Ramos Paredes',
    dni: '70000004',
    birthDate: '2018-09-05',
    site: 'LIM-01',
    group: 'Sub-8',
    startOffset: -70,
    scenario: 'partial',
    discountCents: 0,
    guardians: [{ key: 'lucia', relationship: 'MOTHER', isPrimary: true }],
  },
  {
    firstName: 'Sofía',
    lastName: 'Ñahui Córdova',
    dni: '70000005',
    birthDate: '2016-01-30',
    site: 'LIM-02',
    group: 'Sub-10',
    startOffset: -20,
    scenario: 'paid',
    discountCents: 3_000,
    guardians: [{ key: 'jorge', relationship: 'LEGAL_GUARDIAN', isPrimary: true }],
  },
];

export const MONTHLY_FEE_CENTS = 15_000; // S/ 150.00
export const ENROLLMENT_FEE_CENTS = 5_000; // S/ 50.00
export const PARTIAL_PAYMENT_CENTS = 5_000;
/** Monthly periods are issued this many days before they start (B10 billing cron). */
export const BILLING_HORIZON_DAYS = 7;
export const ATTENDANCE_WINDOW_DAYS = 21;
export const PAYMENT_METHODS = ['CASH', 'YAPE', 'PLIN', 'BANK_TRANSFER'] as const;
