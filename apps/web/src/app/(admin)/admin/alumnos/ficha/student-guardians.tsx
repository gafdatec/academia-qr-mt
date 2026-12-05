'use client';

import { MAX_GUARDIANS_PER_STUDENT, type StudentDto, type StudentGuardianDto } from '@alq/shared';
import {
  BellOff,
  EllipsisVertical,
  ImageOff,
  Mail,
  Pencil,
  Phone,
  Star,
  Unlink,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { menuItemClass } from '@/components/ui/menu';
import { fullName, RELATIONSHIP_LABELS } from '@/lib/people/labels';
import { guardianRecordHref } from '@/lib/people/record-links';
import { GuardianLinkDialogs, type LinkAction, type LinkActionKind } from './guardian-link-dialogs';

const itemClass = menuItemClass;

/** Actions the API accepts for a link (B6: promote only, never demote; keep ≥ 1 guardian). */
export function linkActions(link: StudentGuardianDto, total: number): LinkActionKind[] {
  const actions: LinkActionKind[] = ['edit'];
  if (!link.isPrimary) actions.push('promote');
  if (total > 1) actions.push('remove');
  return actions;
}

const LABELS = {
  edit: { label: 'Editar vínculo', Icon: Pencil },
  promote: { label: 'Hacer principal', Icon: Star },
  remove: { label: 'Quitar de este alumno', Icon: Unlink },
} as const;

function GuardianLinkRow({
  link,
  actions,
  onAction,
}: {
  link: StudentGuardianDto;
  actions: LinkActionKind[];
  onAction: (action: LinkAction) => void;
}) {
  const name = fullName(link);
  return (
    <div className="flex gap-3 py-2">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <Link
            href={guardianRecordHref(link.guardianId)}
            className="font-semibold break-words text-heading underline-offset-4 hover:underline"
          >
            {name}
          </Link>
          <span className="text-sm text-muted">{RELATIONSHIP_LABELS[link.relationship]}</span>
          {link.isPrimary ? <Badge>Principal</Badge> : null}
          {link.receivesNotifications ? null : (
            <Badge tone="muted">
              <BellOff aria-hidden="true" />
              Sin avisos
            </Badge>
          )}
          {link.imageConsent ? null : (
            <Badge tone="muted">
              <ImageOff aria-hidden="true" />
              Sin permiso de foto
            </Badge>
          )}
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {link.phone ? (
            <a
              href={`tel:${link.phone}`}
              className="inline-flex min-h-6 items-center gap-1 text-accent pointer-coarse:min-h-11"
            >
              <Phone aria-hidden="true" className="size-3.5" />
              {link.phone}
            </a>
          ) : null}
          {link.email ? (
            <a
              href={`mailto:${link.email}`}
              className="inline-flex min-h-6 items-center gap-1 break-all text-accent pointer-coarse:min-h-11"
            >
              <Mail aria-hidden="true" className="size-3.5" />
              {link.email}
            </a>
          ) : null}
        </p>
      </div>
      {actions.length > 0 ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            aria-label={`Acciones para ${name}`}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-line text-heading hover:bg-accent-soft"
          >
            <EllipsisVertical aria-hidden="true" className="size-5" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={6}
              className="z-50 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-xl"
            >
              {actions.map((kind) => {
                const { label, Icon } = LABELS[kind];
                return (
                  <DropdownMenu.Item
                    key={kind}
                    className={itemClass}
                    onSelect={() => onAction({ kind, link })}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                  </DropdownMenu.Item>
                );
              })}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : null}
    </div>
  );
}

/**
 * Guardians of a student; contact data is staff-only (the API fills it only for staff).
 * F35: a mini card of the record's header.
 */
export function StudentGuardians({
  student,
  canWrite,
  onDone,
}: {
  student: StudentDto;
  canWrite: boolean;
  onDone: (message: string) => void;
}) {
  const [action, setAction] = useState<LinkAction | null>(null);
  const total = student.guardians.length;
  const full = total >= MAX_GUARDIANS_PER_STUDENT;
  return (
    <section
      data-tour="student-guardians"
      aria-labelledby="student-guardians"
      className="space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="student-guardians" className="text-base font-bold text-heading">
          Apoderados
        </h2>
        {canWrite ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={full}
            title={full ? `Máximo ${MAX_GUARDIANS_PER_STUDENT} apoderados` : undefined}
            onClick={() => setAction({ kind: 'add' })}
          >
            <UserPlus aria-hidden="true" />
            Agregar apoderado
          </Button>
        ) : null}
      </div>
      <ul className="divide-y divide-line">
        {student.guardians.map((link) => (
          <li key={link.guardianId}>
            <GuardianLinkRow
              link={link}
              actions={canWrite ? linkActions(link, total) : []}
              onAction={setAction}
            />
          </li>
        ))}
      </ul>
      <GuardianLinkDialogs
        student={student}
        action={action}
        onClose={() => setAction(null)}
        onDone={(message) => {
          setAction(null);
          onDone(message);
        }}
      />
    </section>
  );
}
