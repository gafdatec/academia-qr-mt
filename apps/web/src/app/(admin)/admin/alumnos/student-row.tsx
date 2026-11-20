import type { StudentSummaryDto } from '@alq/shared';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { PersonAvatar } from '@/components/people/person-avatar';
import { Badge } from '@/components/ui/badge';
import {
  ageOn,
  DOCUMENT_TYPE_SHORT,
  formatAge,
  formatCalendarDate,
  fullName,
  STUDENT_STATUS_LABELS,
  STUDENT_STATUS_TONES,
} from '@/lib/people/labels';
import { studentRecordHref } from '@/lib/people/record-links';

export function StudentStatusBadges({
  student,
}: {
  student: Pick<StudentSummaryDto, 'status' | 'deletedAt'>;
}) {
  if (student.deletedAt) return <Badge tone="danger">Eliminado</Badge>;
  return (
    <Badge tone={STUDENT_STATUS_TONES[student.status]}>
      {STUDENT_STATUS_LABELS[student.status]}
    </Badge>
  );
}

/** One student in the list; the whole row opens the record. */
export function StudentRow({
  student,
  today,
  showSite,
}: {
  student: StudentSummaryDto;
  today: string;
  showSite: boolean;
}) {
  return (
    <Link
      href={studentRecordHref(student.id)}
      className="flex items-center gap-3 p-4 hover:bg-accent-soft/50 focus-visible:bg-accent-soft/50 focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <PersonAvatar person={student} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold break-words text-heading">{fullName(student)}</span>
          <StudentStatusBadges student={student} />
          {showSite ? (
            <Badge tone="neutral" title={student.site.name}>
              {student.site.code}
            </Badge>
          ) : null}
        </p>
        <p className="text-sm text-muted">
          {DOCUMENT_TYPE_SHORT[student.documentType]} {student.documentNumber} ·{' '}
          {formatAge(ageOn(student.birthDate, today))} · inscrito el{' '}
          {formatCalendarDate(student.enrollmentDate)}
        </p>
      </div>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
    </Link>
  );
}
