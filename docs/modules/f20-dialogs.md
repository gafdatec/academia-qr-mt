# F20 — Polished dialogs (`apps/web`)

**Status: CLOSED (2026-11-19).** verify-f20 RESULT: PASS (61/61; 44 Playwright). Audit F20-B: RESULT: PASS. Design `tareas/F20-diseno.md` + decision 31. Web only: no API, schema or dependency changes. Base: B16 (b1f68eb).

**Building blocks** (`components/ui`)
- `form-section.tsx`: `FormSection` = `fieldset` named by its floating `legend` (small caps + lucide icon); `panel` paints a soft card (`bg-mist/60`, border) for the second column of a two-column dialog; `level="sub"` for a group inside a section; `description` goes to `aria-describedby`. `SectionTitle` = the same title as an `h3` for read-only dialogs.
- `form-field.tsx`: `optional` shows a grey "Opcional" tag at the right of the label (outside the `<label>`, `aria-hidden`) and adds a visually hidden " (opcional)" inside it, so the accessible name is unchanged ("Referencia (opcional)"). Never write "(opcional)" in `label` again.
- `input.tsx`: `suffix` puts the unit inside the field (`pr-14`) and appends its id to `aria-describedby` (after the hint). No wrapper when there is no suffix. Money fields keep "(S/)" in the label (e2e relies on it).
- One-line labels; rows of controls align without `mt-*`/`pt-*` hacks. A button next to fields gets a 20 px spacer (the label row height) so it stays aligned when an error shows.

**Dialogs**
- Nuevo alumno: student section + guardian `panel` (full column height); document search Documento / Número de documento / Buscar in one aligned row (visible label "Número de documento", accessible name "Número de documento del apoderado"); dashed hint until the lookup runs; Parentesco full width and the notices checkbox in its own row; a new guardian's fields on `bg-surface` inside the panel.
- Local (create/edit): left = Datos del local + Reglas, right = Ubicación + Contacto (phones: the same order in one column; no CSS `order`, so focus order = visual order, F20.1). Rules split into "Asistencia" (El ingreso abre antes [min], Tolerancia de tardanza [min], email per attendance) and "Pagos y recuperaciones" (Gracia de pago, Aviso previo, Recuperaciones [días]); hints say what each one counts from and its range. Site details dialog uses the same titles and wording.
- Nuevo grupo: "Horario semanal" is a `FormSection`; "Nacidos desde/hasta" use `optional`. Plans: sessions per package with suffix "clases"; discount percent with "%". `ConfirmDialog` with `danger` shows a warning icon next to the text.
- Every other "(opcional)" label (25) moved to `optional`.

**Tests:** `components/ui/form-section.spec.tsx` (section group/description/panel, optional accessible name, suffix in `aria-describedby`); `sites-screen.spec.tsx` (sections, units, 6 optional tags); `students-screen.spec.tsx` (sections, panel, lookup hint). Playwright `apps/e2e/tests/dialogs.spec.ts` (desktop project): "Nuevo alumno" at 1440×900, the document row aligned before and after a validation error.

**Gotchas**
1. A `FormSection` is a `fieldset`: `getByRole('group', { name })` finds it; `form > fieldset` (wide.spec.ts) still matches the two columns of "Nuevo alumno".
2. Visible label text must be contained in the accessible name (WCAG 2.5.3) when using `aria-label` (as in the guardian document number).
