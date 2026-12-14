import type { AttendanceListParams } from './attendance/attendance-api';
import type { AuditListParams } from './audit/audit-api';
import type { ChargesListParams, PaymentsListParams } from './billing/billing-api';
import type { CancellationsListParams } from './billing/cancellations-api';
import type { EnrollmentsListParams } from './catalog/enrollments-api';
import type { FeePlansListParams } from './catalog/fee-plans-api';
import type { GroupsListParams } from './catalog/groups-api';
import type { DevicesListParams } from './devices/devices-api';
import type { EmailOutboxListParams } from './email-outbox/email-outbox-api';
import type { GuardiansListParams } from './people/guardians-api';
import type { StudentsListParams } from './people/students-api';
import type { RetentionListParams } from './retention/retention-api';
import type { SiteSelection } from './site/site-selection';
import type { SitesListParams } from './sites/sites-api';
import type { UsersListParams } from './users/users-api';

/**
 * Central TanStack Query keys (one place to invalidate from). Site-scoped data keys by site.
 * Sites and users are administration data: they never travel with `x-site-id`.
 * Students and guardians: lists by active site; records and their changes without the header.
 */
export const queryKeys = {
  me: ['me'] as const,
  /** F34: one entry per site scope, Lima date and period (`today|7d|30d|12m`). */
  dashboard: (siteId: SiteSelection, date: string, period: string) =>
    ['dashboard', siteId, date, period] as const,
  search: (siteId: SiteSelection, params: { q: string; kind: string; status: string }) =>
    ['search', siteId, params] as const,
  /** In-app notices (B11, F10): `scope` = `admin:<siteId|all>` or `portal`. */
  notifications: {
    all: ['notifications'] as const,
    unread: (scope: string) => ['notifications', 'unread', scope] as const,
    list: (scope: string, filter: 'all' | 'unread', page: number, pageSize: number) =>
      ['notifications', 'list', scope, filter, page, pageSize] as const,
  },
  /** Email support view (B11 `/email-outbox`, SYSTEM_ADMIN): administration data, no site header. */
  emailOutbox: {
    all: ['email-outbox'] as const,
    list: (params: EmailOutboxListParams) => ['email-outbox', 'list', params] as const,
    stats: ['email-outbox', 'stats'] as const,
  },
  sites: {
    all: ['sites'] as const,
    list: (params: SitesListParams) => ['sites', 'list', params] as const,
    options: ['sites', 'options'] as const,
  },
  users: {
    all: ['users'] as const,
    list: (params: UsersListParams) => ['users', 'list', params] as const,
  },
  /** Lists key by the active site; a record (by id) does not: the API scopes it by role. */
  students: {
    all: ['students'] as const,
    list: (siteId: SiteSelection, params: StudentsListParams) =>
      ['students', 'list', siteId, params] as const,
    detail: (id: string) => ['students', 'detail', id] as const,
    photo: (id: string) => ['students', 'photo', id] as const,
    /** F15: uniform deliveries (B13); families read the same key (it starts with `students`). */
    uniform: (id: string) => ['students', 'uniform', id] as const,
    uniforms: ['students', 'uniform'] as const,
  },
  guardians: {
    all: ['guardians'] as const,
    list: (siteId: SiteSelection, params: GuardiansListParams) =>
      ['guardians', 'list', siteId, params] as const,
    detail: (id: string) => ['guardians', 'detail', id] as const,
    /** F17: how many guardians of the active site still lack the data consent (B15 load). */
    pendingConsent: (siteId: SiteSelection) => ['guardians', 'pending-consent', siteId] as const,
  },
  /** F17 · bulk loads (B15, SYSTEM_ADMIN): administration data, no site header. */
  imports: {
    all: ['imports'] as const,
    list: (page: number, pageSize: number) => ['imports', 'list', page, pageSize] as const,
    detail: (id: string) => ['imports', 'detail', id] as const,
  },
  /**
   * Groups and fee plans: lists by the active site; `options` by the record's own site (the
   * enroll dialog of a student of another site); a group record without the header.
   */
  groups: {
    all: ['groups'] as const,
    list: (siteId: SiteSelection, params: GroupsListParams) =>
      ['groups', 'list', siteId, params] as const,
    options: (siteId: string) => ['groups', 'options', siteId] as const,
    /** Active groups of the active site ("all" = every site in scope): roll-call picker. */
    active: (siteId: SiteSelection) => ['groups', 'active', siteId] as const,
    /** F16: count of active groups without a coach (dashboard notice). */
    withoutCoach: (siteId: SiteSelection) => ['groups', 'without-coach', siteId] as const,
    detail: (id: string) => ['groups', 'detail', id] as const,
  },
  feePlans: {
    all: ['fee-plans'] as const,
    list: (siteId: SiteSelection, params: FeePlansListParams) =>
      ['fee-plans', 'list', siteId, params] as const,
    options: (siteId: string) => ['fee-plans', 'options', siteId] as const,
  },
  /** Enrollments of a student or a group (never by site) and the student's weekly schedule. */
  enrollments: {
    all: ['enrollments'] as const,
    list: (params: EnrollmentsListParams) => ['enrollments', 'list', params] as const,
    schedule: (studentId: string) => ['enrollments', 'schedule', studentId] as const,
    /** F15: leaves (descansos) of one enrollment. */
    leaves: (enrollmentId: string) => ['enrollments', 'leaves', enrollmentId] as const,
  },
  /**
   * F6: the list keys by the active site; the roll call (by group), a student's history and
   * credits go without the header (the API scopes them by role). A student's QR is never cached
   * (`gcTime: 0`); the public key is the same for everyone.
   */
  attendance: {
    all: ['attendance'] as const,
    list: (siteId: SiteSelection, params: AttendanceListParams) =>
      ['attendance', 'list', siteId, params] as const,
    session: (groupId: string, date: string) => ['attendance', 'session', groupId, date] as const,
    student: (studentId: string, page: number) =>
      ['attendance', 'student', studentId, page] as const,
    makeupCredits: (studentId: string) => ['attendance', 'makeup-credits', studentId] as const,
    /** F35: the student's month (B35); under `attendance` so any attendance write refreshes it. */
    calendar: (studentId: string, month: string) =>
      ['attendance', 'calendar', studentId, month] as const,
  },
  /**
   * F8: lists key by the active site; a payment (receipt) and a student account do not (the API
   * scopes them by role). Any money write invalidates `billing.all`.
   */
  billing: {
    all: ['billing'] as const,
    charges: (siteId: SiteSelection, params: ChargesListParams) =>
      ['billing', 'charges', siteId, params] as const,
    payments: (siteId: SiteSelection, params: PaymentsListParams) =>
      ['billing', 'payments', siteId, params] as const,
    payment: (id: string) => ['billing', 'payment', id] as const,
    charge: (id: string) => ['billing', 'charge', id] as const,
    account: (studentId: string) => ['billing', 'account', studentId] as const,
    /** F39: debtors with their WhatsApp reminder counters (any money write refreshes them). */
    debtors: (siteId: SiteSelection, page: number, pageSize: number) =>
      ['billing', 'debtors', siteId, page, pageSize] as const,
    /** F39: WhatsApp message of a student for one guardian (never kept: amounts change). */
    whatsapp: (studentId: string, guardianId: string | null) =>
      ['billing', 'whatsapp', studentId, guardianId] as const,
  },
  /** F39: the academy's WhatsApp reminder template (B37, singleton). */
  whatsappSettings: ['whatsapp-settings'] as const,
  /** F16: debt reminders by email (B13); the preview is per site and never cached. */
  debtReminders: {
    all: ['debt-reminders'] as const,
    preview: (siteId: string) => ['debt-reminders', 'preview', siteId] as const,
  },
  /** F8: classes cancelled by the academy (list by the active site). */
  cancellations: {
    all: ['cancellations'] as const,
    list: (siteId: SiteSelection, params: CancellationsListParams) =>
      ['cancellations', 'list', siteId, params] as const,
  },
  /**
   * F11: report downloads are never cached (each click is an audited export); only the groups
   * of the filters are, by active site. The audit log is administration data (no site header).
   */
  reports: {
    groups: (siteId: SiteSelection) => ['groups', 'report-options', siteId] as const,
  },
  audit: {
    all: ['audit-logs'] as const,
    list: (params: AuditListParams) => ['audit-logs', 'list', params] as const,
  },
  /** F7: phones that work offline (admin data, never by `x-site-id`). */
  retention: {
    all: ['retention-upcoming'] as const,
    list: (params: RetentionListParams) => ['retention-upcoming', 'list', params] as const,
  },
  devices: {
    all: ['devices'] as const,
    list: (params: DevicesListParams) => ['devices', 'list', params] as const,
  },
  /**
   * F22 · plan, legal profile and legal documents (B17): administration data, no site header.
   * Any write invalidates `subscription.all`.
   */
  subscription: {
    all: ['subscription'] as const,
    status: ['subscription', 'status'] as const,
    detail: ['subscription', 'detail'] as const,
    profile: ['subscription', 'profile'] as const,
    preview: ['subscription', 'legal-preview'] as const,
    acceptances: ['subscription', 'legal-acceptances'] as const,
  },
  /** F25 · own onboarding progress (B23 `/onboarding/me`): per user, never with `x-site-id`. */
  onboarding: (userId: string) => ['onboarding', userId] as const,
  /** F23 · public legal pages (B18): no session, no `x-site-id`. */
  legal: {
    all: ['legal'] as const,
    versions: (doc: string) => ['legal', 'versions', doc] as const,
    document: (doc: string, version: string | null) =>
      ['legal', 'document', doc, version ?? 'current'] as const,
  },
  qr: {
    publicKey: ['qr', 'public-key'] as const,
    student: (studentId: string) => ['qr', 'student', studentId] as const,
    /** F9: the family's own QR (network first, copy on the phone without a connection). */
    family: (userId: string, studentId: string) => ['qr', 'family', userId, studentId] as const,
    saved: (userId: string) => ['qr', 'saved', userId] as const,
  },
  /**
   * F9 family portal: no `x-site-id` anywhere (the API scopes by ownership). Keys start with the
   * resource so the admin invalidations (`students.all`, `attendance.all`…) reach them too.
   */
  portal: {
    students: ['students', 'mine'] as const,
    month: (studentId: string, month: string) =>
      ['attendance', 'student-month', studentId, month] as const,
    profile: ['guardians', 'me'] as const,
  },
} as const;
