# F35 · Student record with the monthly calendar

Decision 71 · ARQUITECTURA v2.62. Web only: no API, database or dependency changes (contract of B35 `GET /students/:id/calendar`).

## Layout (`app/(admin)/admin/alumnos/ficha/*`)

- Header (`record-header`, region "Datos del alumno"): photo, name, status, site, data and actions, then three **mini cards**: Apoderados (`StudentGuardians`, same actions), Cuenta del portal (`AccountPanel compact`) and Código QR (`StudentQr`, hidden for deleted students). Grid: 1 column, 2 from `md` (guardians full width), 3 from `xl` (5fr · 3fr · 3fr).
- QR: "Mostrar QR" opens a `Modal` (big enough to scan from the staff's screen, "Descargar"); the image is fetched only while the dialog is open (`gcTime: 0` as before). "Generar QR nuevo" unchanged.
- Body (`StudentSections`): money first so "Registrar pago" stays above the fold on 1366×768 (F18).
  - `< 1280 px` (`narrow`): Cuotas y pagos · Grupos y cuotas · Calendario · Uniforme · Asistencias.
  - `≥ 1280 px` (`wide`, panel 24 rem) and `≥ 1536 px` (`xwide`, 28 rem): work column (money, enrollment, uniform, attendance log) + `<aside aria-label="Calendario del alumno">` **sticky** (`top-20`, own scroll up to the viewport height).
- `StudentCredits` was removed: the makeup classes now come from the calendar answer.

## Calendar (`components/attendance/student-calendar.tsx`, reusable)

- `useStudentCalendar(studentId, month)` → `GET /students/:id/calendar?month=YYYY-MM`, no `x-site-id`, key `['attendance', 'calendar', id, month]` (any attendance write refreshes it), `keepPreviousData` (`aria-busy` + 60 % opacity while the next month loads).
- Month navigation: "Mes anterior" / "Mes siguiente" limited to −36 … +3 months from the Lima month (same as the API, `calendarRange`), "Este mes" when away.
- `CalendarMonth`: table Monday → Sunday, one button per day with its whole content in the name ("martes, 3 de noviembre: Sub-10 16:00: Presente"), `aria-current="date"` today, `aria-pressed` the chosen day. One tab stop; arrows (day/week), Home/End (week), PageUp/PageDown (month, focus comes back on the new grid). Chips with a letter per kind (P T F J R E D C, dashed box = Programada), never color alone; legend below. The chosen day is spelled out (kind, group, time, cancellation reason) in a live region.
- `CalendarSummary`: rate (present + late ÷ expected, es-PE "85.7 %"), "n de m clases", counts (Presentes, Tardanzas, Faltas, Justificadas always; Recuperaciones, Descansos, Canceladas when > 0). No rate → explains that scheduled classes count once they pass.
- `CalendarMakeups`: credits of the month and every available one (Disponible / Usada / Vencida, expiry or use date, reason).
- Pure helpers with tests: `lib/attendance/calendar.ts` (`shiftMonth`, `calendarRange`, `monthWeeks`, `defaultDay`, `gridMove`, `formatMonthTitle`, labels, letters, chip classes).

## Guide

`admin.student-record` now has 10 steps (header with mini cards, photo, guardians, account, QR, money, enrollment, uniform, attendance log, calendar). Version unchanged (1): it is not offered again to who already saw it; it stays in the help menu.

## Tests

- Unit: `lib/attendance/calendar.spec.ts`, `components/attendance/student-calendar.spec.tsx`; updated `student-record.spec.tsx` (layout F18 · F35), `student-qr.spec.tsx` (dialog), `student-billing.spec.tsx` (credits test removed).
- e2e: `apps/e2e/tests/f35.spec.ts` (mini cards, sticky panel, month navigation, QR dialog, keyboard, 390 px without sideways scroll); `layout.spec.ts` updated (xwide = work column + panel). `f34.spec.ts` and `f35.spec.ts` were added to the `desktop` project (F34's spec was not matched by any project before).
