# F15 — Client feedback screens, part 1: pago a cuenta, uniform, leave (`apps/web`, `GET /students?uniform=pending`)

**Status: CLOSED (2026-11-17).** verify-f15 RESULT: PASS (59/61; the 2 FAIL were one api e2e timeout of reports-access under load, unrelated to F15: spec alone 7/7 and section 4 re-run 13/13). Audit F15-B: RESULT: PASS (0 critical/high). Design `tareas/B13-diseno.md` §5 + decision 25 (17-nov-2026): F15 is split; debt emails, the red scanner alert and the coach move to **F16**.

**Pago a cuenta (B13 payment plans)**
- `lib/billing/installment-plan.ts`: the API rules in Spanish (`checkPlanDraft`: 2–6 parts, amount > 0, first ≥ charge due date, strictly ascending, last ≤ max(due, today) + 60, sum = net, note 3–200) and the shortcuts (`presetParts`): with money already paid `REST_ONE` / `REST_TWO` (first part = what is paid, on the due date); otherwise `HALF` / `THIRDS`; "now" = later of today and the due date.
- `components/billing/installment-plan-editor.tsx` (chips + rows amount/date + note), `installment-plan-dialog.tsx` (`PUT|DELETE /charges/:id/installments`), `installment-list.tsx` (parts with state, admin and portal).
- After an online, non-replayed payment, `chargeToPlanAfter` reads the allocated charges (`GET /charges/:id`) and opens "Pago a cuenta: ¿cuándo paga el resto?" for the first one left `PARTIALLY_PAID` without a plan ("Ahora no" closes it; the plan can be set later from the row).
- `ChargeRow`: badge "Pago a cuenta", "Próxima fecha …", parts, button "Pago a cuenta"/"Cronograma" (billing.write). Manual charge: checkbox "Pagar en partes" sends `installments` in `POST /charges`. Receipt: `useCharges` + `receiptFromPayment(..., charges, today)` prints "A cuenta · saldo al <hoy> · próxima fecha" for charges still open (current state, not a snapshot). Portal `ChildBilling` shows the plan.

**Uniform**
- `lib/people/uniforms-api.ts`, `uniform-form.ts`; ficha `student-uniform.tsx` + `uniform-deliver-dialog.tsx` (charge preselected, date ≤ today and ≥ today − 366, items, received by, internal note) and "Anular" with reason. Charge rows of concept UNIFORM: "Entregado el …" / "Uniforme sin entregar". Portal `child-uniform.tsx` (read-only, hidden when status NONE).
- **API change (only one in F15):** `StudentListQuerySchema.uniform = 'pending'` → students with a UNIFORM charge PENDING/PARTIALLY_PAID/PAID and no live delivery (same rule as the uniform status). e2e `apps/api/test/f15-uniform-filter.e2e-spec.ts`. Web: checkbox "Uniforme pendiente" in `/admin/alumnos`.

**Leave (descanso)**
- `lib/catalog/leave-form.ts` (limits: start today − 30 … today + 60 and ≥ enrollment start, ≤ 90 days; `leavePreview`: ENROLLMENT_CYCLE plans of ACTIVE enrollments move the next period start by the leave days when it starts after the first day of rest; other plans only block the QR), `leaves-api.ts`.
- Enrollment menu (student record and group roster): "Registrar descanso" only for ACTIVE. `leave-dialog.tsx` with the preview (`role=status`) and the API answer in the notice (`leaveDoneMessage`: shifted days, moved charges, next period). `enrollment-leaves.tsx`: history on demand (opens by itself with a leave in force), "Terminar antes" (gives back the unused days) and "Anular" with reason.
- Labels: "En descanso hasta el …" / "Descanso del … al …" (`leaveBadge`) in the enrollment card and the portal schedule; roll call: "En descanso" + "No se espera", no manual record button.

**Tests:** unit `installment-plan.spec.ts`, `leave-form.spec.ts`; components `installment-plan.spec.tsx`, `student-uniform.spec.tsx`, `leaves.spec.tsx`; shared `students.spec.ts`; API e2e `f15-uniform-filter`; Playwright `apps/e2e/tests/f15.spec.ts` (3 flows, desktop) and `billing.spec.ts` answers "Ahora no".

**Gotchas**
1. Any money write also invalidates `students.uniforms` (a new or waived uniform charge changes the card).
2. The leave preview is an estimate: always show the API's `nextPeriodStart` after saving.
3. The after-payment question is modal: e2e flows that pay less than the balance must answer it.
