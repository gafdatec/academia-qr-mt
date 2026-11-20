# F10 — Web notifications and email support view (`apps/web`)

**Status: CLOSED (2026-11-11).** verify-f10 RESULT: PASS (73/73). Audit F10-B: RESULT: PASS (1 info accepted, no fix; triage in the project, tareas/F10-B-triage.md): the email support view shows the subject of each email (may hold a student first name and site) to SYSTEM_ADMIN only; address masked, payload never shown.

**Scope (ARQUITECTURA §15, decision 18):** wire the web to the B11 API, no API change, no new dependency. The notification demo data is gone (`lib/mocks/demo-notifications.ts`; `lib/mocks` keeps search and dashboard for B12) and the DTOs come from `@alq/shared` (`NotificationDto`, `NotificationPageDto`, `EmailOutboxItemDto`, `EmailStatsDto`).

**Routes:** `/admin/notificaciones` (staff, active site) · `/portal/notificaciones` (GUARDIAN/STUDENT) · `/admin/correos` (SYSTEM_ADMIN only; sidebar "Administración → Correos", permission `notifications.manage`; other roles see "Sin acceso" without any request). All static shells, never precached (they need the connection).

**Layout:** `lib/notifications/` — `types.ts` (aliases + `NotificationScope`: `{ area: 'admin', siteId }` or `{ area: 'portal' }`), `notifications-api.ts` (`useUnreadCount`, `useLatestNotifications`, `useNotificationsList`, `useMarkNotificationRead`, `useMarkAllNotificationsRead`), `links.ts` (`notificationHref`, `notificationsHref`), `scope.ts` (`useAdminNotificationScope`, `PORTAL_SCOPE`) · `components/notifications/notifications-list.tsx` (shared list) · `components/shell/notifications-bell.tsx` (`NotificationsBell` admin, `PortalNotificationsBell`) · `lib/email-outbox/` (`email-outbox-api.ts`: list/stats/retry hooks, `emailOutboxPath`, `canRetryEmail`; `labels.ts`) · `app/(admin)/admin/correos/` (`email-outbox-screen.tsx`, `email-stats.tsx`, `email-row.tsx`).

**Rules**
1. `x-site-id` only for the admin scope with one site selected ("Todos los locales" = no header; the API adds the notices without site). The portal never sends it (the API answers 403).
2. Bell: only `GET /notifications/unread-count` polls (every 60 s, visible tab, online; also on window focus). The latest 5 (`GET /notifications?page=1&pageSize=5`) are fetched only while the popover is open; the badge then uses that answer's `unread`.
3. Links (`notificationHref`): `data` ids are validated as UUIDs before building a URL. Admin: `PAYMENT_OVERDUE` with `data.summary` → `/admin/pagos`; `SYSTEM` with `data.deviceId` → `/admin/sincronizacion`; `data.studentId` → student record. Portal: `data.studentId` → `/portal/alumno?id=`. A linked notice is marked as read on click; the others have "Marcar como leída".
4. Mark one / all: `POST /notifications/:id/read`, `POST /notifications/read-all` (same scope header as the list); every notification query is invalidated afterwards (badge included).
5. No bell with the offline session (admin and portal); the list shows "Sin conexión" on a failed request while offline.
6. Mi perfil: the checkbox reads "Recibir comunicados de la academia por correo" — general announcements only (decision 17); the daily attendance email goes to the primary guardian regardless.
7. Email view: stats (sent today/month in Lima, queue, failed with "Ver fallidos", provider in words, enabled emails), list with status/type/site/date filters (`from`/`to` only when complete and ordered), masked address, reason (`last_error`, already address-free), never the payload. "Reintentar" only when `canRetryEmail` (FAILED, enabled template, never `PASSWORD_RESET`), behind a confirmation; 409 `EMAIL_NOT_RETRYABLE` has a Spanish message. Admin data: never `x-site-id`.

**Gotchas**
1. `admin-shell.spec.tsx` and the portal fixtures now answer `/notifications*` (the shells render the bell); a new shell test needs a fake API.
2. A retried email with an invalid payload fails again at once (B11 rule): the list shows FAILED with its reason.
3. Notices of a deleted site keep their `siteId`; the email view shows no site name for them (site options list live sites only).
