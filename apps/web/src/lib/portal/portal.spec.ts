import 'fake-indexeddb/auto';
import { GuardianSelfUpdateSchema } from '@alq/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { offlineDb, resetOfflineDb } from '@/lib/offline/db';
import {
  FAMILY_OFFLINE_SESSION_MAX_AGE_MS,
  forgetUserData,
  isFamilyOfflineRoute,
  loadOfflineSession,
  OFFLINE_SESSION_MAX_AGE_MS,
  rememberSession,
} from '@/lib/offline/session-cache';
import { fakeApi, json, problem } from '@/test/fake-api';
import { guardian, me, STUDENT_ID } from '@/test/fixtures';
import {
  countStatuses,
  dayStatuses,
  firstCalendarMonth,
  monthGrid,
  monthLabel,
  monthRange,
  shiftMonth,
} from './calendar';
import { listFamilyQrs, loadFamilyQr, pruneFamilyQrs, saveFamilyQr } from './family-qr-store';
import { fetchFamilyQr } from './portal-api';
import { profileFormSchema, profileValues, toProfilePatch } from './profile-form';
import { childHref, childQrHref, readHashId } from './routes';

const PARENT = me({ id: '0190a000-0000-7000-8000-0000000000aa', role: 'GUARDIAN', sites: [] });
const KID = me({ id: '0190a000-0000-7000-8000-0000000000ab', role: 'STUDENT', sites: [] });
const OWNER = { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe' };
const OTHER_ID = '0190a000-0000-7000-8000-0000000000e2';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
const qrDto = (version = 1) => ({
  studentId: STUDENT_ID,
  qrVersion: version,
  rotatedAt: null,
  payload: 'ALQR1.x.1.y',
  svg: SVG,
});

beforeEach(async () => {
  await resetOfflineDb();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await resetOfflineDb();
});

describe('calendar', () => {
  it('moves across years and knows the month ends', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-11', -12)).toBe('2025-11');
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthLabel('2026-11')).toBe('noviembre de 2026');
    expect(() => monthRange('2026-13')).toThrow();
  });

  it('builds Monday-first weeks padded with nulls', () => {
    const grid = monthGrid('2026-11'); // 1 Nov 2026 is a Sunday
    expect(grid[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(grid[1]?.[0]).toBe('2026-11-02');
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(grid.flat().filter(Boolean)).toHaveLength(30);
    expect(grid.at(-1)?.[0]).toBe('2026-11-30');
  });

  it('shows the status a family must notice when a day has two classes', () => {
    const records = [
      { sessionDate: '2026-11-09', status: 'PRESENT' as const },
      { sessionDate: '2026-11-09', status: 'LATE' as const },
      { sessionDate: '2026-11-11', status: 'ABSENT' as const },
    ];
    expect(dayStatuses(records).get('2026-11-09')).toBe('LATE');
    expect(countStatuses(records)).toEqual({ PRESENT: 1, LATE: 1, EXCUSED: 0, ABSENT: 1 });
  });

  it('opens at most a year back and never before the enrollment', () => {
    expect(firstCalendarMonth('2026-11-11', '2026-02-01')).toBe('2026-02');
    expect(firstCalendarMonth('2026-11-11', '2020-02-01')).toBe('2025-11');
  });
});

describe('portal routes', () => {
  it('keeps the QR page free of query strings (precached shell)', () => {
    expect(childQrHref(STUDENT_ID)).toBe(`/portal/qr#${STUDENT_ID}`);
    expect(childHref(STUDENT_ID)).toBe(`/portal/alumno?id=${STUDENT_ID}`);
  });

  it('reads only a UUID from the hash', () => {
    expect(readHashId(`#${STUDENT_ID.toUpperCase()}`)).toBe(STUDENT_ID);
    expect(readHashId('')).toBeNull();
    expect(readHashId('#../../users')).toBeNull();
    expect(readHashId(`#${STUDENT_ID}/qr/rotate`)).toBeNull();
  });
});

describe('profile form', () => {
  const current = guardian({ phone: '964123456', address: null, notifyByEmail: true });

  it('sends only what changed, in the shape the API accepts', () => {
    const data = profileFormSchema.parse({
      phone: '964 111 222',
      address: '  Jr.  Puno 123 ',
      notifyByEmail: true,
    });
    const patch = toProfilePatch(current, data);
    expect(patch).toEqual({ phone: '964111222', address: 'Jr. Puno 123' });
    expect(GuardianSelfUpdateSchema.parse(patch)).toEqual(patch);
  });

  it('has nothing to send when nothing changed and can clear the address', () => {
    expect(toProfilePatch(current, profileFormSchema.parse(profileValues(current)))).toEqual({});
    const withAddress = guardian({ address: 'Jr. Puno 123' });
    const cleared = toProfilePatch(
      withAddress,
      profileFormSchema.parse({ ...profileValues(withAddress), address: ' ' }),
    );
    expect(cleared).toEqual({ address: null });
    expect(GuardianSelfUpdateSchema.parse(cleared)).toEqual(cleared);
  });

  it('rejects what the API would reject', () => {
    const bad = profileFormSchema.safeParse({ phone: 'abc', address: 'x', notifyByEmail: true });
    expect(bad.success).toBe(false);
    // identity and the image consent are not part of this form
    expect(Object.keys(profileFormSchema.shape).sort()).toEqual([
      'address',
      'notifyByEmail',
      'phone',
    ]);
  });
});

describe('family QR copies', () => {
  it('saves what the server returned and replaces it on the next read', async () => {
    const calls = fakeApi(() => json(qrDto(1)));
    const first = await fetchFamilyQr(PARENT.id, OWNER);
    expect(first).toMatchObject({ source: 'server', qrVersion: 1 });
    expect(calls[0]?.path).toBe(`/students/${STUDENT_ID}/qr`);
    expect(calls[0]?.headers['x-site-id']).toBeUndefined();
    fakeApi(() => json(qrDto(2)));
    await fetchFamilyQr(PARENT.id, OWNER);
    expect(await loadFamilyQr(PARENT.id, STUDENT_ID)).toMatchObject({
      qrVersion: 2,
      firstName: 'Mateo',
      svg: SVG,
    });
    // the copy holds the image only: no payload text, no document number
    expect(Object.keys((await loadFamilyQr(PARENT.id, STUDENT_ID)) ?? {}).sort()).toEqual([
      'firstName',
      'key',
      'lastName',
      'qrVersion',
      'savedAt',
      'studentId',
      'svg',
      'userId',
    ]);
  });

  it('shows the copy without a connection, on 5xx and on a rate limit', async () => {
    await saveFamilyQr(PARENT.id, OWNER, { qrVersion: 3, svg: SVG }, 5000);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect(await fetchFamilyQr(PARENT.id, OWNER)).toEqual({
      studentId: STUDENT_ID,
      qrVersion: 3,
      svg: SVG,
      source: 'device',
      savedAt: 5000,
    });
    fakeApi(() => problem(503, 'DATABASE_UNAVAILABLE'));
    expect((await fetchFamilyQr(PARENT.id, OWNER)).source).toBe('device');
    fakeApi(() => problem(429, 'RATE_LIMITED'));
    expect((await fetchFamilyQr(PARENT.id, OWNER)).source).toBe('device');
  });

  it('fails without a copy and never keeps the QR of a student the API refuses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(fetchFamilyQr(PARENT.id, OWNER)).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await saveFamilyQr(PARENT.id, OWNER, { qrVersion: 1, svg: SVG });
    fakeApi(() => problem(404, 'NOT_FOUND'));
    await expect(fetchFamilyQr(PARENT.id, OWNER)).rejects.toMatchObject({ status: 404 });
    expect(await loadFamilyQr(PARENT.id, STUDENT_ID)).toBeNull();
  });

  it('keeps the copy when the session expired (401): the same user signs in again', async () => {
    await saveFamilyQr(PARENT.id, OWNER, { qrVersion: 1, svg: SVG });
    fakeApi(() => problem(401, 'UNAUTHORIZED'));
    await expect(fetchFamilyQr(PARENT.id, OWNER)).rejects.toMatchObject({ status: 401 });
    expect(await loadFamilyQr(PARENT.id, STUDENT_ID)).not.toBeNull();
  });

  it('lists per user and prunes students the server no longer lists', async () => {
    await saveFamilyQr(PARENT.id, OWNER, { qrVersion: 1, svg: SVG });
    await saveFamilyQr(
      PARENT.id,
      { id: OTHER_ID, firstName: 'Ana', lastName: 'Quispe' },
      { qrVersion: 1, svg: SVG },
    );
    await saveFamilyQr(KID.id, OWNER, { qrVersion: 1, svg: SVG });
    expect((await listFamilyQrs(PARENT.id)).map((q) => q.firstName)).toEqual(['Ana', 'Mateo']);
    await pruneFamilyQrs(PARENT.id, [STUDENT_ID]);
    expect((await listFamilyQrs(PARENT.id)).map((q) => q.studentId)).toEqual([STUDENT_ID]);
    expect(await listFamilyQrs(KID.id)).toHaveLength(1);
  });
});

