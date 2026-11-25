'use client';

import { type AttendanceDto, can, type StudentDto } from '@alq/shared';
import { CalendarCheck } from 'lucide-react';
import { useState } from 'react';
import { CorrectionDialog, type CorrectionTarget } from '@/components/attendance/correction-dialog';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { STUDENT_HISTORY_PAGE_SIZE, useStudentAttendance } from '@/lib/attendance/attendance-api';
import { useSession } from '@/lib/auth/session-context';
import { fullName } from '@/lib/people/labels';
import { AttendanceRow } from '../../asistencia/attendance-row';

/** Attendance history of the last 3 months (B8 `GET /students/:id/attendance`). */
export function StudentAttendance({
  student,
  onDone,
}: {
  student: StudentDto;
  onDone: (message: string) => void;
}) {
  const me = useSession();
  const canWrite = can(me.role, 'attendance', 'write') && student.deletedAt === null;
  const [page, setPage] = useState(1);
  const [correcting, setCorrecting] = useState<CorrectionTarget | null>(null);
  const history = useStudentAttendance(student.id, page);
  const onCorrect = (row: AttendanceDto) =>
    setCorrecting({
      id: row.id,
      status: row.status,
      studentName: fullName(student),
      groupName: row.group.name,
      sessionDate: row.sessionDate,
    });

  return (
    <section data-tour="student-attendance" className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-bold text-heading">
        <CalendarCheck aria-hidden="true" className="size-5" />
        Asistencias (últimos 3 meses)
      </h2>
      {history.isPending ? (
        <Spinner label="Cargando asistencias" />
      ) : history.isError ? (
        <Alert tone="error">
          <p>{errorMessage(history.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => history.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : history.data.items.length === 0 ? (
        <p className="text-sm text-muted">Todavía no tiene asistencias registradas.</p>
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {history.data.items.map((row) => (
              <li key={row.id}>
                <AttendanceRow
                  row={row}
                  showStudent={false}
                  showDate
                  onCorrect={canWrite ? onCorrect : undefined}
                />
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={STUDENT_HISTORY_PAGE_SIZE}
            total={history.data.total}
            onPageChange={setPage}
          />
        </>
      )}
      {canWrite ? (
        <CorrectionDialog
          target={correcting}
          onClose={() => setCorrecting(null)}
          onDone={(message) => {
            setCorrecting(null);
            onDone(message);
          }}
        />
      ) : null}
    </section>
  );
}
