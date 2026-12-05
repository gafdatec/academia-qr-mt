'use client';

import type {
  AttendanceCorrectionData,
  AttendanceDto,
  AttendanceManualData,
  AttendanceMethodName,
  AttendanceScanResultDto,
  AttendanceSessionDto,
  AttendanceStatusName,
  GroupDto,
  MakeupCreditDto,
  Page,
  StudentCalendarDto,
} from '@alq/shared';
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useActiveSite } from '@/lib/site/site-context';

export const ATTENDANCE_PAGE_SIZE = 25;
export const STUDENT_HISTORY_PAGE_SIZE = 10;
/** Enough for one site's catalogue (same as the enroll dialog). */
const GROUPS_PAGE_SIZE = 100;

export interface AttendanceListParams {
  date: string;
  groupId: string | 'ALL';
  status: AttendanceStatusName | 'ALL';
  method: AttendanceMethodName | 'ALL';
  page: number;
  /** F18 · rows per page (25 / 50 / 100); default ATTENDANCE_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /attendance` query string (B8 `AttendanceListQuerySchema`, one day). */
export function attendanceListPath(params: AttendanceListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? ATTENDANCE_PAGE_SIZE),
    date: params.date,
  });
  if (params.groupId !== 'ALL') query.set('groupId', params.groupId);
  if (params.status !== 'ALL') query.set('status', params.status);
  if (params.method !== 'ALL') query.set('method', params.method);
  return `/attendance?${query.toString()}`;
}

/** Records of one day at the active site (`x-site-id`; "all" = every site in scope). */
export function useAttendanceList(params: AttendanceListParams) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.attendance.list(siteId, params),
    queryFn: ({ signal }) =>
      apiFetch<Page<AttendanceDto>>(attendanceListPath(params), {
        signal,
        siteId: siteId ?? undefined,
      }),
    placeholderData: keepPreviousData,
  });
}

/** Active groups of the active site, for the filters and the roll-call picker. */
export function useActiveGroups() {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.groups.active(siteId),
    queryFn: ({ signal }) =>
      apiFetch<Page<GroupDto>>(`/groups?page=1&pageSize=${GROUPS_PAGE_SIZE}&status=ACTIVE`, {
        signal,
        siteId: siteId ?? undefined,
      }),
  });
}

/** Roll call of a group on a day. No `x-site-id`: the API scopes the group by role (404). */
export function useAttendanceSession(groupId: string | null, date: string) {
  return useQuery({
    queryKey: queryKeys.attendance.session(groupId ?? '', date),
    queryFn: ({ signal }) =>
      apiFetch<AttendanceSessionDto>(
        `/attendance/session?${new URLSearchParams({ groupId: groupId ?? '', date })}`,
        { signal },
      ),
    enabled: groupId !== null,
  });
}

const studentPath = (id: string, suffix: string) => `/students/${encodeURIComponent(id)}${suffix}`;

/** A student's history (last 93 days by default), newest first. */
export function useStudentAttendance(studentId: string, page: number) {
  return useQuery({
    queryKey: queryKeys.attendance.student(studentId, page),
    queryFn: ({ signal }) =>
      apiFetch<Page<AttendanceDto>>(
        studentPath(studentId, `/attendance?page=${page}&pageSize=${STUDENT_HISTORY_PAGE_SIZE}`),
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
}

/** Makeup credits of a student (B10), for a makeup class recorded by hand. */
export function useMakeupCredits(studentId: string | null) {
  return useQuery({
    queryKey: queryKeys.attendance.makeupCredits(studentId ?? ''),
    queryFn: ({ signal }) =>
      apiFetch<MakeupCreditDto[]>(studentPath(studentId ?? '', '/makeup-credits'), { signal }),
    enabled: studentId !== null,
  });
}

/**
 * F35 · a student's month (B35 `GET /students/:id/calendar`): one entry per class, the month's
 * summary and the makeup classes. The previous month stays on screen while the next one loads.
 */
export function useStudentCalendar(studentId: string, month: string) {
  return useQuery({
    queryKey: queryKeys.attendance.calendar(studentId, month),
    queryFn: ({ signal }) =>
      apiFetch<StudentCalendarDto>(
        studentPath(studentId, `/calendar?month=${encodeURIComponent(month)}`),
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
}

/** Any attendance write changes lists, roll calls, histories and credits. */
export function refreshAttendance(client: QueryClient): Promise<unknown> {
  return client.invalidateQueries({ queryKey: queryKeys.attendance.all });
}

/**
 * QR check-in at the scanner's site (`x-site-id` is REQUIRED by the API). The caller keeps the
 * `clientRef` of a reading so a retry after a network error can never record twice.
 */
export function useScanQr() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      siteId,
      qr,
      clientRef,
      deviceId,
    }: {
      siteId: string;
      qr: string;
      clientRef: string;
      /** F7: the registered device of this phone (the API refuses revoked ones). */
      deviceId?: string | null;
    }) =>
      apiFetch<AttendanceScanResultDto>('/attendance/scan', {
        method: 'POST',
        body: deviceId ? { qr, clientRef, deviceId } : { qr, clientRef },
        siteId,
      }),
    onSuccess: () => refreshAttendance(client),
  });
}

/** Manual record (reason mandatory, audited). No `x-site-id`: the student's site applies. */
export function useCreateAttendance() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: AttendanceManualData) =>
      apiFetch<AttendanceDto>('/attendance', { method: 'POST', body: input }),
    onSuccess: () => refreshAttendance(client),
  });
}

/** Correction of a record (status and/or note; the reason is audited). */
export function useCorrectAttendance() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AttendanceCorrectionData }) =>
      apiFetch<AttendanceDto>(`/attendance/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: () => refreshAttendance(client),
  });
}
