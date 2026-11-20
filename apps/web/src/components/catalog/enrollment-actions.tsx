'use client';

import type { EnrollmentDto } from '@alq/shared';
import {
  Bandage,
  CirclePause,
  CirclePlay,
  CircleStop,
  EllipsisVertical,
  Wallet,
} from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { menuItemClass } from '@/components/ui/menu';
import { useUpdateEnrollment } from '@/lib/catalog/enrollments-api';
import { EnrollmentEndDialog } from './enrollment-end-dialog';
import { EnrollmentPlanDialog } from './enrollment-plan-dialog';
import { LeaveDialog } from './leave-dialog';

export type EnrollmentActionKind = 'plan' | 'pause' | 'resume' | 'leave' | 'end';
export interface EnrollmentAction {
  kind: EnrollmentActionKind;
  enrollment: EnrollmentDto;
}

/**
 * What the API accepts on an enrollment (B7): ENDED is terminal; ACTIVE ↔ PAUSED. F15: only an
 * ACTIVE enrollment takes a leave (descanso, B13).
 */
export function enrollmentActions(e: Pick<EnrollmentDto, 'status'>): EnrollmentActionKind[] {
  if (e.status === 'ENDED') return [];
  return e.status === 'ACTIVE' ? ['plan', 'pause', 'leave', 'end'] : ['plan', 'resume', 'end'];
}

const LABELS = {
  plan: { label: 'Cambiar plan o descuento', Icon: Wallet },
  pause: { label: 'Pausar', Icon: CirclePause },
  resume: { label: 'Reanudar', Icon: CirclePlay },
  leave: { label: 'Registrar descanso', Icon: Bandage },
  end: { label: 'Finalizar matrícula', Icon: CircleStop },
} as const;

const itemClass = menuItemClass;

export function EnrollmentMenu({
  enrollment,
  label,
  onAction,
}: {
  enrollment: EnrollmentDto;
  /** Accessible name of the trigger, e.g. "Acciones para la matrícula en Sub-10". */
  label: string;
  onAction: (action: EnrollmentAction) => void;
}) {
  const kinds = enrollmentActions(enrollment);
  if (kinds.length === 0) return null;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={label}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-line text-heading hover:bg-accent-soft"
      >
        <EllipsisVertical aria-hidden="true" className="size-5" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-xl"
        >
          {kinds.map((kind) => {
            const { label: text, Icon } = LABELS[kind];
            return (
              <DropdownMenu.Item
                key={kind}
                className={itemClass}
                onSelect={() => onAction({ kind, enrollment })}
              >
                <Icon aria-hidden="true" />
                {text}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Dialogs of the enrollment actions (one open at a time). */
export function EnrollmentActionDialogs({
  action,
  onClose,
  onDone,
}: {
  action: EnrollmentAction | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const update = useUpdateEnrollment();
  const toggle = action && (action.kind === 'pause' || action.kind === 'resume') ? action : null;
  const resume = toggle?.kind === 'resume';
  const e = toggle?.enrollment;

  const close = () => {
    update.reset();
    onClose();
  };
  const confirm = () => {
    if (!toggle) return;
    update.mutate(
      { id: toggle.enrollment.id, input: { status: resume ? 'ACTIVE' : 'PAUSED' } },
      {
        onSuccess: () =>
          onDone(
            resume
              ? `Se reanudó la matrícula de ${toggle.enrollment.student.firstName} en ${toggle.enrollment.group.name}.`
              : `Se pausó la matrícula de ${toggle.enrollment.student.firstName} en ${toggle.enrollment.group.name}.`,
          ),
      },
    );
  };

  return (
    <>
      <EnrollmentPlanDialog
        enrollment={action?.kind === 'plan' ? action.enrollment : null}
        onClose={onClose}
        onDone={onDone}
      />
      <EnrollmentEndDialog
        enrollment={action?.kind === 'end' ? action.enrollment : null}
        onClose={onClose}
        onDone={onDone}
      />
      <LeaveDialog
        enrollment={action?.kind === 'leave' ? action.enrollment : null}
        onClose={onClose}
        onDone={onDone}
      />
      <ConfirmDialog
        open={toggle !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={resume ? 'Reanudar matrícula' : 'Pausar matrícula'}
        confirmLabel={resume ? 'Reanudar' : 'Pausar'}
        pending={update.isPending}
        error={update.error}
        onConfirm={confirm}
      >
        {e ? (
          resume ? (
            <p>
              {e.student.firstName} vuelve a {e.group.name}: se le toma asistencia y se reanudan sus
              cuotas. Si se perdió algún período mientras estaba pausada, el nuevo ciclo empieza
              hoy.
            </p>
          ) : (
            <p>
              {e.student.firstName} conserva su cupo en {e.group.name}, pero no tiene clase ni se le
              emiten cuotas nuevas mientras esté pausada.
            </p>
          )
        ) : null}
      </ConfirmDialog>
    </>
  );
}
