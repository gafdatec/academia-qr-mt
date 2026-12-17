import {
  AttendanceCorrectionSchema,
  AttendanceManualSchema,
  ClientRefSchema,
  parseQrPayload,
} from '@alq/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/errors';
import { qrKit, scanResult } from '@/test/attendance-fixtures';
import { attendanceListPath } from './attendance-api';
import {
  correctionFormSchema,
  manualFormSchema,
  toCorrectionPayload,
  toManualPayload,
} from './attendance-form';
import { uuidv7 } from './client-ref';
import { rollCallHref } from './labels';
import { checkQrLocally, resetEd25519Support } from './local-check';
import { qrImageSrc, toPublicKey } from './qr-api';
import { frameSize } from './qr-decoder';
import { readRollCallParams } from './roll-call-params';
import { localRejection, scanFailed, scanSucceeded } from './scan-outcome';

const STUDENT = '0190a000-0000-7000-8000-0000000000e1';
const GROUP = '0190a000-0000-7000-8000-0000000000b1';
const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  new ApiError(status, code as never, {
    problem: { type: 't', title: code, status, code: code as never, requestId: 'r', ...extra },
  });

beforeEach(() => resetEd25519Support());
afterEach(() => resetEd25519Support());

describe('uuidv7', () => {
  it('is a UUID v7 the API accepts, time-ordered, never repeated', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(ClientRefSchema.safeParse(a).success).toBe(true);
    expect(a.slice(0, 13) < b.slice(0, 13)).toBe(true);
    expect(a.startsWith('018bcfe5-6800-7')).toBe(true);
    const many = new Set(Array.from({ length: 500 }, () => uuidv7()));
    expect(many.size).toBe(500);
    for (const id of many) expect(ClientRefSchema.safeParse(id).success).toBe(true);
  });
});

describe('ApiError extensions', () => {
  it('keeps only the non-standard members of the problem', () => {
    const error = problem(409, 'NO_CLASS_NOW', { detail: 'x', student: { id: 1 }, todaySlots: [] });
    expect(Object.keys(error.extensions).sort()).toEqual(['student', 'todaySlots']);
    expect(new ApiError(0, 'NETWORK_ERROR').extensions).toEqual({});
  });
});

describe('scan outcomes', () => {
  it('maps API answers to what the scanner shows', () => {
    expect(scanSucceeded(scanResult()).kind).toBe('recorded');
    expect(scanSucceeded(scanResult({ result: 'ALREADY_RECORDED' })).kind).toBe('already');
    const noClass = scanFailed(
      problem(409, 'NO_CLASS_NOW', {
        student: { id: STUDENT, firstName: 'Mateo', lastName: 'Quispe' },
        todaySlots: [{ groupId: GROUP, groupName: 'Sub-12', startTime: '18:00', endTime: '19:00' }],
        makeupCredits: 2,
      }),
    );
    expect(noClass).toMatchObject({ kind: 'no-class', makeupCredits: 2 });
    // Malformed extensions never break the screen.
    expect(scanFailed(problem(409, 'NO_CLASS_NOW', { student: 'x' })).kind).toBe('rejected');
    expect(
      scanFailed(
        problem(409, 'NO_CLASS_NOW', {
          student: { id: STUDENT, firstName: 'M', lastName: 'Q' },
          todaySlots: 'bad',
          makeupCredits: -1,
        }),
      ),
    ).toMatchObject({ kind: 'no-class', todaySlots: [], makeupCredits: 0 });
    expect(scanFailed(problem(409, 'QR_REVOKED'))).toMatchObject({
      kind: 'rejected',
      title: 'QR reemplazado',
    });
    expect(scanFailed(problem(404, 'NOT_FOUND'))).toMatchObject({
      title: 'No es alumno de este local',
    });
    expect(scanFailed(problem(409, 'STUDENT_NOT_ACTIVE'))).toMatchObject({
      title: 'Alumno no activo',
    });
    // A clientRef conflict is never retried with the same ref.
    expect(scanFailed(problem(409, 'CLIENT_REF_CONFLICT')).kind).toBe('rejected');
    expect(scanFailed(new ApiError(0, 'NETWORK_ERROR')).kind).toBe('retry');
    expect(scanFailed(problem(503, 'SERVICE_UNAVAILABLE')).kind).toBe('retry');
    expect(scanFailed(problem(429, 'RATE_LIMITED')).kind).toBe('retry');
    expect(scanFailed(new Error('boom')).kind).toBe('retry');
    expect(localRejection('format')).toMatchObject({ title: 'No es un QR de la academia' });
  });

  it('B13: no enrollment in force is a red alert, never a manual record', () => {
    const student = { id: STUDENT, firstName: 'Mateo', lastName: 'Quispe' };
    const ended = scanFailed(problem(409, 'STUDENT_NOT_ENROLLED', { student }));
    expect(ended).toMatchObject({ kind: 'rejected', title: 'ALUMNO NO MATRICULADO', student });
    expect(ended.kind === 'rejected' && ended.message).toContain('No se registró asistencia');
    const future = scanFailed(
      problem(409, 'STUDENT_NOT_ENROLLED', { student, startsOn: '2026-12-01' }),
    );
    expect(future.kind === 'rejected' && future.message).toContain('01/12/2026');
    // A date that is not a date is ignored (extensions are untrusted).
    const odd = scanFailed(problem(409, 'STUDENT_NOT_ENROLLED', { startsOn: '<b>x</b>' }));
    expect(odd.kind === 'rejected' && odd.message).not.toContain('<b>');
    expect(scanFailed(problem(409, 'ENROLLMENT_PAUSED', { student }))).toMatchObject({
      kind: 'rejected',
      title: 'Matrícula en pausa',
    });
    const leave = scanFailed(
      problem(409, 'STUDENT_ON_LEAVE', { student, leaveUntil: '2026-11-20' }),
    );
    expect(leave).toMatchObject({ kind: 'rejected', title: 'Alumno en descanso' });
    expect(leave.kind === 'rejected' && leave.message).toContain('20/11/2026');
  });
});

