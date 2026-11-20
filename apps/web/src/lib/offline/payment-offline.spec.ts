import 'fake-indexeddb/auto';
import { OfflineCommandSchema, OfflinePaymentCommandSchema } from '@alq/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { payment } from '@/test/billing-fixtures';
import { SITE_A_ID, STUDENT_ID } from '@/test/fixtures';
import { MONDAY_1605, syncResult } from '@/test/offline-fixtures';
import { capturePaymentOffline, provisionalNumber } from './capture-payment';
import { offlineDb, resetOfflineDb } from './db';
import { localDevice, markDeviceRevoked } from './device';
import { capturedBefore } from './evaluate';
import { listCommands, settle } from './queue';
import { toWire } from './sync';

const USER = 'user-1';
const STUDENT = { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe' };

const take = (over: Partial<Parameters<typeof capturePaymentOffline>[0]> = {}) =>
  capturePaymentOffline({
    userId: USER,
    siteId: SITE_A_ID,
    student: STUDENT,
    amount: '150.00',
    method: 'CASH',
    operationNumber: null,
    notes: null,
    capturedAt: MONDAY_1605,
    ...over,
  });

beforeEach(resetOfflineDb);
afterEach(resetOfflineDb);

describe('offline payments (F8)', () => {
  it('provisional numbers follow the B10 pattern P-<device>-<n>', () => {
    const n = provisionalNumber('0190a000-0000-7000-8000-0000abcd7f3a', 4);
    expect(n).toBe('P-7F3A-0004');
    expect(n).toMatch(/^P-[A-Za-z0-9]{2,12}-[0-9]{1,8}$/);
  });

  it('queues a PAYMENT command with a growing provisional number, valid on the wire', async () => {
    const first = await take();
    const second = await take({
      amount: '20.50',
      method: 'YAPE',
      operationNumber: '0098',
      capturedAt: new Date(MONDAY_1605.getTime() + 60_000),
    });
    expect(first.kind).toBe('stored');
    expect(second.kind).toBe('stored');
    if (first.kind !== 'stored' || second.kind !== 'stored') return;
    expect(first.provisionalNumber).toMatch(/-0001$/);
    expect(second.provisionalNumber).toMatch(/-0002$/);
    const device = await localDevice(USER);
    expect(device?.paymentSeq).toBe(2);
    expect(first.provisionalNumber).toContain(device?.deviceId.slice(-4).toUpperCase());

    const queued = await listCommands(USER);
    expect(queued.map((c) => c.type)).toEqual(['PAYMENT', 'PAYMENT']);
    const [one, two] = queued;
    if (!one || !two) throw new Error('two commands expected');
    const wire = toWire(two);
    expect(OfflinePaymentCommandSchema.safeParse(wire).success).toBe(true);
    expect(OfflineCommandSchema.safeParse(toWire(one)).success).toBe(true);
    expect(wire.payload).toEqual({
      studentId: STUDENT_ID,
      amount: '20.50',
      method: 'YAPE',
      operationNumber: '0098',
      notes: null,
      provisionalNumber: second.provisionalNumber,
    });
    expect(queued[1]?.local.payment).toEqual({
      amount: '20.50',
      method: 'YAPE',
      provisionalNumber: second.provisionalNumber,
    });
  });

  it('keeps the online clientRef (same payment) and stores it once', async () => {
    const ref = '0190a000-0000-7000-8000-00000000f00d';
    await take({ clientRef: ref });
    await take({ clientRef: ref });
    const queued = await listCommands(USER);
    expect(queued).toHaveLength(1);
    expect(queued[0]?.clientRef).toBe(ref);
  });

  it('a revoked device cannot take payments', async () => {
    await localDevice(USER);
    await markDeviceRevoked(USER);
    expect((await take()).kind).toBe('revoked');
    expect(await listCommands(USER)).toHaveLength(0);
  });

  it('settles with the definitive receipt number', async () => {
    await take();
    const [command] = await listCommands(USER);
    if (!command) throw new Error('no command');
    const done = settle(
      command,
      syncResult({
        index: 0,
        clientRef: command.clientRef,
        type: 'PAYMENT',
        payment: payment({ receiptNumber: 'LIM-01-000200' }),
      }),
      Date.now(),
    );
    expect(done.state).toBe('synced');
    expect(done.result?.receiptNumber).toBe('LIM-01-000200');
    expect(done.result?.paymentId).toBe(payment().id);
  });

  it('a queued payment never makes the scanner answer "ya se registró"', async () => {
    await take();
    const commands = await listCommands(USER);
    expect(capturedBefore(commands, STUDENT_ID, null, '2026-11-09')).toBeUndefined();
    expect(offlineDb()).not.toBeNull();
  });
});
