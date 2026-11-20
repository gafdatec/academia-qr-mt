import { z } from 'zod';
import {
  type AttendanceDto,
  AttendanceManualBaseSchema,
  type AttendancePersonRef,
  ClientRefSchema,
  withMakeupRule,
} from './attendance.js';
import { PaymentCreateBaseSchema } from './billing.js';
import type { PaymentDto } from './billing-dto.js';
import type { ErrorCode } from './errors.js';
import type { GroupScheduleDto } from './groups.js';
import { QR_MAX_LENGTH, type QrPublicKeyDto } from './qr.js';

/**
 * Offline-first scanner (ARQUITECTURA §7.6, B9): the PWA keeps a roster of its site and a queue
 * of commands, then posts them in batches to `POST /offline/sync`. The server is idempotent on
 * `clientRef`, corrects the phone clock and recomputes every rule itself.
 */

/** Commands per `POST /offline/sync` batch. */
export const OFFLINE_SYNC_MAX_COMMANDS = 100;
/** Default `OFFLINE_MAX_AGE_HOURS`: older captures are rejected. */
export const OFFLINE_MAX_AGE_HOURS_DEFAULT = 72;
/** A capture may be at most this far in the server's future (after clock correction). */
export const OFFLINE_FUTURE_TOLERANCE_SECONDS = 120;
/** Roster deltas re-read this window before the cursor (late commits are never missed). */
export const ROSTER_CURSOR_OVERLAP_SECONDS = 300;

const IsoInstantSchema = z.iso.datetime({ offset: true, message: 'must be an ISO 8601 instant' });

/** `GET /offline/roster`: `since` = the `cursor` of the previous response (absent = full). */
export const OfflineRosterQuerySchema = z
  .object({
    deviceId: z.uuid(),
    since: IsoInstantSchema.optional(),
  })
  .strict();
export type OfflineRosterQuery = z.output<typeof OfflineRosterQuerySchema>;

export const OFFLINE_COMMAND_TYPES = ['ATTENDANCE_SCAN', 'ATTENDANCE_MANUAL', 'PAYMENT'] as const;
export type OfflineCommandType = (typeof OFFLINE_COMMAND_TYPES)[number];

const CommandBase = {
  clientRef: ClientRefSchema,
  /** Phone clock at capture time; corrected with `deviceNow` of the batch. */
  capturedAt: IsoInstantSchema,
};

/** QR read while offline (the phone already checked the signature with the public key). */
export const OfflineScanCommandSchema = z
  .object({
    ...CommandBase,
    type: z.literal('ATTENDANCE_SCAN'),
    payload: z.object({ qr: z.string().trim().min(1).max(QR_MAX_LENGTH) }).strict(),
  })
  .strict();

/** Manual record taken offline: the session date is the Lima date of the capture. */
export const OfflineManualCommandSchema = z
  .object({
    ...CommandBase,
    type: z.literal('ATTENDANCE_MANUAL'),
    payload: withMakeupRule(
      AttendanceManualBaseSchema.omit({ sessionDate: true, clientRef: true }),
    ),
  })
  .strict();

/**
 * Payment taken without Internet (B10). The phone shows `provisionalNumber` (P-<device>-<n>) on
 * the provisional receipt; the server assigns the definitive receipt number when it applies it.
 * `paidAt` = the corrected capture instant. Allocation is decided by the server.
 */
export const OfflinePaymentCommandSchema = z
  .object({
    ...CommandBase,
    type: z.literal('PAYMENT'),
    payload: z
      .object({
        studentId: z.uuid(),
        amount: PaymentCreateBaseSchema.shape.amount,
        method: PaymentCreateBaseSchema.shape.method,
        operationNumber: PaymentCreateBaseSchema.shape.operationNumber,
        notes: PaymentCreateBaseSchema.shape.notes,
        provisionalNumber: z
          .string()
          .trim()
          .regex(/^P-[A-Za-z0-9]{2,12}-[0-9]{1,8}$/, { message: 'must look like P-7F3A-0004' }),
      })
      .strict(),
  })
  .strict();

export const OfflineCommandSchema = z.discriminatedUnion('type', [
  OfflineScanCommandSchema,
  OfflineManualCommandSchema,
  OfflinePaymentCommandSchema,
]);
export type OfflineCommand = z.output<typeof OfflineCommandSchema>;

