'use client';

import { CloudOff, RefreshCw, ShieldAlert } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import {
  ManualAttendanceDialog,
  type ManualAttendanceTarget,
} from '@/components/attendance/manual-attendance-dialog';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import { formatDateTime } from '@/lib/format';
import type { QueuedCommand } from '@/lib/offline/db';
import { summaryText } from '@/lib/offline/labels';
import { useOffline } from '@/lib/offline/offline-context';
import { discardCommand } from '@/lib/offline/queue';
import type { SyncReport } from '@/lib/offline/sync';
import { useCommands } from '@/lib/offline/use-commands';
import { CommandRow } from './command-row';

/** One line about the last attempt (pure). */
export function reportText(
  report: SyncReport | null,
): { tone: 'info' | 'error' | 'success'; text: string } | null {
  if (!report) return null;
  switch (report.kind) {
    case 'done':
      return { tone: 'success', text: `Última sincronización: ${summaryText(report.summary)}.` };
    case 'offline':
      return { tone: 'info', text: 'Sin conexión: se volverá a intentar cuando regrese.' };
    case 'revoked':
      return {
        tone: 'error',
        text: 'Este celular fue bloqueado: el servidor ya no acepta sus lecturas.',
      };
    case 'signed-out':
      return {
        tone: 'error',
        text: 'Tu sesión terminó: ingresa de nuevo con tu cuenta para enviar las lecturas.',
      };
    case 'error':
      return { tone: 'error', text: errorMessage(report.error) };
    default:
      return null;
  }
}

/** `/admin/sincronizacion`: the queue of this phone (§7.6), its conflicts and rejections. */
export function SyncScreen() {
  const me = useSession();
  const offline = useOffline();
  const { commands, loaded } = useCommands(me.id);
  const [manual, setManual] = useState<{
    target: ManualAttendanceTarget;
    clientRef: string;
  } | null>(null);
  const [discarding, setDiscarding] = useState<QueuedCommand | null>(null);

  if (!offline.enabled) {
    return (
      <div className="mx-auto max-w-lg space-y-3 rounded-xl border border-line bg-surface p-8 text-center">
        <ShieldAlert aria-hidden="true" className="mx-auto size-10 text-accent" />
        <h1 className="text-xl font-bold text-heading">Sin acceso</h1>
        <p className="text-muted">
          Tu rol no toma asistencia, así que no tiene lecturas por enviar.
        </p>
      </div>
    );
  }

  const canSend = offline.online && offline.source === 'server';
  const siteName = (id: string) => me.sites.find((s) => s.id === id)?.name ?? 'Otro local';
  const by = (state: QueuedCommand['state']) => commands.filter((c) => c.state === state);
  const pending = by('pending');
  const conflicts = by('conflict');
  const rejected = by('rejected');
  const synced = by('synced').reverse();
  const report = reportText(offline.lastReport);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading">Sincronización</h1>
          <p className="text-muted">
            Lecturas y cobros tomados en este celular. Se envían solos cuando hay conexión.
          </p>
        </div>
        <Button
          disabled={!canSend || offline.syncing || offline.deviceRevoked || pending.length === 0}
          onClick={() => void offline.requestSync()}
        >
          {offline.syncing ? <Spinner /> : <RefreshCw aria-hidden="true" />}
          Sincronizar ahora
        </Button>
      </header>

      {!canSend ? (
        <Alert tone="info">
          <p className="flex items-center gap-2">
            <CloudOff aria-hidden="true" className="size-4" /> Sin conexión.
          </p>
        </Alert>
      ) : null}
      {offline.deviceRevoked ? (
        <Alert tone="error">
          Un administrador bloqueó este celular. Las lecturas pendientes no se pueden enviar:
          regístralas desde otro equipo o descártalas.
        </Alert>
      ) : null}
      {report ? <Alert tone={report.tone}>{report.text}</Alert> : null}
      {offline.lastSyncAt ? (
        <p className="text-sm text-muted">
          Última revisión: {formatDateTime(new Date(offline.lastSyncAt).toISOString())}
        </p>
      ) : null}

      {!loaded ? <Spinner label="Cargando lecturas" /> : null}

      <Section title="Por enviar" count={pending.length} empty="No hay lecturas pendientes.">
        {pending.map((c) => (
          <CommandRow
            key={c.clientRef}
            command={c}
            siteName={siteName(c.siteId)}
            onDiscard={offline.deviceRevoked ? () => setDiscarding(c) : undefined}
          />
        ))}
      </Section>

      <Section
        title="Conflictos"
        count={conflicts.length}
        empty="Sin conflictos."
        hint="El servidor no las registró porque los datos cambiaron. Decide: registro manual o descartar."
      >
        {conflicts.map((c) => (
          <CommandRow
            key={c.clientRef}
            command={c}
            siteName={siteName(c.siteId)}
            onDiscard={() => setDiscarding(c)}
            onManual={
              canSend && c.local.student && c.type !== 'PAYMENT'
                ? () =>
                    setManual({
                      clientRef: c.clientRef,
                      target: {
                        student: c.local.student ?? { id: '', firstName: '', lastName: '' },
                        siteId: c.siteId,
                        date: c.local.sessionDate,
                        defaultGroupId: c.local.groupId ?? undefined,
                      },
                    })
                : undefined
            }
          />
        ))}
      </Section>

      {rejected.length > 0 ? (
        <Section title="Rechazadas" count={rejected.length} empty="" hint="Nunca se registrarán.">
          {rejected.map((c) => (
            <CommandRow
              key={c.clientRef}
              command={c}
              siteName={siteName(c.siteId)}
              onDiscard={() => setDiscarding(c)}
            />
          ))}
        </Section>
      ) : null}

      <Section
        title="Enviadas (últimos 3 días)"
        count={synced.length}
        empty="Todavía no se envió nada desde este celular."
      >
        {synced.slice(0, 50).map((c) => (
          <CommandRow
            key={c.clientRef}
            command={c}
            siteName={siteName(c.siteId)}
            onReceipt={canSend}
          />
        ))}
      </Section>

      <ManualAttendanceDialog
        target={manual?.target ?? null}
        onClose={() => setManual(null)}
        onDone={() => {
          if (manual) void discardCommand(me.id, manual.clientRef);
          setManual(null);
        }}
      />
      <ConfirmDialog
        open={discarding !== null}
        onOpenChange={(open) => {
          if (!open) setDiscarding(null);
        }}
        title={discarding?.type === 'PAYMENT' ? 'Descartar cobro' : 'Descartar lectura'}
        confirmLabel="Descartar"
        danger
        pending={false}
        error={null}
        onConfirm={() => {
          if (discarding) void discardCommand(me.id, discarding.clientRef);
          setDiscarding(null);
        }}
      >
        <p>
          {discarding?.type === 'PAYMENT'
            ? 'El cobro se borrará de este celular y no se registrará: si recibiste el dinero, regístralo otra vez con conexión. Esta acción no se puede deshacer.'
            : 'Se borrará de este celular y no se registrará. Esta acción no se puede deshacer.'}
        </p>
      </ConfirmDialog>
    </div>
  );
}

function Section({
  title,
  count,
  empty,
  hint,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold text-heading">
        {title} <span className="text-muted tabular-nums">({count})</span>
      </h2>
      {hint && count > 0 ? <p className="text-sm text-muted">{hint}</p> : null}
      {count === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {children}
        </ul>
      )}
    </section>
  );
}
