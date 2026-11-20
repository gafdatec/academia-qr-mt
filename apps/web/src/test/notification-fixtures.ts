import type { NotificationDto } from '@alq/shared';
import { SITE_A_ID, STUDENT_ID } from './fixtures';

/** In-app notices as the B11 API returns them. */
export function notification(over: Partial<NotificationDto> = {}): NotificationDto {
  return {
    id: '0190a000-0000-7000-8000-0000000000b1',
    type: 'ATTENDANCE_RECORDED',
    title: 'Asistencia registrada',
    body: 'Mateo Quispe registró asistencia en Sub-12 tarde – Lima Centro.',
    siteId: SITE_A_ID,
    data: { attendanceId: '0190a000-0000-7000-8000-0000000000b9', studentId: STUDENT_ID },
    readAt: null,
    createdAt: '2026-11-11T14:30:00.000Z',
    ...over,
  };
}

export const notificationPage = (
  items: NotificationDto[],
  unread: number,
  total = items.length,
) => ({
  items,
  total,
  unread,
  page: 1,
  pageSize: 20,
});
