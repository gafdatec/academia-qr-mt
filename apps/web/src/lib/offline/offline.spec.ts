import 'fake-indexeddb/auto';
import { parseQrPayload } from '@alq/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { qrKit } from '@/test/attendance-fixtures';
import { GROUP_ID } from '@/test/catalog-fixtures';
import { me, SITE_A_ID, STUDENT_ID } from '@/test/fixtures';
import { MONDAY_1605, rosterDto, rosterStudent, STUDENT_2_ID } from '@/test/offline-fixtures';
import { captureManualOffline, captureScanOffline } from './capture';
import { offlineDb, resetOfflineDb } from './db';
import { evaluateScan, manualGroupsOf, searchRoster } from './evaluate';
import { countCommands, listCommands } from './queue';
import { loadRoster, mergeRoster } from './roster';
import {
  forgetUserData,
  loadOfflineSession,
  OFFLINE_SESSION_MAX_AGE_MS,
  rememberSession,
} from './session-cache';

const USER = me().id;
const at = (iso: string) => new Date(iso);

beforeEach(async () => {
  await resetOfflineDb();
});
afterEach(async () => {
  await resetOfflineDb();
});

describe('mergeRoster', () => {
  it('replaces on a full answer and applies deltas by studentIds', () => {
    const full = mergeRoster(null, rosterDto(), USER, 1);
    expect(full.students.map((s) => s.id)).toEqual([STUDENT_ID, STUDENT_2_ID]);
    const delta = mergeRoster(
      full,
      rosterDto({
        full: false,
        students: [rosterStudent({ firstName: 'Mateo José' })],
        studentIds: [STUDENT_ID],
      }),
      USER,
      2,
    );
    expect(delta.students).toHaveLength(1);
    expect(delta.students[0]?.firstName).toBe('Mateo José');
    expect(delta.fetchedAt).toBe(2);
    expect(delta.key).toBe(`${USER}|${SITE_A_ID}`);
  });
});

describe('evaluateScan (provisional, from the copy)', () => {
  const roster = mergeRoster(null, rosterDto(), USER, 0);
  const qr = (version = 1, id = STUDENT_ID) => ({
    studentId: id,
    qrVersion: version,
    academyId: null,
    message: '',
    signature: new Uint8Array(64),
  });

  it('queues PRESENT inside the window and LATE after the tolerance', () => {
    const present = evaluateScan(roster, qr(), [], MONDAY_1605);
    expect(present).toMatchObject({ kind: 'queue', status: 'PRESENT', group: { id: GROUP_ID } });
    const late = evaluateScan(roster, qr(), [], at('2026-11-09T21:20:00.000Z'));
    expect(late).toMatchObject({ kind: 'queue', status: 'LATE' });
  });

  it('answers no-class out of the window with today slots', () => {
    const v = evaluateScan(roster, qr(), [], at('2026-11-09T17:00:00.000Z'));
    expect(v).toMatchObject({ kind: 'no-class', todaySlots: [{ startTime: '16:00' }] });
  });

  it('refuses a replaced QR and a student who is not active', () => {
    const rotated = mergeRoster(
      null,
      rosterDto({ students: [rosterStudent({ qrVersion: 2 })] }),
      USER,
      0,
    );
    expect(evaluateScan(rotated, qr(1), [], MONDAY_1605)).toMatchObject({ reason: 'qr-replaced' });
    expect(evaluateScan(rotated, qr(3), [], MONDAY_1605).kind).toBe('queue');
    const suspended = mergeRoster(
      null,
      rosterDto({ students: [rosterStudent({ status: 'SUSPENDED' })] }),
      USER,
      0,
    );
    expect(evaluateScan(suspended, qr(), [], MONDAY_1605)).toMatchObject({ reason: 'not-active' });
  });

  it('B13: refuses a student without an enrollment in force (ended, paused, on leave)', () => {
    const copy = (enrollments: ReturnType<typeof rosterStudent>['enrollments']) =>
      mergeRoster(null, rosterDto({ students: [rosterStudent({ enrollments })] }), USER, 0);
    const base = { groupId: GROUP_ID, startDate: '2026-03-01', leaves: [] };
    // "Finalizar matrícula": the copy no longer lists the enrollment.
    expect(evaluateScan(copy([]), qr(), [], MONDAY_1605)).toMatchObject({
      kind: 'refused',
      reason: 'not-enrolled',
    });
    expect(
      evaluateScan(
        copy([{ ...base, status: 'ACTIVE', startDate: '2026-12-01' }]),
        qr(),
        [],
        MONDAY_1605,
      ),
    ).toMatchObject({ kind: 'refused', reason: 'not-enrolled' });
    expect(
      evaluateScan(copy([{ ...base, status: 'PAUSED' }]), qr(), [], MONDAY_1605),
    ).toMatchObject({ kind: 'refused', reason: 'paused' });
    const resting = copy([
      { ...base, status: 'ACTIVE', leaves: [{ startDate: '2026-11-08', endDate: '2026-11-12' }] },
    ]);
    expect(evaluateScan(resting, qr(), [], MONDAY_1605)).toMatchObject({
      kind: 'refused',
      reason: 'on-leave',
      until: '2026-11-12',
    });
    // The day after the leave the student is queued again.
    expect(evaluateScan(resting, qr(), [], at('2026-11-16T21:05:00.000Z')).kind).toBe('queue');
  });

  it('queues an unknown student without a name and attaches the overdue debt', () => {
    const unknown = evaluateScan(
      roster,
      qr(1, '0190a000-0000-7000-8000-0000000000ff'),
      [],
      MONDAY_1605,
    );
    expect(unknown).toEqual({
      kind: 'queue',
      student: null,
      group: null,
      status: null,
      debt: null,
    });
    expect(evaluateScan(null, qr(), [], MONDAY_1605)).toMatchObject({
      kind: 'queue',
      student: null,
    });
    const debtor = mergeRoster(
      null,
      rosterDto({
        debts: [
          { studentId: STUDENT_ID, overdueCharges: 2, overdueAmount: '340.00', nextDueDate: null },
        ],
      }),
      USER,
      0,
    );
    expect(evaluateScan(debtor, qr(), [], MONDAY_1605)).toMatchObject({
      debt: { overdueAmount: '340.00' },
    });
  });

  it('searches by DNI or name without accents, and lists manual groups', () => {
    expect(searchRoster(roster, '7234').map((s) => s.id)).toEqual([STUDENT_2_ID]);
    expect(searchRoster(roster, 'quispe huaman').map((s) => s.id)).toEqual([STUDENT_ID]);
    expect(searchRoster(roster, '')).toEqual([]);
    const student = roster.students[0];
    if (!student) throw new Error('fixture');
    expect(manualGroupsOf(roster, student, '2026-11-09')).toEqual([
      { id: GROUP_ID, name: 'Sub-12 tarde' },
    ]);
  });
});