/**
 * Batch envelope. Commands are validated ONE BY ONE by the server (a malformed command is
 * `rejected` and never blocks the rest of the queue), so here they are only objects.
 */
export const OfflineSyncSchema = z
  .object({
    deviceId: z.uuid(),
    /** Phone clock when the batch was sent: `skew = serverNow − deviceNow`. */
    deviceNow: IsoInstantSchema,
    commands: z.array(z.record(z.string(), z.unknown())).min(1).max(OFFLINE_SYNC_MAX_COMMANDS),
  })
  .strict();
export type OfflineSyncData = z.output<typeof OfflineSyncSchema>;

export const OFFLINE_OUTCOMES = ['applied', 'duplicate', 'conflict', 'rejected'] as const;
export type OfflineOutcome = (typeof OFFLINE_OUTCOMES)[number];

/**
 * - `applied`: a new attendance was written.
 * - `duplicate`: already there (same `clientRef` resent, or the student was already checked in
 *   for that group and day, e.g. by another phone): drop it from the queue.
 * - `conflict`: valid but the current data disagrees (QR replaced, student not active, no
 *   class, not enrolled): show it in the conflicts tray; the admin decides (manual record).
 * - `rejected`: will never apply (invalid, forged, too old, unknown student): drop it.
 */
export interface OfflineCommandResultDto {
  /** Position in the request `commands` array. */
  index: number;
  clientRef: string | null;
  type: OfflineCommandType | null;
  outcome: OfflineOutcome;
  /** Problem code for duplicate / conflict / rejected. */
  code: ErrorCode | 'ALREADY_RECORDED' | null;
  detail: string | null;
  /** Capture instant after the clock correction (null when it could not be read). */
  capturedAt: string | null;
  /** applied / duplicate (when known). */
  attendance: AttendanceDto | null;
  /** PAYMENT commands: the payment with its definitive receipt number (applied / duplicate). */
  payment: PaymentDto | null;
  /** Who it was about, when known (conflicts tray). */
  student: AttendancePersonRef | null;
}

export interface OfflineSyncResultDto {
  serverTime: string;
  /** `serverNow − deviceNow` in milliseconds (positive = the phone is behind). */
  clockSkewMs: number;
  summary: Record<OfflineOutcome, number>;
  results: OfflineCommandResultDto[];
}

/** Minimal data per student for the offline scanner (no guardians, no contact data). */
export interface RosterStudentDto {
  id: string;
  firstName: string;
  lastName: string;
  /** For the offline search by DNI. */
  documentNumber: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'WITHDRAWN';
  qrVersion: number;
  qrRotatedAt: string | null;
  hasPhoto: boolean;
  /** Open enrollments (ACTIVE / PAUSED) at this site. */
  enrollments: Array<{
    groupId: string;
    status: 'ACTIVE' | 'PAUSED';
    startDate: string;
    /** B13: live leaves (descanso) not finished yet, inclusive Lima dates. */
    leaves: Array<{ startDate: string; endDate: string }>;
  }>;
}

export interface RosterGroupDto {
  id: string;
  name: string;
  category: string | null;
  schedules: GroupScheduleDto[];
}

/** Students with PENDING / PARTIALLY_PAID charges (alert only). Money as strings, PEN. */
export interface RosterDebtDto {
  studentId: string;
  overdueCharges: number;
  overdueAmount: string;
  /** Earliest due date not yet overdue (null = none). */
  nextDueDate: string | null;
}

export interface OfflineRosterDto {
  site: {
    id: string;
    code: string;
    name: string;
    checkInOpensMinutesBefore: number;
    lateToleranceMinutes: number;
    paymentGraceDays: number;
  };
  serverTime: string;
  /** Pass as `since` next time. */
  cursor: string;
  /** true = `students` is the whole roster (no `since`). */
  full: boolean;
  /** Changed (or all, when `full`) students: upsert them. */
  students: RosterStudentDto[];
  /** Every student id of the roster: delete local students not listed. */
  studentIds: string[];
  /** Always complete: replace local groups. Active groups of the site with their slots. */
  groups: RosterGroupDto[];
  /** Always complete: replace local debts. */
  debts: RosterDebtDto[];
  /** Verify QR signatures offline; refetch the roster when `keyId` changes. */
  qrKey: QrPublicKeyDto;
}
