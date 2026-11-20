import { apiFetch } from '@/lib/api/client';
import { isApiError } from '@/lib/api/errors';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { type DeviceRecord, offlineDb } from './db';
import { notifyOfflineChange } from './events';

/** Re-register at most this often (refreshes `last_seen_at`, rate limit 30/15 min). */
export const DEVICE_REFRESH_MS = 6 * 60 * 60 * 1000;

/** "Chrome · Android" from the user agent (shown in the devices screen). 2–80 chars. */
export function deviceLabel(userAgent: string): string {
  const ua = userAgent;
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iPhone/iPad'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/i.test(ua)
          ? 'Mac'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Otro sistema';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /SamsungBrowser/.test(ua)
      ? 'Samsung Internet'
      : /Firefox|FxiOS/.test(ua)
        ? 'Firefox'
        : /Chrome|CriOS/.test(ua)
          ? 'Chrome'
          : /Safari/.test(ua)
            ? 'Safari'
            : 'Navegador';
  return `${browser} · ${os}`;
}

/** This browser's device for the user (created on first use, never sent until registered). */
export async function localDevice(userId: string): Promise<DeviceRecord | null> {
  const db = offlineDb();
  if (!db) return null;
  try {
    const existing = await db.devices.get(userId);
    if (existing) return existing;
    const created: DeviceRecord = {
      userId,
      deviceId: uuidv7(),
      registeredAt: null,
      revokedAt: null,
    };
    await db.devices.add(created);
    return created;
  } catch {
    return (await db.devices.get(userId).catch(() => undefined)) ?? null;
  }
}

export type DeviceState =
  | { kind: 'ready'; deviceId: string }
  | { kind: 'revoked'; deviceId: string }
  /** No connection or server trouble: try again later (the queue keeps working). */
  | { kind: 'unavailable'; deviceId: string | null; error: unknown };

/**
 * Makes sure this browser is a registered, live device of the user (`POST /devices`, idempotent).
 * DEVICE_CONFLICT (the id belongs to another user, e.g. restored storage) gets a fresh id.
 */
export async function ensureDevice(
  userId: string,
  siteId: string | null,
  now: number = Date.now(),
): Promise<DeviceState> {
  const db = offlineDb();
  let device = await localDevice(userId);
  if (!db || !device) return { kind: 'unavailable', deviceId: null, error: null };
  if (device.revokedAt) return { kind: 'revoked', deviceId: device.deviceId };
  if (device.registeredAt && now - device.registeredAt < DEVICE_REFRESH_MS) {
    return { kind: 'ready', deviceId: device.deviceId };
  }
  const label = deviceLabel(typeof navigator === 'undefined' ? '' : navigator.userAgent);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await apiFetch('/devices', {
        method: 'POST',
        body: { id: device.deviceId, label, ...(siteId ? { siteId } : {}) },
      });
      device = { ...device, registeredAt: now };
      await db.devices.put(device);
      notifyOfflineChange();
      return { kind: 'ready', deviceId: device.deviceId };
    } catch (error) {
      if (isApiError(error) && error.code === 'DEVICE_REVOKED') {
        await markDeviceRevoked(userId, now);
        return { kind: 'revoked', deviceId: device.deviceId };
      }
      if (isApiError(error) && error.code === 'DEVICE_CONFLICT' && attempt === 0) {
        device = { userId, deviceId: uuidv7(), registeredAt: null, revokedAt: null };
        await db.devices.put(device);
        continue;
      }
      // Registered before: keep working with it (the server re-checks it on every sync).
      if (device.registeredAt) return { kind: 'ready', deviceId: device.deviceId };
      return { kind: 'unavailable', deviceId: device.deviceId, error };
    }
  }
  return { kind: 'unavailable', deviceId: device.deviceId, error: null };
}

export async function markDeviceRevoked(userId: string, now: number = Date.now()): Promise<void> {
  const db = offlineDb();
  if (!db) return;
  await db.devices.update(userId, { revokedAt: now });
  notifyOfflineChange();
}
