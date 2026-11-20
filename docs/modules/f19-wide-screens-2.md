# F19 — Wide screens, part 2 (`apps/web`)

**Status: CLOSED (2026-11-17).** verify-f19 RESULT: PASS (73/73; 41/41 Playwright). Audit F19-B: RESULT: PASS. Design `tareas/F19-diseno.md` + decision 27 (extended). Web only: no API, schema or dependency changes.

**Lists: page and filters in the URL** (`lib/layout/list-params.ts`, user decision)
- `useListParams(SPEC)` reads `window.location.search` (`useSyncExternalStore`, `popstate`) and writes with `history.replaceState(null, …)` (Next.js App Router keeps `useSearchParams` in sync; no history entry per filter). `SPEC` is a module-level constant of `enumParam` / `flagParam` / `dateParam` (zod `iso.date`) / `idParam` (zod `uuid`) with Spanish URL names (`estado`, `pagina`, `grupo`, `desde`…). Every value is parsed on read: invalid or edited → default. Defaults and page 1 are left out. `set(patch)` goes back to page 1.
- `useClampPage`: a page past the end (copied link, fewer rows, more rows per page) jumps to the last page.
- **The search box text is never in the URL** (names and DNI of minors would stay in the browser history and logs): `useSessionText('<list>')` keeps it in `sessionStorage` `alq-q:<list>` (this tab only).
- `useListHref('/admin/alumnos')`: the records' back links ("← Alumnos", "Apoderados", "Grupos", also after deleting) return to the list as it was left (`sessionStorage` `alq-list:<path>`, only a query string matching `^\?[\w%.~+=&-]*$`).
- Lists: Alumnos, Apoderados, Asistencias (`dia`, `grupo`, `estado`, `forma`), Cuotas y pagos (`ver`; charges `cuota`/`concepto`, payments `pago`/`metodo`/`desde`/`hasta`; switching the view drops the other panel's filters), Grupos (`profesor=sin` from F16 kept), Planes, Clases canceladas, Dispositivos, Locales, Usuarios, Correos, Auditoría (the "Historial de…"/"Usuario: …" chips stay in memory: their text has a name) and Notificaciones (admin + portal).
- Rows per page 25/50/100 (`usePageSize`, F18) added to Grupos, Planes, Clases canceladas, Dispositivos, Locales, Usuarios, Correos and Auditoría (list hooks take an optional `pageSize`). Notificaciones keeps 20 (API max 50).

**Family portal on PC:** shell up to 1280 px from 1280 px (`xl:max-w-7xl`); home cards in a grid (2 columns, 3 from 1536 px); `portal/alumno/child-sections.tsx` = one column below 1280 px, two columns above (QR header, next class, schedule, makeup classes, uniform · attendance, payments), each section once in reading order; Mi perfil in two columns. `/portal/qr` unchanged.

**Office screens:** guardian record data in 4 columns; group record schedules 1/3 · roster 2/3 from 1536 px; reports 2×2 → 4 in a row from 1536 px; filters in one row in Grupos, Planes, Usuarios.

**Dialogs:** `Modal` at most 85 % high from 1280 px (body scrolls, footer always visible); `size="xl"` (= `lg` below 1280 px, `max-w-6xl` above) for "Nuevo alumno" (student | guardian) and "Local" (data | location, contact | rules). The other long forms already had two columns.

**Tests:** unit `lib/layout/list-params.spec.tsx`, `components/ui/dialog.spec.tsx`, `portal/portal-wide.spec.tsx`, students list URL cases; list specs reset URL + `sessionStorage` with `test/list-state.ts`. Playwright `apps/e2e/tests/wide.spec.ts` (desktop): no sideways scroll on the F19 screens at 1366×768, 1536×730, 1920×1080; reports one row at 1920; Alumnos filter + search → record → back link and "Atrás" keep them and the URL never has the searched text; "Nuevo alumno" dialog in two columns with "Registrar alumno" visible at 1366×768; audit filter survives reload (GENERAL_ADMIN); guardian portal at 1366×768 (children side by side, record in two columns), phone in one column.

**Gotchas**
1. A spec that renders a list must call `resetListState()` in `afterEach` (happy-dom keeps the URL between tests of a file).
2. At 1366×768 the child's payments are under the attendance calendar (right column): visible after a short scroll. The QR and the schedule are on the first screen.
3. New list filters: add a `Param` to the screen's `LIST`; never put free text or personal data in the URL.
