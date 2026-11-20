# F6 — QR scanner and attendance screens, online (`apps/web`)

**Status: CLOSED (2026-11-09).** Commit `b5d2ec4` on `main` (42 files). verify-f6 RESULT: PASS (81/81). Audit F6-B: RESULT: PASS (1 low + 3 info accepted, no fix; triage in the project, tareas/F6-B-triage.md). GitHub Actions CI run 42746452145: success. New dependency: `jsqr` 1.4.0 (web only). API, packages and `next.config.ts` untouched.

**Routes:** `/admin/escaner` (attendance `write`: SYSTEM/SITE_ADMIN) · `/admin/asistencia` (attendance `read`, all staff) · `/admin/asistencia/clase?grupo=&fecha=` (static shell; `readRollCallParams`: UUID + ISO date, anything else = "No encontramos…" with no request) · student record: sections "Asistencias (últimos 3 meses)" and "Código QR de asistencia" · group record: "Lista de asistencia". Sidebar: "Escáner QR" and "Asistencias" no longer "Pronto".

**Layout:** `app/(admin)/admin/escaner/*` (screen, camera view, result card) · `asistencia/*` (list, row, roll-call picker) · `asistencia/clase/*` (roll call) · `alumnos/ficha/student-{qr,attendance}.tsx` · `components/attendance/*` (manual record + correction dialogs) · `lib/attendance/*` (API hooks, QR hooks, forms, labels, UUID v7, local check, decoder, camera hook, scan outcomes, roll-call params) · `test/attendance-fixtures.ts` (real Ed25519 key pair via WebCrypto).

**Decisions**
1. Scanner: one site only (`x-site-id` is required by the API); with "Todos los locales" it asks which site. Back camera via `getUserMedia` (https or localhost only; `Permissions-Policy: camera=(self)` was already set), ~4 frames/s, released on pause, hidden tab and unmount. Decoder: native `BarcodeDetector` (Android Chrome) else `jsQR` on a frame ≤ 720 px, lazy `import('jsqr')`. Frames never leave the phone.
2. Local check before the API (§7.1): non-`ALQR1` text → "No es un QR de la academia"; bad Ed25519 signature → "QR no válido"; neither is sent. Key = `GET /qr/public-key` (cached 1 h, validated as a raw 32-byte key) — no `NEXT_PUBLIC_QR_PUBLIC_KEY`. Without WebCrypto Ed25519 (Safari < 17, Chrome < 137) the code goes unverified and the API decides.
3. Idempotency: each reading gets a new UUID v7 `clientRef`; "Reintentar" after a network/5xx/429 error resends the SAME one (API answers ALREADY_RECORDED, never a second row); `CLIENT_REF_CONFLICT` asks for a new reading. The same text within 5 s is ignored; a ref (not state) blocks codes while a request runs. The manual dialog keeps its `clientRef` while group/day/credit stay the same.
4. Results: Presente/Tardanza + Lima time, photo (signed URL, `isSafePhotoUrl`, `no-referrer`) or initials, "Ya estaba registrado", amber overdue-fee banner (alert only), QR reemplazado, alumno no activo, no es de este local. `NO_CLASS_NOW` extensions (`student`, `todaySlots`, `makeupCredits`) are parsed with Zod (malformed → generic refusal) and offer the manual record; with credits, a makeup class (any active group of the site, credit from `GET /students/:id/makeup-credits`, PRESENT/LATE only).
5. `ApiError.extensions` = problem members other than the RFC 9457/standard ones (read only through parsers).
6. List: `GET /attendance` by day with the active site; roll call `GET /attendance/session` WITHOUT `x-site-id` (the API scopes the group; 404 out of scope). Manual records only from today − 60 to today (like the API); for enrolled ACTIVE students without a record. Corrections send the status only when it changed + the reason (3–500, audited).
7. Student QR: fetched only when "Mostrar QR" is pressed, `gcTime: 0` (dropped when hidden), shown as `<img src="data:image/svg+xml…">` of the API SVG (never injected HTML), download as `.svg`. "Generar QR nuevo" (qr `write`) with optional reason 3–200; the old code stops working at once.
8. GENERAL_ADMIN: reads list, roll call, history and QR; no scanner, no manual/correction, no rotation (UX only; the API answers 403 `READ_ONLY_ROLE`).

**Gotchas**
1. A native `<select>` drops a value whose `<option>` is not rendered yet: the manual dialog sets the group again once the options load.
2. The camera hook stops a stream that arrives after unmount (permission prompt still open).
3. Tests mock `@/lib/attendance/use-qr-camera` and call `onCode` directly; `qrKit()` signs real payloads.

**Carry-overs:** F7 → registered `deviceId` on scans, offline roster (`qrKey`), command queue (same `clientRef`), service worker precache of `/admin/escaner`, conflicts tray. F8 → class cancellations UI (credits are already used here). F9 → QR full screen in the portal.
