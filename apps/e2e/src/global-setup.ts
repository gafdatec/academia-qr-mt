import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { request } from '@playwright/test';
import { ApiClient } from './api';
import {
  BASE_URL,
  credentials,
  type E2eFixture,
  FIXTURE_FILE,
  QR_VIDEO,
  STATE_DIR,
  sessionFile,
  type UserKey,
} from './env';
import { limaNow } from './lima';
import { writeQrVideo } from './qr-video';

interface Paged<T> {
  items: T[];
}
interface StudentRow {
  id: string;
  firstName: string;
  lastName: string;
  documentNumber: string;
}
interface Me {
  role: string;
  sites: Array<{ id: string; code: string }>;
}

/** The web and the API answer (the CI job starts them in the background just before). */
async function waitForApp(): Promise<void> {
  const ctx = await request.newContext({ baseURL: BASE_URL });
  const deadline = Date.now() + 90_000;
  try {
    for (;;) {
      const res = await ctx.get('/api/v1/health/ready').catch(() => null);
      if (res?.ok()) return;
      if (Date.now() > deadline) {
        throw new Error(`e2e: ${BASE_URL}/api/v1/health/ready did not answer 200 in 90 s`);
      }
      await new Promise((r) => setTimeout(r, 1_000));
    }
  } finally {
    await ctx.dispose();
  }
}

/**
 * Signs in through the API once per role and keeps the cookies for the browser tests.
 * F25: the guides (welcome, hints) are dismissed for every demo user, so they never cover the
 * screens of the other specs; `onboarding.spec.ts` restarts them for its own user.
 */
async function signIn(user: Exclude<UserKey, 'systemAdmin'>): Promise<ApiClient> {
  const api = await ApiClient.signIn(credentials(user));
  await api.post('/onboarding/dismiss-all', {});
  await api.saveSession(sessionFile(user));
  return api;
}

/** The system admin may still have the seed's temporary password (auth.spec changes it). */
async function dismissSystemAdminGuides(): Promise<void> {
  const { username, password } = credentials('systemAdmin');
  const api =
    (await ApiClient.signIn({ username, password: `${password}-e2e-Nueva` }).catch(() => null)) ??
    (await ApiClient.signIn({ username, password }));
  await api.post('/onboarding/dismiss-all', {});
  await api.dispose();
}

async function findStudent(api: ApiClient, siteId: string, dni: string): Promise<StudentRow> {
  const page = await api.get<Paged<StudentRow>>(`/students?q=${dni}`, siteId);
  const found = page.items.find((s) => s.documentNumber === dni);
  if (!found) throw new Error(`e2e: demo student ${dni} not found (is the demo seed loaded?)`);
  return found;
}

/**
 * A class open right now for the scanned student: a group of the site with a slot on today's
 * weekday (Lima) that contains the current time (6 h at most, inside the day). The demo seed
 * only has afternoon classes, and CI runs at any hour.
 */
async function openClassNow(api: ApiClient, siteId: string, studentId: string): Promise<string> {
  const now = limaNow();
  const start = Math.max(0, now.minutes - 60);
  const end = Math.min(23 * 60 + 59, start + 360);
  const hhmm = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  // Unique per run (group names are unique per site, deleted ones included).
  const name = `E2E ${now.date} ${randomBytes(3).toString('hex')}`;
  const group = await api.post<{ id: string }>(
    '/groups',
    {
      siteId,
      name,
      coachName: 'Prof. Prueba e2e',
      schedules: [{ weekday: now.weekday, startTime: hhmm(start), endTime: hhmm(end) }],
    },
    siteId,
  );
  await api.post(
    '/enrollments',
    { studentId, groupId: group.id, allowOutOfCategory: true },
    siteId,
  );
  return name;
}

export default async function globalSetup(): Promise<void> {
  mkdirSync(STATE_DIR, { recursive: true });
  await waitForApp();

  const site = await signIn('siteAdmin');
  for (const user of ['generalAdmin', 'guardian', 'student'] as const) {
    await (await signIn(user)).dispose();
  }
  await dismissSystemAdminGuides();

  const me = await site.get<Me>('/me');
  const siteId = me.sites[0]?.id;
  if (me.role !== 'SITE_ADMIN' || !siteId) throw new Error('e2e: unexpected demo site admin');

  const diego = await findStudent(site, siteId, '70000003'); // overdue in the demo seed
  const thiago = await findStudent(site, siteId, '70000004'); // partial payment pending
  const scanGroupName = await openClassNow(site, siteId, diego.id);
  const qr = await site.get<{ payload: string }>(`/students/${diego.id}/qr`, siteId);
  writeQrVideo(QR_VIDEO, qr.payload);

  const fixture: E2eFixture = {
    siteId,
    scanStudent: { id: diego.id, fullName: `${diego.firstName} ${diego.lastName}` },
    scanGroupName,
    scanQr: qr.payload,
    payStudent: { id: thiago.id, fullName: `${thiago.firstName} ${thiago.lastName}` },
  };
  writeFileSync(FIXTURE_FILE, JSON.stringify(fixture, null, 2));
  await site.dispose();
}
