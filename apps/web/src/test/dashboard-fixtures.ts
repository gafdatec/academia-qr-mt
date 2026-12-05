import type { DashboardSummary } from '@alq/shared';

/** F34 · a full `GET /dashboard` answer (B35 contract) and an empty academy's one. */
export const DASHBOARD: DashboardSummary = {
  date: '2026-11-09',
  attendanceToday: { present: 30, late: 6, expected: 40 },
  activeStudents: 52,
  overdue: { students: 4, amount: '480.00' },
  monthIncome: { amount: '3250.50', payments: 21 },
  week: Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-0${i + 3}`, count: i * 3 })),
  overdueTop: [
    {
      studentId: '0190a000-0000-7000-8000-000000000101',
      fullName: 'Mateo Quispe',
      siteName: 'Lima Centro',
      charges: 2,
      amount: '240.00',
    },
  ],
  period: {
    key: '30d',
    from: '2026-10-11',
    to: '2026-11-09',
    previousFrom: '2026-09-11',
    previousTo: '2026-10-10',
  },
  kpis: {
    students: { value: 52, previous: 50 },
    attendanceRate: { value: 90, previous: 88.5 },
    income: { value: '3250.50', previous: '3000.00' },
    newStudents: { value: 3, previous: 5 },
    overdue: { value: '480.00', students: 4, previous: null },
  },
  incomeByMonth: Array.from({ length: 12 }, (_, i) => ({
    month: `${i < 2 ? 2025 : 2026}-${String(((i + 10) % 12) + 1).padStart(2, '0')}`,
    billed: `${3000 + i * 10}.00`,
    collected: `${2800 + i * 10}.50`,
  })),
  paymentStatus: { upToDate: 40, dueSoon: 8, overdue: 4 },
  dueSoon: {
    total: 12,
    items: [
      {
        chargeId: '0190a000-0000-7000-8000-000000000c01',
        studentId: '0190a000-0000-7000-8000-000000000102',
        fullName: 'Lucía Ramos',
        siteName: 'Lima Centro',
        description: 'Mensualidad noviembre',
        dueDate: '2026-11-12',
        balance: '120.00',
      },
    ],
  },
  attendanceDaily: Array.from({ length: 30 }, (_, i) => {
    const day = new Date(Date.UTC(2026, 9, 11 + i)).toISOString().slice(0, 10);
    const expected = i % 7 === 6 ? 0 : 40;
    const attended = expected === 0 ? 0 : 34 + (i % 5);
    return {
      date: day,
      expected,
      attended,
      rate: expected === 0 ? null : Math.round((attended / expected) * 1000) / 10,
    };
  }),
  heatmap: [
    { weekday: 1, hour: 16, count: 12 },
    { weekday: 1, hour: 17, count: 20 },
    { weekday: 3, hour: 18, count: 5 },
  ],
  occupancy: [
    {
      groupId: '0190a000-0000-7000-8000-000000000g01',
      name: 'Sub-11',
      siteName: 'Lima Centro',
      capacity: 20,
      enrolled: 18,
      rate: 90,
    },
    {
      groupId: '0190a000-0000-7000-8000-000000000g02',
      name: 'Sub-13',
      siteName: 'Lima Centro',
      capacity: 15,
      enrolled: 17,
      rate: 113.3,
    },
    {
      groupId: '0190a000-0000-7000-8000-000000000g03',
      name: 'Arqueros',
      siteName: 'Lima Centro',
      capacity: null,
      enrolled: 6,
      rate: null,
    },
  ],
  movements: Array.from({ length: 12 }, (_, i) => ({
    month: `${i < 2 ? 2025 : 2026}-${String(((i + 10) % 12) + 1).padStart(2, '0')}`,
    joined: i % 4,
    left: i % 3 === 0 ? 1 : 0,
  })),
};

/** A brand-new academy: nothing to draw anywhere. */
export const EMPTY_DASHBOARD: DashboardSummary = {
  ...DASHBOARD,
  attendanceToday: { present: 0, late: 0, expected: 0 },
  activeStudents: 0,
  overdue: { students: 0, amount: '0.00' },
  monthIncome: { amount: '0.00', payments: 0 },
  overdueTop: [],
  kpis: {
    students: { value: 0, previous: 0 },
    attendanceRate: { value: null, previous: null },
    income: { value: '0.00', previous: '0.00' },
    newStudents: { value: 0, previous: 0 },
    overdue: { value: '0.00', students: 0, previous: null },
  },
  incomeByMonth: DASHBOARD.incomeByMonth.map((row) => ({
    ...row,
    billed: '0.00',
    collected: '0.00',
  })),
  paymentStatus: { upToDate: 0, dueSoon: 0, overdue: 0 },
  dueSoon: { total: 0, items: [] },
  attendanceDaily: DASHBOARD.attendanceDaily.map((row) => ({
    ...row,
    expected: 0,
    attended: 0,
    rate: null,
  })),
  heatmap: [],
  occupancy: [],
  movements: DASHBOARD.movements.map((row) => ({ ...row, joined: 0, left: 0 })),
};
