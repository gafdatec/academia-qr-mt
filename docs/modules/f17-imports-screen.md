# F17 — Bulk load screen (`apps/web`)

**Status: CLOSED (2026-11-17).** verify-f17 RESULT: PASS (73/73; 43/43 Playwright). Audit F17-B: RESULT: PASS (0 critical/high). Design `tareas/F17-diseno.md` + decision 28 (B15). Web only: no API, schema or dependency changes. API: `docs/modules/b15-imports.md`.

**Screen** `/admin/carga-masiva` (`app/(admin)/admin/carga-masiva/`), sidebar "Administración → Carga masiva" (`imports.write` = SYSTEM_ADMIN only; other roles see "Sin acceso" and send nothing; the API answers 403 anyway). Online only (`useOnline`).
1. **Subir** (`upload-step.tsx`): tips + "Descargar plantilla" (`/plantillas/Plantilla_carga_alumnos_apoderados.xlsx` in `apps/web/public/`, the template sent to the client: no personal data, one fictitious example row). Choose or drag the `.xlsx`; `checkImportFile` refuses another extension, an empty file or > 5 MB before sending. Choosing a file runs the review at once.
2. **Revisar** (`review-step.tsx`): `POST /imports/preview` (writes nothing). Cards by sheet (`import-summary.tsx`; Locales only when that sheet has rows), error/warning totals, issues table (`issues-table.tsx`: sheet/row/column/type/message from `IMPORT_ISSUE_MESSAGES`, local filters and 25/50/100 pages, truncation notice). "Cargar N alumnos" (or "Cargar grupos y planes"; "Nada nuevo que cargar" disabled when `hasWork` is false, same rule as the API) → confirm dialog with the counts, not dismissible while loading, `beforeunload` warning.
3. **Resultado** (`result-step.tsx`): created counts, "Filas no cargadas", links to Alumnos and to the pending guardians, "Cargar el archivo corregido".
- **Cargas anteriores** (`import-history.tsx`): `GET /imports` (page in the URL, F19), detail modal `GET /imports/:id`.

**Client** (`lib/imports/`): `imports-api.ts` sends the file as a raw `Blob` re-typed to `XLSX_CONTENT_TYPE` (Windows/Android give `.xlsx` an empty or wrong type), **never** with `x-site-id`, `fileName` cleaned like the API's schema (`importFileName`). Preview and load are mutations (`gcTime: 0`); a successful load invalidates every query except `me`. Errors: 422 `IMPORT_FILE_INVALID` → `fileProblems()` turns `errors[]` (`Hoja.Columna` + `COLUMN_MISSING`, `SHEET_MISSING`, `NOT_XLSX`…) into Spanish lines; 409 `IMPORT_PREVIEW_MISMATCH`/`CONFLICT` → info notice and the same file is reviewed again automatically (the admin confirms the new numbers); `IMPORT_ALREADY_APPLIED`, `IMPORT_NOTHING_TO_LOAD`, 413, 415, 429 → messages in `lib/api/errors.ts`.

**CSV of the issues** (`issues.ts`, user decision): built in the browser, UTF-8 with BOM, `;` separated (Excel in Spanish), cells starting with `= + - @` prefixed with `'`; columns Hoja, Fila, Columna, Tipo, Mensaje only (B15 never returns cell values). Name `observaciones-<file>.csv`.

**Guardians without the data consent** (user decision): "Autorización pendiente" badge in the list and checkbox filter `?autorizacion=pendiente` (`GET /guardians?consent=pending`); dashboard `consent-notice.tsx` ("N apoderados no tienen registrada la autorización de datos" → filtered list) for roles with `guardians.write` (SYSTEM_ADMIN, SITE_ADMIN), by the active site; the record already shows "Sin registrar" + "Registrar autorización".

**Tests:** unit `lib/imports/imports.spec.ts`, `carga-masiva/imports-screen.spec.tsx` (access, raw body + headers, 422 lines, load with sha256, 409 re-review, already applied, nothing to load, history), `consent-notice.spec.tsx`, guardians filter cases, admin-nav. Playwright `apps/e2e/tests/imports.spec.ts` (desktop): the system admin reviews and loads `apps/e2e/fixtures/carga-e2e.xlsx` (template + fictitious rows for LIM-01, DNIs 81000001–81000012) and opens the history; the site admin sees the notice, the filtered list and no "Carga masiva".

**Gotchas**
1. The e2e system admin uses `<SEED_ADMIN_PASSWORD>-e2e-Nueva` (set by `auth.spec.ts`, which runs first); alone, the spec changes it itself. A retry finds the students already loaded and only checks the history.
2. `carga-e2e.xlsx` is rebuilt from `plantilla-vacia.xlsx` with openpyxl (formulas of the ESTADO column lose their cached values: the API ignores that column).
3. The review is not in the URL: reloading the page goes back to step 1 (the file is never kept in the browser).