describe('offline session', () => {
  it('keeps a staff session for 72 h and wipes other users', async () => {
    await rememberSession(me(), 1000);
    expect(await loadOfflineSession(1000 + OFFLINE_SESSION_MAX_AGE_MS)).toMatchObject({ id: USER });
    expect(await loadOfflineSession(1001 + OFFLINE_SESSION_MAX_AGE_MS)).toBeNull();
    const other = me({ id: '0190a000-0000-7000-8000-000000000002', role: 'SITE_ADMIN' });
    await rememberSession(other, 2000);
    expect((await offlineDb()?.sessions.toArray())?.map((s) => s.userId)).toEqual([other.id]);
  });

  it('never keeps a read-only role', async () => {
    await rememberSession(me({ role: 'GENERAL_ADMIN' }), 1000);
    expect(await loadOfflineSession(1000)).toBeNull();
  });

  it('logout deletes the session and rosters but keeps the queue', async () => {
    await rememberSession(me(), Date.now());
    await offlineDb()?.rosters.put(mergeRoster(null, rosterDto(), USER, 0));
    await captureManualOffline({
      userId: USER,
      siteId: SITE_A_ID,
      student: { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe' },
      group: { id: GROUP_ID, name: 'Sub-12 tarde' },
      status: 'PRESENT',
      notes: 'Olvidó su celular',
    });
    await forgetUserData(USER);
    expect(await loadOfflineSession()).toBeNull();
    expect(await loadRoster(USER, SITE_A_ID)).toBeNull();
    expect((await countCommands(USER)).pending).toBe(1);
  });
});

describe('capture and queue', () => {
  it('stores a reading with the same clientRef and flags a second one', async () => {
    const kit = await qrKit();
    await offlineDb()?.rosters.put(mergeRoster(null, rosterDto(), USER, 0));
    const text = await kit.sign();
    const parsed = parseQrPayload(text);
    if (!parsed) throw new Error('qr');
    const clientRef = uuidv7();
    const first = await captureScanOffline({
      userId: USER,
      siteId: SITE_A_ID,
      qrText: text,
      qr: parsed,
      clientRef,
      capturedAt: MONDAY_1605,
    });
    expect(first).toMatchObject({ kind: 'queue', stored: true, status: 'PRESENT' });
    const second = await captureScanOffline({
      userId: USER,
      siteId: SITE_A_ID,
      qrText: text,
      qr: parsed,
      clientRef: uuidv7(),
      capturedAt: at('2026-11-09T21:07:00.000Z'),
    });
    expect(second).toMatchObject({ kind: 'already', stored: false });
    const rows = await listCommands(USER);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ clientRef, payload: { qr: text }, state: 'pending' });
  });
});