describe('family offline session', () => {
  it('opens for 30 days for guardians and students, only on the QR page', async () => {
    await rememberSession(PARENT, 1000);
    expect(await loadOfflineSession(1000 + FAMILY_OFFLINE_SESSION_MAX_AGE_MS)).toMatchObject({
      id: PARENT.id,
    });
    expect(await loadOfflineSession(1001 + FAMILY_OFFLINE_SESSION_MAX_AGE_MS)).toBeNull();
    await rememberSession(KID, 2000);
    expect(await loadOfflineSession(3000)).toMatchObject({ id: KID.id, role: 'STUDENT' });
    expect(isFamilyOfflineRoute('/portal/qr')).toBe(true);
    expect(isFamilyOfflineRoute('/portal/qr/')).toBe(true);
    expect(isFamilyOfflineRoute('/portal')).toBe(false);
    expect(isFamilyOfflineRoute('/portal/alumno')).toBe(false);
  });

  it('does not stretch the staff window', async () => {
    await rememberSession(me({ role: 'SITE_ADMIN' }), 1000);
    expect(await loadOfflineSession(1001 + OFFLINE_SESSION_MAX_AGE_MS)).toBeNull();
    await rememberSession(me({ role: 'GENERAL_ADMIN' }), 1000);
    expect(await loadOfflineSession(1000)).toBeNull();
  });

  it('logout and another user on the same phone wipe the QR copies', async () => {
    await rememberSession(PARENT, Date.now());
    await saveFamilyQr(PARENT.id, OWNER, { qrVersion: 1, svg: SVG });
    await forgetUserData(PARENT.id);
    expect(await loadOfflineSession()).toBeNull();
    expect(await offlineDb()?.familyQrs.count()).toBe(0);

    await saveFamilyQr(PARENT.id, OWNER, { qrVersion: 1, svg: SVG });
    await rememberSession(KID, Date.now());
    expect(await listFamilyQrs(PARENT.id)).toEqual([]);
  });
});
