'use client';

import type { MeSite } from '@alq/shared';
import {
  ManualAttendanceDialog,
  type ManualAttendanceTarget,
} from '@/components/attendance/manual-attendance-dialog';
import {
  OfflineManualDialog,
  type OfflineManualTarget,
} from '@/components/offline/offline-manual-dialog';
import {
  OfflinePaymentDialog,
  type OfflinePaymentTarget,
} from '@/components/offline/offline-payment-dialog';
import type { ScanOutcome } from '@/lib/attendance/scan-outcome';
import type { RosterRecord } from '@/lib/offline/db';

export interface ScannerDialogState {
  manual: ManualAttendanceTarget | null;
  offlineManual: OfflineManualTarget | null;
  offlinePayment: OfflinePaymentTarget | null;
}

export const NO_DIALOG: ScannerDialogState = {
  manual: null,
  offlineManual: null,
  offlinePayment: null,
};

/** "Registrar manualmente" of a no-class answer (online: API dialog; offline: phone copy). */
export function manualDialogOf(outcome: ScanOutcome, siteId: string): ScannerDialogState {
  if (outcome.kind === 'no-class') {
    return {
      ...NO_DIALOG,
      manual: {
        student: outcome.student,
        siteId,
        defaultGroupId: outcome.todaySlots[0]?.groupId,
        allowMakeup: outcome.makeupCredits > 0,
      },
    };
  }
  if (outcome.kind === 'offline' && outcome.result.kind === 'no-class') {
    return { ...NO_DIALOG, offlineManual: { student: outcome.result.student } };
  }
  return NO_DIALOG;
}

/**
 * Manual record (online / offline) and offline payment opened from the scanner. `onDone`
 * receives the confirmation text and whether the answer card must be cleared.
 */
export function ScannerDialogs({
  state,
  userId,
  site,
  roster,
  onClose,
  onDone,
}: {
  state: ScannerDialogState;
  userId: string;
  site: MeSite;
  roster: RosterRecord | null;
  onClose: () => void;
  onDone: (message: string, clearOutcome: boolean) => void;
}) {
  return (
    <>
      <ManualAttendanceDialog
        target={state.manual}
        onClose={onClose}
        onDone={(message) => onDone(message, true)}
      />
      <OfflinePaymentDialog
        target={state.offlinePayment}
        userId={userId}
        siteId={site.id}
        site={site}
        roster={roster}
        onClose={onClose}
        onDone={(message) => onDone(message, false)}
      />
      <OfflineManualDialog
        target={state.offlineManual}
        userId={userId}
        siteId={site.id}
        roster={roster}
        onClose={onClose}
        onDone={(message) => onDone(message, true)}
      />
    </>
  );
}
