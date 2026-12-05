# F36 · "Mi plan" reordered: licenses at the top, billing summary, documents by type

Decision 72 · ARQUITECTURA v2.63. Web only: no API, database or dependency changes (contracts of B17 `GET /subscription`, `GET /academy-profile`, `GET /legal/acceptances`).

## Layout (`app/(admin)/admin/mi-plan/*`)

- Main column: `PlanStatusCard` → `InstanceCode` → **`LicenseHistory`** (moved up, `license-history.tsx`) → `PlanCatalog`.
- Side column (`xl`, SYSTEM_ADMIN and GENERAL_ADMIN): `AcademyProfileCard` → `LegalCard` (`legal-card.tsx`, SYSTEM_ADMIN only, as before).
- Below `xl` the order is the same, one column.

## Licenses (`license-history.tsx`)

- Newest first as the API returns it; the badge of the first one is the one in force (`licenseBadge`, unchanged).
- Shows `RECENT_LICENSES` (3). With more, a ghost button "Ver todas (n)" / "Ver solo las últimas" with `aria-expanded` and `aria-controls` pointing to the list.
- Tour anchor `plan-licenses`.

## Billing data (`contract-cards.tsx`)

- Summary always visible: Nombre / Razón social, Documento, Correo, Comprobante.
- "Ver todos los datos" / "Ver menos" (`aria-expanded`, `aria-controls`) shows a second `<dl hidden>`: Tipo de cliente, Representante legal (when present), Dirección, Teléfono. "Actualizado el … por …" and "Editar datos" unchanged.
- Tour anchor `plan-billing`.

## Accepted documents (`legal-card.tsx`)

- `groupAcceptances` (`lib/subscription/legal-groups.ts`, with tests): one group per `documentId`, fixed order terms → dpa → privacy (unknown types last), each group sorted newest first by `acceptedAt` then `id` (the API order is not trusted).
- Each group (`listitem` named with the document title): title, badge "Versión X vigente" ("Versión X aceptada", neutral, while `legalPending` says a newer version waits), who and when accepted, masked customer document and "Ver copia" (accessible name "Ver copia de <título>, versión X").
- Older acceptances (an earlier version, or the same version accepted again after new billing data) under `<details>` "Historial (n)", each with its own "Ver copia" (name includes version and date).
- Pending documents alert and "Revisar y aceptar" unchanged. Tour anchor `plan-legal`.

## Guide

`admin.my-plan` has 6 steps (header, status, licenses, catalog, billing, documents). Version unchanged (1); steps whose anchor is not on the page (site admin) are skipped.

## Tests

- Unit: `lib/subscription/legal-groups.spec.ts`; `my-plan-screen.spec.tsx` new block "MyPlanScreen layout (F36)" (licenses above the plans with "Ver todas (5)", no toggle with 3, billing summary and toggle, documents grouped with version in force and history links, "aceptada" while documents are pending).
- e2e: `my-plan.spec.ts` checks that "Licencias activadas" comes before "Planes" and shows its empty state in the trial.
