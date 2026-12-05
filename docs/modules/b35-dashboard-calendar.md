# B35 · Dashboard API with periods + student monthly calendar

Decision 69 · ARQUITECTURA v2.60. No migrations, no new dependencies, no screens (F34 and F35 use this API).

## `GET /dashboard?date&period`

- `reports.read`, active site with `x-site-id` (unchanged from B12), `rl:dashboard` 300/15 min.
- `date`: Lima date, today by default, up to 366 days back (unchanged).
- `period`: `today` | `7d` | `30d` (default) | `12m`. Anything else → 400 `VALIDATION_FAILED`.
- Every B12 field keeps its meaning (`attendanceToday`, `activeStudents`, `overdue`, `monthIncome`, `week`, `overdueTop`), so the current web keeps working until F34.
- Cache: `dash:v2:{scope}:{date}:{period}`, 2 minutes. Redis failures go straight to Postgres.

### Period ranges (`dashboard-period.ts`, pure, unit-tested)

| period | from | previous range |
| --- | --- | --- |
| `today` | `date` | the day before |
| `7d` | `date − 6` | the 7 days before |
| `30d` | `date − 29` | the 30 days before |
| `12m` | 1st of the month 11 months before | the 12 months before |

`to` is always `date`. `months12(date)` gives the 12 months that end with the month of `date`. The heatmap window is at least 30 days (`heatmapFrom`).

### New fields (`dashboard-insights.ts`)

| Field | Rule |
| --- | --- |
| `period` | `{ key, from, to, previousFrom, previousTo }` |
| `kpis.students` | Students alive at the end of `to` vs `previousTo`: `enrollment_date ≤ day` and no `left_at` before the next day. `left_at` is kept by a DB trigger (B19); there is no status history. |
| `kpis.attendanceRate` | Σ attended ÷ Σ expected in the range, in %, 1 decimal, `null` when nothing was expected. Expected = student + group with an enrollment in force and a class that day (same rule as B12 `expected`). Attended = those pairs with PRESENT or LATE. Makeup classes in another group are not in the rate. |
| `kpis.income` | VALID payments with `paid_at` inside the range (Lima days). |
| `kpis.newStudents` | Students whose `enrollment_date` is in the range. |
| `kpis.overdue` | Same numbers as `overdue`; `previous` is always `null` (later payments change the past). |
| `incomeByMonth` | 12 months: `billed` = Σ (amount − discount) of non-cancelled charges by due-date month; `collected` = VALID payments by Lima month. |
| `paymentStatus` | ACTIVE students today: `overdue` (some charge overdue, grace included), `dueSoon` (not overdue, an open charge whose next due date is ≤ date + 7, which includes charges in their grace days), `upToDate` (the rest). |
| `dueSoon` | The 10 open, not overdue charges with the earliest next due date (≤ date + 7): student, site, description, due date, balance; plus `total`. |
| `attendanceDaily` | 30 days ending on `date`: expected, attended, rate. |
| `heatmap` | Non-empty cells of ISO weekday (1 = Monday) × Lima hour of `checked_in_at`, PRESENT and LATE. |
| `occupancy` | Active groups: ACTIVE enrollments of live students ÷ capacity (`rate` `null` without capacity), highest first. |
| `movements` | 12 months: `joined` by `enrollment_date`, `left` by `left_at` (Lima). |

All queries are bound-parameter SQL scoped with `scopeSql`.

## `GET /students/:id/calendar?month=YYYY-MM`

- `attendance.read`; same access as `GET /students/:id/attendance`: staff in their scope (attendances of other sites are not shown), the student himself and his guardians; anyone else gets 404. `rl:student-calendar` 300/15 min.
- `month`: current Lima month by default; from 36 months back to 3 months ahead, else 400 `VALIDATION_FAILED` (`path: month`).
- No notes, recorder or device data in the answer.

### Rules (`student-calendar.ts`, pure builder, unit-tested)

For each day and each enrollment in force (ACTIVE, or ENDED with an end date; never PAUSED, decision 9) whose group has a schedule that weekday, one entry per group and day (earliest start time):

1. Every slot cancelled by a live cancellation (no slot = whole day) → `CANCELLED` with its reason.
2. A live leave covers the day → `LEAVE`.
3. Attendance of that group that day → its status (`PRESENT`, `LATE`, `EXCUSED`, `ABSENT`).
4. Today or later without a record → `SCHEDULED`.
5. Earlier without a record → `ABSENT` (falta).

Attendance in a group without a class entry that day → `MAKEUP` if a makeup credit used it, otherwise `EXTRA`.

Summary: `expected` = classes that should have happened (rules 3 and 5), the counts by status, `makeup`, `leave`, `cancelled`, `rate` = (present + late) ÷ expected. `SCHEDULED` and `EXTRA` are not counted.

`makeups`: live credits cancelled in the month, used in the month, or still available (`AVAILABLE` | `USED` | `EXPIRED`).

## Tests

- Unit: `dashboard-period.spec.ts`, `student-calendar.spec.ts`.
- e2e: `test/b35-dashboard.e2e-spec.ts`, `test/b35-student-calendar.e2e-spec.ts`; `test/dashboard.e2e-spec.ts` reads the new cache key.
