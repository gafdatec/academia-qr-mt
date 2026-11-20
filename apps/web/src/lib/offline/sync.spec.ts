import 'fake-indexeddb/auto';
import { SITE_HEADER } from '@alq/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { GROUP_ID } from '@/test/catalog-fixtures';
import { fakeApi, json, problem } from '@/test/fake-api';
import { me, SITE_A_ID, SITE_B_ID, STUDENT_ID } from '@/test/fixtures';
import { MONDAY_1605, rosterDto, syncResult } from '@/test/offline-fixtures';
import { captureManualOffline } from './capture';
import { offlineDb, type QueuedCommand, resetOfflineDb } from './db';
import { deviceLabel, localDevice } from './device';
import { countCommands, listCommands } from './queue';
import { mergeRoster, refreshRoster } from './roster';
import { planBatches, syncNow } from './sync';

const USER = me().id;
const _at = (iso: string) => new Date(iso);

beforeEach(async () => {
  await resetOfflineDb();
});
afterEach(async () => {
  await resetOfflineDb();
});

describe('planBatches', () => {
  it('groups by site in capture order, 100 per batch', () => {
    const cmd = (i: number, siteId: string) =>
      ({
        clientRef: `r${i}`,
        siteId,
        capturedAt: new Date(1_000_000 - i).toISOString(),
      }) as QueuedCommand;
    const list = [...Array.from({ length: 101 }, (_, i) => cmd(i, SITE_A_ID)), cmd(-1, SITE_B_ID)];
    const batches = planBatches(list);
    expect(batches.map((b) => [b.siteId, b.commands.length])).toEqual([
      [SITE_A_ID, 100],
      [SITE_A_ID, 1],
      [SITE_B_ID, 1],
    ]);
    expect(batches[0]?.commands[0]?.clientRef).toBe('r100');
  });
});

describe('syncNow', () => {
  const capture = (notes = 'Olvidó su celular') =>
    captureManualOffline({
      userId: USER,
      siteId: SITE_A_ID,
      student: { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe' },
      group: { id: GROUP_ID, name: 'Sub-12 tarde' },
      status: 'PRESENT',
      notes,
      capturedAt: MONDAY_1605,
    });

  it('registers the device and posts the batch with x-site-id and deviceNow', async () => {
    await capture();
    const [queued] = await listCommands(USER);
    const calls = fakeApi(({ method, path, body }) => {
      if (method === 'POST' && path === '/devices') return json({ id: 'x' });
      if (path === '/offline/sync') {
        const ref =
          (body as { commands: Array<{ clientRef: string }> }).commands[0]?.clientRef ?? null;
        return json({
          serverTime: MONDAY_1605.toISOString(),
          clockSkewMs: 0,
          summary: { applied: 1, duplicate: 0, conflict: 0, rejected: 0 },
          results: [syncResult({ index: 0, clientRef: ref, type: 'ATTENDANCE_MANUAL' })],
        });
      }
      return problem(404, 'NOT_FOUND');
    });
    const report = await syncNow(USER);
    expect(report).toEqual({
      kind: 'done',
      summary: { applied: 1, duplicate: 0, conflict: 0, rejected: 0 },
    });
    const device = await localDevice(USER);
    const sync = calls.find((c) => c.path === '/offline/sync');
    expect(sync?.headers[SITE_HEADER]).toBe(SITE_A_ID);
    expect(sync?.body).toMatchObject({
      deviceId: device?.deviceId,
      commands: [
        {
          clientRef: queued?.clientRef,
          type: 'ATTENDANCE_MANUAL',
          capturedAt: MONDAY_1605.toISOString(),
          payload: {
            studentId: STUDENT_ID,
            groupId: GROUP_ID,
            status: 'PRESENT',
            notes: 'Olvidó su celular',
          },
        },
      ],
    });
    expect(typeof (sync?.body as { deviceNow?: string } | undefined)?.deviceNow).toBe('string');
    expect(await countCommands(USER)).toMatchObject({ pending: 0, synced: 1 });
  });

  it('keeps conflicts for the tray and pending on a network error', async () => {
    await capture();
    fakeApi(({ path, body }) => {
      if (path === '/devices') return json({ id: 'x' });
      const ref =
        (body as { commands: Array<{ clientRef: string }> }).commands[0]?.clientRef ?? null;
      return json({
        serverTime: '',
        clockSkewMs: 0,
        summary: { applied: 0, duplicate: 0, conflict: 1, rejected: 0 },
        results: [
          syncResult({ index: 0, clientRef: ref, outcome: 'conflict', code: 'NOT_ENROLLED' }),
        ],
      });
    });
    await syncNow(USER);
    expect(await countCommands(USER)).toMatchObject({ pending: 0, conflict: 1 });

    await capture('Segundo registro');
    fakeApi(() => {
      throw new TypeError('Failed to fetch');
    });
    expect((await syncNow(USER)).kind).toBe('offline');
    expect((await countCommands(USER)).pending).toBe(1);
  });

  it('stops for good when the device was revoked', async () => {
    await capture();
    fakeApi(({ path }) =>
      path === '/devices' ? json({ id: 'x' }) : problem(403, 'DEVICE_REVOKED'),
    );
    expect((await syncNow(USER)).kind).toBe('revoked');
    expect((await localDevice(USER))?.revokedAt).not.toBeNull();
    const calls = fakeApi(() => json({}));
    expect((await syncNow(USER)).kind).toBe('revoked');
    expect(calls).toHaveLength(0);
    expect((await countCommands(USER)).pending).toBe(1);
  });

  it('reports signed-out on 401 and does nothing when idle', async () => {
    expect((await syncNow(USER)).kind).toBe('idle');
    await capture();
    fakeApi(() => problem(401, 'SESSION_EXPIRED'));
    expect((await syncNow(USER)).kind).toBe('signed-out');
  });
});

describe('refreshRoster', () => {
  it('asks a delta with the cursor and a full copy when the QR key changed', async () => {
    const calls = fakeApi(({ path }) => {
      const since = new URL(path, 'http://x').searchParams.get('since');
      const key = { algorithm: 'Ed25519', publicKey: 'k2', keyId: 'new-key' } as const;
      if (!since) return json(rosterDto({}, key));
      return json(rosterDto({ full: false, students: [], studentIds: [STUDENT_ID] }, key));
    });
    await offlineDb()?.rosters.put(mergeRoster(null, rosterDto(), USER, 0));
    const record = await refreshRoster(USER, SITE_A_ID, uuidv7(), () => 5);
    expect(calls.map((c) => c.path.includes('since='))).toEqual([true, false]);
    expect(calls[0]?.headers[SITE_HEADER]).toBe(SITE_A_ID);
    expect(record.qrKey.keyId).toBe('new-key');
    expect(record.students).toHaveLength(2);
    expect(record.fetchedAt).toBe(5);
  });
});

describe('deviceLabel', () => {
  it('names browser and system', () => {
    expect(
      deviceLabel(
        'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome · Android');
    expect(deviceLabel('')).toBe('Navegador · Otro sistema');
  });
});
