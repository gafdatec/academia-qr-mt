import { describe, expect, it } from 'vitest';
import {
  OFFLINE_SYNC_MAX_COMMANDS,
  OfflineCommandSchema,
  OfflineRosterQuerySchema,
  OfflineSyncSchema,
} from './offline.js';

const REF = '0190f1d2-8a6b-7c3d-9e4f-0123456789ab';
const ID = '0190f1d2-8a6b-7c3d-8e4f-0123456789ac';
const AT = '2026-11-16T21:05:00.000Z';

describe('offline schemas', () => {
  it('accepts a QR scan and a manual record command', () => {
    expect(
      OfflineCommandSchema.parse({
        clientRef: REF,
        type: 'ATTENDANCE_SCAN',
        capturedAt: AT,
        payload: { qr: ' ALQR1.x ' },
      }),
    ).toMatchObject({ payload: { qr: 'ALQR1.x' } });
    expect(
      OfflineCommandSchema.parse({
        clientRef: REF,
        type: 'ATTENDANCE_MANUAL',
        capturedAt: '2026-11-16T16:05:00-05:00',
        payload: { studentId: ID, groupId: ID, status: 'PRESENT', notes: '  Olvidó  el QR ' },
      }),
    ).toMatchObject({ payload: { notes: 'Olvidó el QR' } });
  });

  it('rejects unknown types, extra fields, non-v7 refs and manual dates', () => {
    const scan = { clientRef: REF, type: 'ATTENDANCE_SCAN', capturedAt: AT, payload: { qr: 'x' } };
    expect(OfflineCommandSchema.safeParse({ ...scan, type: 'PAYMENT' }).success).toBe(false);
    expect(OfflineCommandSchema.safeParse({ ...scan, extra: 1 }).success).toBe(false);
    expect(
      OfflineCommandSchema.safeParse({ ...scan, clientRef: ID.replace('-7c3d', '-4c3d') }).success,
    ).toBe(false);
    expect(OfflineCommandSchema.safeParse({ ...scan, capturedAt: '2026-11-16' }).success).toBe(
      false,
    );
    expect(
      OfflineCommandSchema.safeParse({
        clientRef: REF,
        type: 'ATTENDANCE_MANUAL',
        capturedAt: AT,
        payload: {
          studentId: ID,
          groupId: ID,
          status: 'PRESENT',
          notes: 'abc',
          sessionDate: '2026-11-01',
        },
      }).success,
    ).toBe(false);
  });

  it('batch: 1..100 commands, device id and device clock required', () => {
    const cmd = { any: 'thing' };
    const ok = { deviceId: ID, deviceNow: AT, commands: [cmd] };
    expect(OfflineSyncSchema.safeParse(ok).success).toBe(true);
    expect(OfflineSyncSchema.safeParse({ ...ok, commands: [] }).success).toBe(false);
    expect(
      OfflineSyncSchema.safeParse({
        ...ok,
        commands: Array.from({ length: OFFLINE_SYNC_MAX_COMMANDS + 1 }, () => cmd),
      }).success,
    ).toBe(false);
    expect(OfflineSyncSchema.safeParse({ ...ok, commands: ['x'] }).success).toBe(false);
    expect(OfflineSyncSchema.safeParse({ deviceId: ID, commands: [cmd] }).success).toBe(false);
  });

  it('roster query: device required, since is an instant, nothing else', () => {
    expect(OfflineRosterQuerySchema.safeParse({ deviceId: ID }).success).toBe(true);
    expect(OfflineRosterQuerySchema.safeParse({ deviceId: ID, since: AT }).success).toBe(true);
    expect(OfflineRosterQuerySchema.safeParse({ deviceId: ID, since: 'yesterday' }).success).toBe(
      false,
    );
    expect(OfflineRosterQuerySchema.safeParse({}).success).toBe(false);
    expect(OfflineRosterQuerySchema.safeParse({ deviceId: ID, siteId: ID }).success).toBe(false);
  });
});
