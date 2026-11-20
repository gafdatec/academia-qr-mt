// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DevicesScreen } from '@/app/(admin)/admin/dispositivos/devices-screen';
import { SyncScreen } from '@/app/(admin)/admin/sincronizacion/sync-screen';
import { fetchMe } from '@/lib/auth/session';
import { captureManualOffline } from '@/lib/offline/capture';
import { resetOfflineDb } from '@/lib/offline/db';
import { localDevice } from '@/lib/offline/device';
import { OfflineProvider } from '@/lib/offline/offline-context';
import { listCommands } from '@/lib/offline/queue';
import { rememberSession, sessionSource, setSessionSource } from '@/lib/offline/session-cache';
import { GROUP_ID } from '@/test/catalog-fixtures';
import { fakeApi, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, STUDENT_ID } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { MONDAY_1605, syncResult } from '@/test/offline-fixtures';
import { renderAdmin } from '@/test/render-admin';
import { chipState } from './sync-chip';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });

beforeEach(async () => {
  await resetOfflineDb();
  sessionStorage.clear();
  setSessionSource('server');
});
afterEach(async () => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
  await resetOfflineDb();
});

const queueOne = () =>
  captureManualOffline({
    userId: SITE_ADMIN.id,
    siteId: SITE_A_ID,
    student: { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe' },
    group: { id: GROUP_ID, name: 'Sub-12 tarde' },
    status: 'PRESENT',
    notes: 'Olvidó su celular',
    capturedAt: MONDAY_1605,
  });

describe('chipState', () => {
  const base = {
    online: true,
    source: 'server' as const,
    syncing: false,
    deviceRevoked: false,
    pending: 0,
    conflicts: 0,
  };
  it('says what is going on', () => {
    expect(chipState(base).label).toBe('Al día');
    expect(chipState({ ...base, online: false, pending: 3 }).label).toBe('Sin conexión · 3');
    expect(chipState({ ...base, source: 'device' }).tone).toBe('off');
    expect(chipState({ ...base, pending: 2, syncing: true }).label).toBe('Sincronizando (2)');
    expect(chipState({ ...base, conflicts: 1 }).tone).toBe('warn');
    expect(chipState({ ...base, deviceRevoked: true }).tone).toBe('danger');
  });
});

describe('offline session (fetchMe)', () => {
  it('uses the phone copy only on a network error, and the server answer otherwise', async () => {
    await rememberSession(SITE_ADMIN);
    fakeApi(() => {
      throw new TypeError('Failed to fetch');
    });
    expect(await fetchMe()).toMatchObject({ id: SITE_ADMIN.id });
    expect(sessionSource()).toBe('device');
    fakeApi(() => problem(401, 'UNAUTHORIZED'));
    expect(await fetchMe()).toBeNull();
    expect(sessionSource()).toBe('server');
  });

  it('without a stored session a network error stays an error', async () => {
    fakeApi(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(fetchMe()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });
});

describe('SyncScreen', () => {
  it('sends the queue and moves conflicts to their section with a discard action', async () => {
    await queueOne();
    const [queued] = await listCommands(SITE_ADMIN.id);
    renderAdmin(
      SITE_ADMIN,
      <OfflineProvider me={SITE_ADMIN}>
        <SyncScreen />
      </OfflineProvider>,
      ({ path }) => {
        if (path === '/devices') return json({ id: 'x' });
        if (path === '/offline/sync') {
          return json({
            serverTime: '',
            clockSkewMs: 0,
            summary: { applied: 0, duplicate: 0, conflict: 1, rejected: 0 },
            results: [
              syncResult({
                index: 0,
                clientRef: queued?.clientRef ?? null,
                outcome: 'conflict',
                code: 'NOT_ENROLLED',
              }),
            ],
          });
        }
        return problem(404, 'NOT_FOUND');
      },
    );
    // The provider syncs on mount (online): the row ends in "Conflictos".
    expect(await screen.findByText('No estaba matriculado en ese grupo ese día.')).toBeTruthy();
    expect(screen.getByText(/1 en conflicto/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Descartar' }));
    await waitFor(async () => expect(await listCommands(SITE_ADMIN.id)).toHaveLength(0));
  });

  it('is closed to roles that do not take attendance', async () => {
    const general = me({ role: 'GENERAL_ADMIN' });
    renderAdmin(
      general,
      <OfflineProvider me={general}>
        <SyncScreen />
      </OfflineProvider>,
      () => problem(404, 'NOT_FOUND'),
    );
    expect(await screen.findByText('Sin acceso')).toBeTruthy();
  });
});

describe('DevicesScreen', () => {
  const device = (over: Record<string, unknown> = {}) => ({
    id: '0190a000-0000-7000-8000-0000000000d1',
    label: 'Chrome · Android',
    userId: SITE_ADMIN.id,
    siteId: SITE_A_ID,
    lastSeenAt: '2026-11-09T21:00:00.000Z',
    lastSyncAt: null,
    revokedAt: null,
    createdAt: '2026-11-01T12:00:00.000Z',
    user: { firstName: 'Ana', lastName: 'Pérez', role: 'SITE_ADMIN' },
    site: { code: 'LIM-01', name: 'Lima Centro' },
    ...over,
  });

  it('lets the system admin revoke a device after confirming', async () => {
    const calls = renderAdmin(me(), <DevicesScreen />, ({ method, path }) => {
      if (method === 'POST' && path.endsWith('/revoke')) return json(device({ revokedAt: 'x' }));
      if (path.startsWith('/devices?')) return json(page([device()]));
      return problem(404, 'NOT_FOUND');
    });
    expect(await screen.findByText('Chrome · Android')).toBeTruthy();
    expect(calls[0]?.path).toContain(`siteId=${SITE_A_ID}`);
    expect(calls[0]?.headers['x-site-id']).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: /Bloquear/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bloquear' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.path === '/devices/0190a000-0000-7000-8000-0000000000d1/revoke'),
      ).toBe(true),
    );
  });

  it('marks this phone and hides revoke from a site admin', async () => {
    const mine = await localDevice(SITE_ADMIN.id);
    renderAdmin(SITE_ADMIN, <DevicesScreen />, ({ path }) =>
      path.startsWith('/devices?')
        ? json(page([device({ id: mine?.deviceId })]))
        : problem(404, 'NOT_FOUND'),
    );
    expect(await screen.findByText('Este celular')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bloquear/ })).toBeNull();
  });
});
