# F18 — Wide screens, part 1 (`apps/web`)

**Status: CLOSED (2026-11-17).** verify-f18 RESULT: PASS (60/60; 32/32 Playwright). Audit F18-B: RESULT: PASS. Design `tareas/F18-diseno.md` + decision 27. No API, schema or dependency changes. Part 2 = F19 (`docs/modules/f19-wide-screens-2.md`): other records and lists, dialogs, reports, family portal on PC, page and filters in the URL.

**Goal (client, 17-nov-2026):** the office uses laptops. On PC the layout must use the width; scrolling stays when needed (it is not "no scroll"). Phones keep the one-column layout.

**Breakpoints** (`lib/layout/media-query.ts`, same as Tailwind `xl` / `2xl`)
- `narrow` < 1280 px: the layout before F18 (also what 200 % zoom gets: WCAG 1.4.10 reflow).
- `wide` 1280–1535 px (1366×768 laptop, Full HD at 150 %): two columns in the student record.
- `xwide` ≥ 1536 px (Full HD at 125 %, 1920 monitor): three columns.
- `useMediaQuery` = `useSyncExternalStore` over `matchMedia` (`false` on the server and without `matchMedia`); `useScreenWidth` combines both queries.

**Shell**
- `main`: `max-w-6xl` below 1280 px, `xl:max-w-[110rem]` (1760 px) and `xl:px-8` above.
- Sidebar fold (`lib/layout/sidebar.ts`, `SidebarNav collapsed / onCollapsedChange`): fixed sidebar only (≥ 1024 px), 64 px wide with icons; every link keeps its name (`sr-only`) and a `title` tooltip; "Contraer menú" / "Mostrar el menú completo" at the bottom; the phone drawer never shows the button. Stored in `localStorage` `alq-sidebar` (`collapsed` or nothing); storage errors are ignored; other tabs follow (`storage` event).

**Student record** (`alumnos/ficha/student-record.tsx` + `student-sections.tsx`)
- The sections (guardians, portal account, enrollments, billing, makeup credits + uniform, attendance, QR) are built once and placed by `StudentSections` per width; the layout is chosen in JS (not CSS order) so keyboard and screen-reader order match what is seen. Crossing a breakpoint remounts the sections (an open dialog in them closes).
- `wide`: left = enrollments, guardians, account, credits + uniform, QR · right = billing, attendance.
- `xwide`: guardians, account, QR · enrollments, credits + uniform · billing, attendance (attendance rows need the widest column to stay on one line).
- Header: `xl:p-4`, data in 4 columns, photo 96 px. Cards `xl:p-4`. `data-layout="narrow|wide|xwide"` marks the grid (tests).

**Dashboard:** from 1536 px the smart search (5/12) and the day summary (7/12: coach notice, KPI tiles, week chart, top debts) side by side.

**Lists:** filters in one row from 1280 px (Alumnos, Apoderados, Asistencias). `Pagination` with `onPageSizeChange` shows "1–25 de 120" and "Mostrar 25/50/100 por página"; without it, it behaves as before. Rows per page (`lib/layout/page-size.ts`, `localStorage` `alq-page-size`, only 25/50/100, default 25 not stored) in Alumnos, Apoderados, Cuotas, Pagos and Asistencias; changing it goes back to page 1. The list hooks take an optional `pageSize` (API max 100).

**Before / after** (demo seed, document height in px; width of `main`)
| Screen | 1366×768 | 1920×1080 | 390×844 |
|---|---|---|---|
| Student record | 2558 → 2333 | 2539 → 1977 | 5214 → 5214 |
| Content width | 1110 → 1110 | 1152 → 1664 | 390 → 390 |
| Dashboard | 1081 → 1081 | 1081 → 1080 | 1592 → 1592 |

**Tests:** unit `lib/layout/layout.spec.tsx` (breakpoints, resize, fold, page size, blocked storage, other tabs), `components/pagination.spec.tsx`; components `admin-shell.spec.tsx` (fold), `student-record.spec.tsx` (1024 / 1366 / 1920 layouts, each section once), `students-screen.spec.tsx` (50 rows from page 1). Playwright `apps/e2e/tests/layout.spec.ts` (desktop project): no sideways scroll on the F18 screens at 1366×768, 1536×730 and 1920×1080; at 1366×768 the record shows name, payment status and "Registrar pago" without scrolling; three columns and ≥ 85 % of the width at 1920; fold remembered after reload; phone record in one column.

**Gotchas**
1. `localStorage` is now used by the theme, the scanner sound, the sidebar fold and the rows per page (never personal data).
2. Tests that need a width use `mockViewport(width)` from `src/test/viewport.ts` (happy-dom has no real layout).
3. At 1366×768 the sidebar has more items than fit: its list scrolls on its own (as before F18).
