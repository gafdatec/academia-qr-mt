# F16 — Client feedback screens, part 2: debt emails, scanner alarm, coach (`apps/web`)

**Status: CLOSED (2026-11-17).** verify-f16 RESULT: PASS (65/65; 25/25 Playwright; the first run failed only on a non-exact text selector of f16.spec.ts, fixed, and the known reports-access timeout under load, which passed on the re-run). Audit F16-B: RESULT: PASS (0 critical/high, 15 info). Design `tareas/B13-diseno.md` §5 + decision 26 (17-nov-2026). No API, schema or dependency changes (B13 already has every endpoint).

**Debt reminders by email (B13 `billing.remind` = SYSTEM_ADMIN, SITE_ADMIN, GENERAL_ADMIN)**
- `lib/billing/debt-reminders.ts` (texts, pure) + `debt-reminders-api.ts`: `POST /students/:id/debt-reminder` (no site header), `GET /debt-reminders/preview` (one site, `gcTime: 0`), `POST /debt-reminders` (`x-site-id`). Success invalidates outbox, notifications and the preview.
- `components/billing/debt-reminder-button.tsx`: "Enviar aviso de deuda" in the record's "Cuotas y pagos" only when `overdueAmount > 0` and the student is not deleted; confirm with the amount; `ALREADY_SENT` → "Hoy ya se envió…". GENERAL_ADMIN sees this button and no other billing action.
- `app/(admin)/admin/pagos/debt-reminders-dialog.tsx`: "Enviar avisos a todos los morosos" in Pagos → **Vencidas** only; preview lines (overdue, already sent today, without recipient, to send), "Modo de prueba" when the provider is `log` / `mailtrap-sandbox`, template off → error; "Todos los locales" → asks for one site (the API has `@RequireSite`).

**Scanner red alarm**
- `ScanOutcome.rejected.alarm` (`not-enrolled | paused | on-leave`) from the three B13 codes; `lib/attendance/scan-alarm.ts` (`scanAlarm`) merges them with the offline refusals of the phone copy.
- `escaner/enrollment-alarm.tsx`: Radix `alertdialog` over the whole screen (`bg-danger-solid`, `on-navy` focus ring), student name, reason, no manual record, "Siguiente alumno" (or Escape) clears the outcome; the camera is paused while it is open.
- `escaner/use-scan-feedback.ts`: vibration patterns (120 / 120-80-120 / 5×60 / `ALARM_VIBRATION`) + `lib/attendance/scanner-sound.ts` (Web Audio two-beep tone, `primeScannerAudio` on every touch, "Sonido sí/no" in `localStorage` `alq.scanner.sound`). `escaner/scanner-dialogs.tsx` keeps `scanner.tsx` under 300 lines.

**Coach**
- `coachLabel` ("Prof. …", kept when already "Prof…"); portal schedule shows it (or "Profesor por confirmar").
- `lib/catalog/next-class.ts` (`nextClass`, `nextClassWhen`: ACTIVE and started enrollments, skips leave days, 14-day horizon; cancellations unknown) → `components/catalog/next-class-line.tsx` in the portal home cards, the child record and under the QR (online only).
- Groups: badge "Sin profesor", checkbox filter (`coach=missing`), initial value from `?profesor=sin` (page wrapped in `Suspense`); dashboard `coach-notice.tsx` = `GET /groups?page=1&pageSize=1&status=ACTIVE&coach=missing` total.

**Tests:** unit `debt-reminders.spec.ts`, `scan-alarm.spec.ts`, `next-class.spec.ts`; components `components/billing/debt-reminders.spec.tsx`, `escaner/scanner-alarm.spec.tsx`, `grupos/coach.spec.tsx`; Playwright `apps/e2e/tests/f16.spec.ts` (desktop: general admin reminder, bulk preview, dashboard notice → filtered groups, family "Próxima clase" + "Prof."). The scanner alarm has no Playwright flow (the fake camera plays one QR; the API side is `b13-unenrolled-qr`).

**Gotchas**
1. A local `apps/api/.env` copied from an old `.env.example` lacks `PAYMENT_OVERDUE` → 409 `EMAIL_TEMPLATE_DISABLED` (the dialog says so). `apply-f16.sh` adds it.
2. Browsers play sound only after a touch on the page: the tone may be silent on the very first reading of a session (vibration still works).
3. "Próxima clase" is the planned schedule: a class cancelled by the academy still appears.