describe('local QR check', () => {
  it('accepts a code signed with the academy key and refuses anything else before the API', async () => {
    const kit = await qrKit();
    const key = toPublicKey(kit.publicKey);
    expect(key).not.toBeNull();
    const good = await kit.sign();
    expect(await checkQrLocally(` ${good}\n`, key)).toMatchObject({
      ok: true,
      verified: true,
      text: good,
    });
    expect(await checkQrLocally('https://example.com', key)).toEqual({
      ok: false,
      reason: 'format',
    });
    const parsed = parseQrPayload(good);
    expect(parsed?.studentId).toBe(STUDENT);
    // Same student, other version: the signature no longer matches.
    const forged = good.replace('.1.', '.2.');
    expect(await checkQrLocally(forged, key)).toEqual({ ok: false, reason: 'signature' });
    const other = await (await qrKit()).sign();
    expect(await checkQrLocally(other, key)).toEqual({ ok: false, reason: 'signature' });
    // Without the key the API decides alone.
    expect(await checkQrLocally(other, null)).toMatchObject({ ok: true, verified: false });
  });

  it('F40: in a pool, codes of the academy, of another one and of its former installation', async () => {
    const ACADEMY = '0190f3a2-7c41-7d2e-9a0b-aaaaaaaaaaaa';
    const OTHER = '0190f3a2-7c41-7d2e-9a0b-bbbbbbbbbbbb';
    const kit = await qrKit();
    const former = await qrKit();
    const dto = { ...kit.publicKey, academyId: ACADEMY };
    const key = toPublicKey(dto);
    const check = async (code: string, k = key) => {
      const result = await checkQrLocally(code, k);
      return result.ok ? 'ok' : result.reason;
    };
    expect(await check(await kit.sign(STUDENT, 1, ACADEMY))).toBe('ok');
    // signed with our key but naming another academy, and the other way round
    expect(await check(await kit.sign(STUDENT, 1, OTHER))).toBe('other-academy');
    expect(await check(await former.sign(STUDENT, 1, ACADEMY))).toBe('signature');
    // ALQR1: only with the key the academy brought from its installation
    const old = await former.sign(STUDENT, 1);
    expect(await check(old)).toBe('signature');
    const moved = toPublicKey({ ...dto, legacyPublicKey: former.publicKey.publicKey });
    expect(await check(old, moved)).toBe('ok');
    expect(await check(await kit.sign(STUDENT, 1), moved)).toBe('signature');
    // a dedicated installation does not take the codes of a pool
    expect(await check(await kit.sign(STUDENT, 1, ACADEMY), toPublicKey(kit.publicKey))).toBe(
      'other-academy',
    );
    expect(localRejection('other-academy')).toMatchObject({ title: 'Es el QR de otra academia' });
  });

  it('F40: without Ed25519 support a code of another academy is still refused', async () => {
    const kit = await qrKit();
    const mine = '0190f3a2-7c41-7d2e-9a0b-aaaaaaaaaaaa';
    const codes = [await kit.sign(STUDENT, 1, mine), await kit.sign(STUDENT, 1, STUDENT)];
    const key = toPublicKey({ ...kit.publicKey, academyId: mine });
    resetEd25519Support();
    const spy = vi.spyOn(crypto.subtle, 'importKey').mockRejectedValue(new Error('old phone'));
    const results = await Promise.all(codes.map((code) => checkQrLocally(code, key)));
    spy.mockRestore();
    resetEd25519Support();
    expect(results[0]).toMatchObject({ ok: true, verified: false });
    expect(results[1]).toEqual({ ok: false, reason: 'other-academy' });
  });

  it('only trusts a raw 32-byte Ed25519 key', () => {
    expect(toPublicKey(undefined)).toBeNull();
    expect(toPublicKey({ algorithm: 'Ed25519', publicKey: 'abc', keyId: 'k' })).toBeNull();
    expect(
      toPublicKey({ algorithm: 'RSA' as never, publicKey: 'A'.repeat(43), keyId: 'k' }),
    ).toBeNull();
  });
});

