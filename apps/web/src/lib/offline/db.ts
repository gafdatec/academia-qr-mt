import type {
  AttendancePersonRef,
  AttendanceStatusName,
  ErrorCode,
  MeResponse,
  OfflineOutcome,
  OfflineRosterDto,
  PaymentMethodName,
  RosterDebtDto,
  RosterGroupDto,
  RosterStudentDto,
} from '@alq/shared';
import { Dexie, type Table } from 'dexie';

/**
 * IndexedDB of the scanner PWA (ARQUITECTURA §7.6). Everything is keyed by user: a phone may be
 * shared, and a queue may only be sent by the user who captured it (§7.5).
 * - `sessions`: last `/me` of a staff user who takes attendance (offline session, 72 h).
 * - `devices`: the device id (UUID v7) of this browser for each user (`POST /devices`).
 * - `rosters`: minimal copy of a site for offline checks (B9). Wiped on logout.
 * - `commands`: queued attendance and payment writes (`POST /offline/sync`). Kept on logout.
 * - `familyQrs` (F9): the QR of a guardian's children / of the student, so the family portal can
 *   show it without a connection. Wiped on logout.
 */

export interface CachedSession {
  userId: string;
  me: MeResponse;
  /** Last time the server confirmed this session (epoch ms). */
  savedAt: number;
}

export interface DeviceRecord {
  userId: string;
  deviceId: string;
  /** Last successful `POST /devices` (epoch ms), null = never registered. */
  registeredAt: number | null;
  /** The API answered DEVICE_REVOKED: this browser can never sync for this user again. */
  revokedAt: number | null;
  /** F8: last provisional receipt number used offline (P-<device>-<n>); absent = none yet. */
  paymentSeq?: number;
}

export interface RosterRecord {
  /** `${userId}|${siteId}` */
  key: string;
  userId: string;
  siteId: string;
  site: OfflineRosterDto['site'];
  cursor: string;
  /** When this copy was last refreshed (epoch ms, phone clock). */
  fetchedAt: number;
  students: RosterStudentDto[];
  groups: RosterGroupDto[];
  debts: RosterDebtDto[];
  qrKey: OfflineRosterDto['qrKey'];
}

/** F9: a student's QR as the API returned it (`GET /students/:id/qr`), kept for the family. */
export interface FamilyQrRecord {
  /** `${userId}|${studentId}` */
  key: string;
  userId: string;
  studentId: string;
  firstName: string;
  lastName: string;
  qrVersion: number;
  svg: string;
  /** When the server last confirmed this QR (epoch ms, phone clock). */
  savedAt: number;
}

export type QueuedCommandType = 'ATTENDANCE_SCAN' | 'ATTENDANCE_MANUAL' | 'PAYMENT';

/** `synced` = applied or duplicate on the server; kept a few days for the tray. */
export type QueuedCommandState = 'pending' | 'synced' | 'conflict' | 'rejected';

/** Offline payment (B10 `OfflinePaymentCommandSchema`): the server assigns the money. */
export interface QueuedPaymentPayload {
  studentId: string;
  amount: string;
  method: PaymentMethodName;
  operationNumber: string | null;
  notes: string | null;
  /** Shown on the provisional receipt: P-<device>-<n>. */
  provisionalNumber: string;
}

export type QueuedPayload =
  | { qr: string }
  | { studentId: string; groupId: string; status: AttendanceStatusName; notes: string }
  | QueuedPaymentPayload;

export interface QueuedCommand {
  clientRef: string;
  userId: string;
  siteId: string;
  type: QueuedCommandType;
  payload: QueuedPayload;
  /** Phone clock at capture (ISO); the server corrects it with `deviceNow`. */
  capturedAt: string;
  state: QueuedCommandState;
  /** What the phone knew when it captured it (tray labels; never sent). */
  local: {
    /** From the QR or the manual record (null only if unreadable). */
    studentId: string | null;
    student: AttendancePersonRef | null;
    groupId: string | null;
    groupName: string | null;
    sessionDate: string;
    status: AttendanceStatusName | null;
    /** PAYMENT commands (F8): what the provisional receipt showed. */
    payment?: { amount: string; method: PaymentMethodName; provisionalNumber: string };
  };
  /** Server answer once sent. */
  result: {
    outcome: OfflineOutcome;
    code: ErrorCode | 'ALREADY_RECORDED' | null;
    detail: string | null;
    status: AttendanceStatusName | null;
    checkedInAt: string | null;
    groupName: string | null;
    /** PAYMENT commands: definitive receipt number and id once applied (F8). */
    receiptNumber?: string | null;
    paymentId?: string | null;
  } | null;
  updatedAt: number;
}

export class OfflineDatabase extends Dexie {
  sessions!: Table<CachedSession, string>;
  devices!: Table<DeviceRecord, string>;
  rosters!: Table<RosterRecord, string>;
  commands!: Table<QueuedCommand, string>;
  familyQrs!: Table<FamilyQrRecord, string>;

  constructor(name = 'alq-offline') {
    super(name);
    this.version(1).stores({
      sessions: 'userId, savedAt',
      devices: 'userId',
      rosters: 'key, userId',
      commands: 'clientRef, userId, [userId+state], capturedAt',
    });
    // F9: additive (existing tables and their data are untouched).
    this.version(2).stores({ familyQrs: 'key, userId' });
  }
}

let instance: OfflineDatabase | null = null;

/** IndexedDB is missing in some private modes and in SSR: callers treat null as "no offline". */
export function offlineDb(): OfflineDatabase | null {
  if (instance) return instance;
  if (typeof indexedDB === 'undefined') return null;
  instance = new OfflineDatabase();
  return instance;
}

/** Test hook: drop the database and forget the instance. */
export async function resetOfflineDb(): Promise<void> {
  const db = instance;
  instance = null;
  if (db) await db.delete();
  else if (typeof indexedDB !== 'undefined') await Dexie.delete('alq-offline');
}
