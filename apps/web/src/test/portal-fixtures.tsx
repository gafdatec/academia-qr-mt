import type { MeResponse, StudentScheduleDto } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SessionProvider } from '@/lib/auth/session-context';
import { attendance } from './attendance-fixtures';
import { account, credit } from './billing-fixtures';
import { ENROLLMENT_ID, GROUP_ID, PLAN_ID, slot } from './catalog-fixtures';
import { type ApiCall, fakeApi, json, page, problem } from './fake-api';
import { guardian, me, STUDENT_ID, student, studentSummary } from './fixtures';

/** F9 family portal: accounts, a fake API that answers like B6–B10 do to families, a renderer. */
export const PARENT = me({
  id: '0190a000-0000-7000-8000-0000000000aa',
  role: 'GUARDIAN',
  sites: [],
});
export const KID = me({ id: '0190a000-0000-7000-8000-0000000000ab', role: 'STUDENT', sites: [] });
export const SISTER_ID = '0190a000-0000-7000-8000-0000000000e2';
export const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';

const schedule = (fees: boolean): StudentScheduleDto => ({
  studentId: STUDENT_ID,
  items: [
    {
      enrollmentId: ENROLLMENT_ID,
      status: 'ACTIVE',
      startDate: '2026-03-15',
      group: { id: GROUP_ID, name: 'Sub-12 tarde', category: 'Sub-12', coachName: 'Luis Rojas' },
      schedules: [slot()],
      feePlan: fees
        ? {
            id: PLAN_ID,
            name: 'Mensualidad',
            amount: '170.00',
            currency: 'PEN',
            billingMode: 'ENROLLMENT_CYCLE',
          }
        : null,
      discountAmount: fees ? '20.00' : null,
      discountPercent: fees ? 0 : null,
      leave: null,
    },
  ],
});

/** The API as a family sees it; `role` decides the money answers like B10 does. */
export function familyApi(role: 'GUARDIAN' | 'STUDENT', students = [studentSummary()]) {
  let profile = guardian();
  return (call: ApiCall): Response => {
    const path = call.path.split('?')[0] ?? '';
    if (path === '/students') return json(page(students));
    const match = /^\/students\/([^/]+)(\/.*)?$/.exec(path);
    if (match) {
      const id = match[1] ?? '';
      const rest = match[2] ?? '';
      if (!students.some((s) => s.id === id)) return problem(404, 'STUDENT_NOT_FOUND');
      if (rest === '') return json(student({ id }));
      if (rest === '/qr') {
        return json({
          studentId: id,
          qrVersion: 4,
          rotatedAt: null,
          payload: 'ALQR1.a.4.b',
          svg: SVG,
        });
      }
      if (rest === '/schedule') return json({ ...schedule(role === 'GUARDIAN'), studentId: id });
      if (rest === '/attendance') return json(page([attendance({ sessionDate: '2026-11-09' })]));
      if (rest === '/makeup-credits') return json([credit()]);
      if (rest === '/billing') {
        return role === 'GUARDIAN' ? json(account({ studentId: id })) : problem(403, 'FORBIDDEN');
      }
    }
    if (path === '/guardians/me') {
      if (call.method === 'PATCH') {
        const { imageConsent, ...fields } = call.body as { imageConsent?: boolean };
        profile = {
          ...profile,
          ...fields,
          ...(imageConsent === false ? { imageConsentAt: null } : {}),
          updatedAt: '2026-11-11T15:00:00.000Z',
        };
      }
      return json(profile);
    }
    if (path === '/notifications/unread-count') return json({ unread: 0 });
    if (path === '/notifications') return json({ ...page([]), unread: 0 });
    return problem(404, 'NOT_FOUND');
  };
}

export function renderPortal(
  user: MeResponse,
  ui: ReactNode,
  handler: (call: ApiCall) => Response,
) {
  const calls = fakeApi(handler);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={user}>{ui}</SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}