describe('forms mirror the API', () => {
  const today = '2026-11-09';
  const base = {
    groupId: GROUP,
    sessionDate: today,
    status: 'PRESENT' as const,
    notes: '  olvidó   su celular ',
    makeup: false,
    makeupCreditId: '',
  };

  it('manual record: accepted form ⇒ accepted payload; limits like the API', () => {
    const data = manualFormSchema(today).parse(base);
    const payload = toManualPayload(STUDENT, data, uuidv7());
    expect(AttendanceManualSchema.safeParse(payload).success).toBe(true);
    expect(payload.notes).toBe('olvidó su celular');
    expect(payload).not.toHaveProperty('makeupCreditId');
    const ok = (over: object) => manualFormSchema(today).safeParse({ ...base, ...over }).success;
    expect(ok({ sessionDate: '2026-11-10' })).toBe(false);
    expect(ok({ sessionDate: '2026-09-09' })).toBe(false);
    expect(ok({ sessionDate: '2026-09-10' })).toBe(true);
    expect(ok({ notes: 'ok' })).toBe(false);
    expect(ok({ notes: 'x'.repeat(501) })).toBe(false);
    expect(ok({ groupId: '' })).toBe(false);
    // Makeup class: a credit is mandatory and the status must be PRESENT or LATE.
    expect(ok({ makeup: true })).toBe(false);
    expect(ok({ makeup: true, makeupCreditId: GROUP, status: 'ABSENT' })).toBe(false);
    const makeup = manualFormSchema(today).parse({
      ...base,
      makeup: true,
      makeupCreditId: GROUP,
      status: 'LATE',
    });
    const withCredit = toManualPayload(STUDENT, makeup, uuidv7());
    expect(withCredit.makeupCreditId).toBe(GROUP);
    expect(AttendanceManualSchema.safeParse(withCredit).success).toBe(true);
  });

  it('correction: status only when changed; the reason always', () => {
    const data = correctionFormSchema.parse({ status: 'PRESENT', notes: 'llegó con su papá' });
    expect(toCorrectionPayload('PRESENT', data)).toEqual({ notes: 'llegó con su papá' });
    const changed = toCorrectionPayload('LATE', data);
    expect(changed).toEqual({ status: 'PRESENT', notes: 'llegó con su papá' });
    expect(AttendanceCorrectionSchema.safeParse(changed).success).toBe(true);
    expect(correctionFormSchema.safeParse({ status: 'PRESENT', notes: '' }).success).toBe(false);
  });
});

describe('paths and params', () => {
  it('builds the list query', () => {
    expect(
      attendanceListPath({
        date: '2026-11-09',
        groupId: 'ALL',
        status: 'ALL',
        method: 'ALL',
        page: 2,
      }),
    ).toBe('/attendance?page=2&pageSize=25&date=2026-11-09');
    expect(
      attendanceListPath({
        date: '2026-11-09',
        groupId: GROUP,
        status: 'LATE',
        method: 'QR',
        page: 1,
      }),
    ).toBe(`/attendance?page=1&pageSize=25&date=2026-11-09&groupId=${GROUP}&status=LATE&method=QR`);
  });

  it('reads the roll-call params strictly', () => {
    const read = (q: string) => readRollCallParams(new URLSearchParams(q), '2026-11-09');
    expect(read(`grupo=${GROUP.toUpperCase()}&fecha=2026-11-02`)).toEqual({
      groupId: GROUP,
      date: '2026-11-02',
    });
    expect(read('grupo=../../users')).toEqual({ groupId: null, date: '2026-11-09' });
    expect(read(`grupo=${GROUP}&grupo=${GROUP}`).groupId).toBeNull();
    expect(read(`grupo=${GROUP}&fecha=2026-13-40`).date).toBe('2026-11-09');
    expect(rollCallHref(GROUP, '2026-11-02')).toBe(
      `/admin/asistencia/clase?grupo=${GROUP}&fecha=2026-11-02`,
    );
  });

  it('renders only an SVG as an image and sizes the frames', () => {
    expect(qrImageSrc('<svg xmlns="http://www.w3.org/2000/svg"></svg>\n')).toMatch(
      /^data:image\/svg\+xml;charset=utf-8,%3Csvg/,
    );
    expect(qrImageSrc('<script>alert(1)</script>')).toBeNull();
    expect(frameSize(1920, 1080)).toEqual({ width: 720, height: 405 });
    expect(frameSize(640, 480)).toEqual({ width: 640, height: 480 });
  });
});
