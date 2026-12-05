# F34 · Admin panel with charts + smart search in the top bar

Decision 70 · ARQUITECTURA v2.61. Web only: no API or database changes (contract of B35). New web dependencies: `recharts` 3.11.3 and its peer `react-is` 19.3.1.

## Panel (`/admin`, `app/(admin)/admin/dashboard.tsx` + `panel/*`)

- `useDashboard(period)` → `GET /dashboard?date&period` with `x-site-id` of the active site; key `['dashboard', site, date, period]`; `keepPreviousData` (changing the period keeps the numbers on screen, `aria-busy` + 60 % opacity meanwhile).
- `PeriodPicker` (radio group, `data-tour="period"`): Hoy · 7 días · 30 días (default) · 12 meses; under it "Del dd/mm/aaaa al dd/mm/aaaa".
- `KpiCards` (`data-tour="kpis"`): Alumnos activos, Asistencia, Ingresos, Nuevos alumnos with the change against the previous period (`countTrend`, `rateTrend` in points, `moneyTrend` in % or the amount when the previous was 0; up = success, down = danger, icon + text + spoken text). Deuda vencida = snapshot (no comparison, decision 69).
- Charts (`ChartCard`: title, subtitle, "Ver tabla"/"Ver gráfico" with `aria-pressed`, `DataTable`, `EmptyState`):
  - `IncomeChart` (Recharts bars, 12 months, Cobrado `info` vs Emitido `chart-2`).
  - `AttendanceChart` (Recharts area, 30 days, 0–100 %, gaps on days without classes; subtitle keeps today's attendance).
  - `AttendanceHeatmap` (HTML grid, weekday × hours in use, single-hue scale `color-mix` of `info`).
  - `MovementsChart` (Recharts bars, Altas vs Bajas).
  - `PaymentStatus` (HTML segmented bar with status colors + icon + label + %, largest-remainder shares).
  - `OccupancyList` (HTML meters, fullest first, "Sobrecupo" badge, 6 + "Ver todos").
  - `DueSoonList` and `OverdueList` (`data-tour="overdue"`) link to the student record.
- Layout: 1 column; from 1280 px a 3-column grid (chart 2/3 + list 1/3 per row). `grid-cols-1` + `min-w-0` on cards, or Recharts pushes the page sideways on phones.
- Colors: only tokens. New `--color-chart-2` (light `#d4621f`, dark `#e76624`), checked with the dataviz validator against `info` (CVD ΔE ≥ 27) and in `contrast.spec.ts` (≥ 3:1 on `surface`).

## Smart search (`components/search/command-search.tsx`)

- In `AdminShell`'s top bar (not with the phone's offline session). Button `data-tour="search"`, `aria-keyshortcuts="Control+K Meta+K"`, shows "Ctrl K" or "⌘ K".
- `Ctrl+K` / `⌘K` (not with Alt/Shift) toggles it from any screen. Radix Dialog; focus goes to the combobox (`aria-activedescendant`), ↑ ↓ wrap, Enter or click → `router.push` to the record and close. Same filters (Todos/Alumnos/Apoderados, Solo activos) and `GET /search`; text cleared on close.
- The old `SmartSearch` / `SearchResults` of the dashboard were removed; hit pieces in `search-hit.tsx`.

## Gotchas

- `ChartCard` always needs a `table`; pass `empty` when there is nothing to draw (then no toggle).
- Money reaches the charts as a number only to place marks (`moneyToNumber`); labels and tables always use `formatMoney` of the decimal string.
- es-PE formats decimals with a dot ("+1.5 pts", "88.5 %").
- Guide "Recorrido general": step "Periodo del resumen" added, version unchanged (raising it would untick "Primeros pasos" for users who already did it).
- Tests: `dashboard.spec.tsx`, `command-search.spec.tsx`, `lib/dashboard/panel-data.spec.ts`; fixture `src/test/dashboard-fixtures.ts`. e2e: `apps/e2e/tests/f34.spec.ts`.
