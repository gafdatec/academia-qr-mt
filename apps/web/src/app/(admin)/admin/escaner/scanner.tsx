'use client';

import { can, type MeSite, type ParsedQr } from '@alq/shared';
import { useCallback, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { useScanQr } from '@/lib/attendance/attendance-api';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { readerProblem } from '@/lib/attendance/keyboard-wedge';
import { checkQrLocally } from '@/lib/attendance/local-check';
import { toPublicKey, useQrPublicKey } from '@/lib/attendance/qr-api';
import { scanAlarm } from '@/lib/attendance/scan-alarm';
import {
  localRejection,
  type ScanOutcome,
  scanFailed,
  scanSucceeded,
  shouldQueueOffline,
} from '@/lib/attendance/scan-outcome';
import { primeScannerAudio } from '@/lib/attendance/scanner-sound';
import { useSession } from '@/lib/auth/session-context';
import { captureScanOffline } from '@/lib/offline/capture';
import { useOffline, useSessionSource } from '@/lib/offline/offline-context';
import { useOnline } from '@/lib/offline/online';
import { useSiteRoster } from '@/lib/offline/use-site-roster';
import { fullName } from '@/lib/people/labels';
import { CameraView } from './camera-view';
import { EnrollmentAlarm } from './enrollment-alarm';
import { type RecentScan, RecentScans } from './recent-scans';
import { RosterStatus } from './roster-status';
import { ScanCounter, ScanFlash } from './scan-flash';
import { ScanResult } from './scan-result';
import {
  manualDialogOf,
  NO_DIALOG,
  type ScannerDialogState,
  ScannerDialogs,
} from './scanner-dialogs';
import { ScannerHeader } from './scanner-header';
import { useKeyboardScanner } from './use-keyboard-scanner';
import { useScanAnswers } from './use-scan-answers';

const RECENT_MAX = 8;

interface Reading {
  qr: string;
  parsed: ParsedQr;
  clientRef: string;
  capturedAt: Date;
}

/**
 * Hybrid scanner (F7): with a connection every reading goes to `POST /attendance/scan` (photo,
 * debt, no-class details). Without one, or when the request fails on the way, the SAME reading
 * (same clientRef) is judged from the site copy and queued for `POST /offline/sync`.
 */
export function Scanner({ site }: { site: MeSite }) {
  const me = useSession();
  const offline = useOffline();
  const browserOnline = useOnline();
  const source = useSessionSource();
  // With the phone's offline session the API would answer 401: work from the copy.
  const online = browserOnline && source === 'server';
  const copy = useSiteRoster(me.id, site.id, online);
  const video = useRef<HTMLVideoElement>(null);
  const key = useQrPublicKey(online);
  const scan = useScanQr();
  const [busy, setBusy] = useState(false);
  // F21: answer over the camera, sound, session counter and repeats of the same code.
  const answers = useScanAnswers();
  const { outcome, setOutcome, flash, answer, checkRepeat, closeFlash, blockedRead } = answers;
  const blockedRef = useRef(false);
  const [recent, setRecent] = useState<RecentScan[]>([]);
  const [dialogs, setDialogs] = useState<ScannerDialogState>(NO_DIALOG);
  const [notice, setNotice] = useState<string | null>(null);
  const pending = useRef<Reading | null>(null);
  // The camera loop may deliver a code before React re-renders with `busy`: guard with a ref.
  const working = useRef(false);
  const publicKey = key.data ?? toPublicKey(copy.roster?.qrKey) ?? null;
  const { requestSync } = offline;

  const finish = useCallback(() => {
    working.current = false;
    setBusy(false);
  }, []);

  const remember = useCallback((entry: RecentScan) => {
    setRecent((list) =>
      [entry, ...list.filter((r) => r.clientRef !== entry.clientRef)].slice(0, RECENT_MAX),
    );
  }, []);

  const keepOffline = useCallback(
    async (reading: Reading) => {
      const result = await captureScanOffline({
        userId: me.id,
        siteId: site.id,
        qrText: reading.qr,
        qr: reading.parsed,
        clientRef: reading.clientRef,
        capturedAt: reading.capturedAt,
      });
      const next: ScanOutcome = { kind: 'offline', result };
      const student = 'student' in result ? result.student : null;
      answer(next, reading.qr, reading.capturedAt.getTime(), student ? fullName(student) : null);
      if (result.kind === 'queue' && result.stored) {
        remember({
          clientRef: reading.clientRef,
          name: result.student ? fullName(result.student) : 'Alumno sin datos en la copia',
          status: result.status,
          at: reading.capturedAt.toISOString(),
          state: 'queued',
        });
      }
      finish();
    },
    [me.id, site.id, remember, finish, answer],
  );

  const send = useCallback(
    (reading: Reading) => {
      pending.current = reading;
      working.current = true;
      setBusy(true);
      if (!online || !navigator.onLine) {
        void keepOffline(reading);
        return;
      }
      scan.mutate(
        {
          siteId: site.id,
          qr: reading.qr,
          clientRef: reading.clientRef,
          deviceId: copy.deviceRevoked ? null : copy.deviceId,
        },
        {
          onSuccess: (result) => {
            const at = reading.capturedAt.getTime();
            answer(scanSucceeded(result), reading.qr, at, fullName(result.student));
            remember({
              clientRef: reading.clientRef,
              name: fullName(result.student),
              status: result.attendance.status,
              at: result.attendance.checkedInAt,
              state: result.result === 'ALREADY_RECORDED' ? 'again' : 'recorded',
            });
            finish();
            // A good answer means the API is back: send what was waiting.
            if (offline.counts.pending > 0) void requestSync();
          },
          onError: (error) => {
            if (shouldQueueOffline(error)) {
              void keepOffline(reading);
              return;
            }
            answer(scanFailed(error), reading.qr, reading.capturedAt.getTime());
            finish();
          },
        },
      );
    },
    [
      online,
      scan,
      site.id,
      copy.deviceId,
      copy.deviceRevoked,
      keepOffline,
      remember,
      finish,
      answer,
      offline.counts.pending,
      requestSync,
    ],
  );

  const read = useCallback(
    async (raw: string, from: 'camera' | 'reader') => {
      const text = raw.trim();
      const now = Date.now();
      if (working.current) return;
      if (checkRepeat(text, now) !== 'read') return;
      working.current = true;
      setNotice(null);
      setBusy(true);
      const check = await checkQrLocally(text, publicKey);
      if (!check.ok) {
        const reason = from === 'reader' ? readerProblem(check.reason, text) : check.reason;
        answer(localRejection(reason), text, now);
        finish();
        return;
      }
      // Every new reading gets a new clientRef; "Reintentar" and the queue reuse it.
      send({ qr: check.text, parsed: check.qr, clientRef: uuidv7(now), capturedAt: new Date(now) });
    },
    [publicKey, send, finish, answer, checkRepeat],
  );
  const onCode = useCallback((text: string) => read(text, 'camera'), [read]);

  useKeyboardScanner({
    onCode: (text) => {
      primeScannerAudio();
      void read(text, 'reader');
    },
    blocked: () => blockedRef.current,
    onBlocked: blockedRead,
  });

  const offlineMode = !online;
  const canCharge = can(me.role, 'billing', 'write');
  const alarm = scanAlarm(outcome);
  const dialogOpen = Object.values(dialogs).some((d) => d !== null);
  const openDialog = (next: ScannerDialogState) => {
    closeFlash();
    setDialogs(next);
  };
  blockedRef.current = Boolean(flash?.sticky) || alarm !== null || dialogOpen;
  return (
    // Browsers only play sound after a touch: every touch on the scanner wakes the audio.
    <div className="mx-auto max-w-2xl space-y-4" onPointerDown={primeScannerAudio}>
      <ScannerHeader
        site={site}
        offlineMode={offlineMode}
        soundOn={answers.soundOn}
        onToggleSound={answers.toggleSound}
        canCharge={canCharge}
        onManual={() => openDialog({ ...NO_DIALOG, offlineManual: {} })}
        onCharge={() => openDialog({ ...NO_DIALOG, offlinePayment: {} })}
      />

      <RosterStatus copy={copy} online={online} />
      {copy.deviceRevoked ? (
        <Alert tone="error">
          Este celular fue bloqueado por un administrador: las lecturas sin conexión no se podrán
          enviar.
        </Alert>
      ) : null}

      <CameraView
        video={video}
        paused={busy || flash !== null || alarm !== null || dialogOpen}
        onCode={onCode}
        onStart={primeScannerAudio}
        overlay={
          <>
            {flash ? (
              <ScanFlash flash={flash} waiting={answers.waiting} onClose={closeFlash} />
            ) : null}
            <ScanCounter count={answers.count} />
          </>
        }
      />
      <p data-tour="scanner-hint" className="text-center text-sm text-muted" aria-live="polite">
        {busy
          ? 'Registrando…'
          : offlineMode
            ? 'Sin conexión: las lecturas se guardan en este celular.'
            : 'Apunta la cámara al QR del alumno o usa el lector.'}
      </p>

      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <div aria-live="polite">
        {outcome && !alarm ? (
          <ScanResult
            outcome={outcome}
            retrying={busy}
            onCharge={
              canCharge
                ? (student) => openDialog({ ...NO_DIALOG, offlinePayment: { student } })
                : undefined
            }
            onRetry={() => {
              if (pending.current && !working.current) {
                closeFlash();
                send(pending.current);
              }
            }}
            onManual={() => openDialog(manualDialogOf(outcome, site.id))}
          />
        ) : null}
      </div>

      <RecentScans items={recent} />
      <EnrollmentAlarm alarm={alarm} onNext={answers.clearOutcome} />

      <ScannerDialogs
        state={dialogs}
        userId={me.id}
        site={site}
        roster={copy.roster}
        onClose={() => setDialogs(NO_DIALOG)}
        onDone={(message, clearOutcome) => {
          setDialogs(NO_DIALOG);
          if (clearOutcome) setOutcome(null);
          setNotice(message);
        }}
      />
    </div>
  );
}
