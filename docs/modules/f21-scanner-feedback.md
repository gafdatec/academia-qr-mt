# F21 — Scanner answers in sight + USB / Bluetooth readers (`apps/web`)

**Status: CLOSED (2026-11-19).** verify-f21 RESULT: PASS (47 Playwright). Audit F21-B: RESULT: PASS. Design `tareas/F21-diseno.md` + decision 32. Web only: no API, schema or dependency changes. Base: F20 (408f346).

**Why (user test on a phone, 19-nov-2026):** the camera filled the screen, the result card was below it, a good reading only buzzed (iPhone browsers cannot vibrate) and the first reading was silent (no touch yet). The admin read one student 6 times without noticing (the API never duplicated).

**Answer over the camera** (`escaner/scan-flash.tsx`, pure `lib/attendance/scan-flash.ts`)
- `flashOf(outcome)` → tone, title, student, detail, debt, `sticky`, `cue`. Green "Asistencia registrada" (1.5 s), amber "Tardanza registrada" (2 s), blue "Ya tenía asistencia" (2.5 s), "Guardado en el celular" offline (2 s) close by themselves or with a touch. An overdue fee (new record) and every refusal / no-class / error wait for **"Entendido"** (user decision 1). The red enrollment alarm (F16) keeps its own full-screen dialog (no flash). Titles differ from the result card below on purpose (tests and screen readers).
- The camera is paused while a flash shows. `ScanCounter` ("6 registrados") over the camera corner counts new records of the session.
- Sounds (`scanner-sound.ts` `playCue`, Web Audio, no files): success / again / debt / error / alarm; vibration per cue in `use-scan-feedback.ts`. The "Sonido" switch now covers every tone (default on).

**Camera** (`camera-view.tsx`): opens only with "Empezar a escanear" (that touch unlocks the audio), screen kept on while scanning (`lib/use-screen-awake.ts`, shared with the family QR), 42dvh tall on phones (square from 640 px), "Pausar cámara" as an icon in the corner. Compact header on phones (icon buttons, names for screen readers).

**Repeats** (`lib/attendance/repeat-guard.ts`): same text within 2 s → ignored; after a recorded / already recorded answer, the same code within 30 s → ONE local "Ya leído hace N s" (no request, user decision 2), later repeats ignored; after 30 s it goes to the API (ALREADY_RECORDED). Refusals/errors only get the 2 s window. "Siguiente alumno" of the alarm clears it.

**USB / Bluetooth readers** (`lib/attendance/keyboard-wedge.ts`, `escaner/use-keyboard-scanner.ts`): keyboard-mode readers type the code and Enter/Tab. A burst of ≥ 20 chars with ≤ 50 ms between keys is a reading (≤ 512 chars; longer bursts are dropped whole); typing in fields, Ctrl/Alt/Meta and slow typing are not. The text goes to the SAME pipeline as the camera (local Ed25519 check, clientRef, offline queue, flash). Its Enter is `preventDefault`ed so it never presses the focused button. While a flash waits for "Entendido" (or a dialog/alarm is open) a reader read is not sent: error tone + "Toca «Entendido» para seguir leyendo QR.". Codes typed with another keyboard language (`ALQR1` + `'`, `?`, `/`…) or Caps Lock (`alqr1…`) get specific messages. Header chip "Lector USB listo" / "Haz clic aquí para usar el lector" on fine-pointer devices (window focus).

**Tests:** unit `lib/attendance/scanner-f21.spec.ts` (wedge, layout/caps, repeat guard, flashes); components `escaner/scanner-feedback.spec.tsx` (start button + audio unlock, flash/sound/vibration/counter, debt waits for Entendido, local repeat without request, reader pipeline, forged code by reader, layout and Caps Lock messages, blocked read, typing in a field); `scanner-offline.spec.tsx` updated. Playwright: `scanner.spec.ts` (phone: "Empezar a escanear", flash + counter in the viewport of a Pixel 7, repeat without a second POST) and new `reader.spec.ts` (desktop: reader typing at 5 ms/key records once; slow typing is ignored). The e2e fixture now carries `scanQr`.

**Gotchas**
1. Browsers allow sound only after a user gesture: the start button (camera) or the reader's own keystrokes (USB) unlock it; the very first USB reading of a session may still be silent.
2. The reader must use the same keyboard language as the computer (or US + US). Readers configured with a suffix other than Enter/Tab are not recognised.
3. Colors: new tokens `success-solid` / `warning-solid` / `info-solid` (white text, contrast pairs in `lib/theme/contrast.spec.ts`).
