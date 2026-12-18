# B41 · Servicios por academia (Redis, cron, correo, archivos, QR v2, exportar/importar/borrar) — repo `academia-qr-mt`

**Alcance (ADR-0001 §6, fase 5).** Todo lo que corre fuera de una pantalla queda separado por academia en un *pool*. Una instalación dedicada no cambia: mismo QR (ALQR1), mismo remitente, mismos cron. Única diferencia: las fotos **nuevas** se guardan bajo `academies/<id>/`.

## Migración `20261218000000_b41_academy_services`
- `academies.emails_enabled` (corte de correo por academia) y `academies.qr_legacy_public_key`.
- Tabla `academy_jobs` (PK `academy_id, job`): reserva (`lease_until`), día hecho (`completed_on`), fallos seguidos. Solo la usa el pool.
- CHECK de `students.photo_path`: clave nueva atada a la academia **y** al alumno de la fila; la antigua `students/…` sigue válida.
- `alq_academies_for_job` / `alq_academies_with_due_email` (SECURITY DEFINER): la API pregunta **qué** academias tienen trabajo y recibe solo id, subdominio y nombre. Desvío del ADR: el cron **no** usa `alq_ops`; así la API nunca tiene una credencial con BYPASSRLS.
- `alq_academy_purge_allowed`: `audit_logs`, `legal_acceptances` y `charge_reminders` solo dejan borrar con la academia en `DELETING`, el ajuste `alq.academy_purge` de esa academia y un rol distinto de `alq_app`.

## Piezas
- **Redis:** toda clave es `a:<academyId>:…` (`academyKey`, o `scopedKey` para contadores que también existen sin academia). Los límites por IP, usuario y correo se cuentan por academia. Fuera solo `academy:slug:<slug>` (ahora `id|nombre`) y el límite del cron.
- **Cron (`AcademyJobs`, `@PoolJob()`):** en un pool, `POST /cron/<job>` **sin** `X-Academy` recorre las academias (una vez por academia y día de Lima, 240 s por llamada) y responde `PoolRunResultDto`. Un fallo no detiene al resto y se reintenta en la siguiente llamada. `ops.sh` repite mientras quede algo (`academiesPending`) y reintenta 2 veces los fallos; si persisten, termina con error. **Con** `X-Academy` corre siempre y solo para esa academia. Subdominio equivocado → 404. `purge?dryRun=1` exige `X-Academy`.
- **Correo:** tras cada commit sale el de esa academia; cada 30 s (y con `/cron/email`) el de todas las que tengan pendientes, un lote de 50 por academia y vuelta. Remitente `"<nombre>" <slug@dominio de MAIL_FROM>`, `reply_to` de la fila, nombre en cabecera y pie. `MAIL_REPLY_TO` y `MAIL_FROM_NAME` no se usan en un pool.
- **Nombre de la academia:** `academyName(config)` (nunca `BRAND.name`) en correos, WhatsApp y textos legales.
- **Archivos:** `academyObjectKey()` construye la clave; `assertObjectKey()` rechaza la de otra academia en todos los drivers. El driver local firma con el subdominio.
- **QR v2:** `ALQR2.<academia>.<alumno>.<versión>.<firma>`; clave Ed25519 por academia = HKDF-SHA256 de `QR_SIGNING_PRIVATE_KEY` con `alq:qr:v2:<academyId>`. Un código de otra academia responde `QR_INVALID`. Los ALQR1 de una dedicada trasladada siguen valiendo con `qr_legacy_public_key` (`QrVerifier`); renovar el QR los revoca.

## Exportar, importar y borrar una academia
`packages/database/scripts/academy.mjs` (en la imagen de la API: `/opt/db/scripts/academy.mjs`), con `OPS_DATABASE_URL` (`alq_ops`) o `DIRECT_URL`:
```
node scripts/academy.mjs list
node scripts/academy.mjs export --slug <slug> --file a.ndjson.gz [--redact]
node scripts/academy.mjs verify --file a.ndjson.gz
node scripts/academy.mjs import --file a.ndjson.gz --slug <subdominio> --name "<nombre comercial>"
node scripts/academy.mjs mark-deleting --slug <slug> --confirm <slug>
node scripts/academy.mjs delete --slug <slug> --confirm <slug> --file a.ndjson.gz   # o --without-copy
```
- Las tablas y su orden salen del catálogo de la base: una tabla nueva entra sola.
- Conserva los ids. Cada tabla lleva conteo y SHA-256; la importación relee todo y compara antes del commit; exige la misma estructura en ambos lados.
- **No** viajan sesiones, enlaces de contraseña ni `academy_jobs`; los correos en cola salen como `CANCELLED` (`ACADEMY_MOVED`) para no enviarse dos veces.
- Al exportar una dedicada con `QR_SIGNING_PRIVATE_KEY` en el entorno se incluye su clave **pública** de QR. La última licencia ALQL1 llena `plan`, `student_limit` y `paid_until`.
- `delete` exige `DELETING` y un archivo que coincida exactamente con lo que hay (si algo cambió: exportar otra vez). Esperar 1 minuto tras `mark-deleting` (caché del subdominio).
- `--redact` quita los hashes de contraseña: sirve para entregar, no para importar ni como respaldo.
- **El archivo contiene datos personales de menores** (modo 0600): desde B42 sale cifrado con `ACADEMY_FILE_KEY`; borrarlo al terminar.

**Fotos** (el comando no las toca), con `rclone` y las variables del bucket como en `ops.sh`:
- dedicada → pool: `rclone copy src:<bucket>/students dst:<bucket>/academies/<id>/students` y `rclone copy src:<bucket>/academies/<id> dst:<bucket>/academies/<id>`.
- después de `delete`: `rclone purge dst:<bucket>/academies/<id>`. Es obligatorio: son fotos de menores.

## Límites (siguientes tareas)
- **F40 (hecho, `f40-f41-pool-web.md`):** el escáner debe usar `checkQrForAcademy(qr, key)` de `@alq/shared` (`ok` / `other-academy` / `invalid`) y aceptar `ALQR2` en el lector USB (`keyboard-wedge.ts` solo reconoce `ALQR1`). Hasta entonces la web valida ALQR2 con cámara, pero rechaza en local los ALQR1 heredados.
- **F40 (hecho):** el color de los correos sigue siendo el de la marca del build.
- **PB14 (hecho, `pb14-provisioning.md`; el Panel avisa):** cambiar `academies.name` cambia el texto de los documentos legales y por lo tanto pide aceptarlos otra vez (14 días): avisarlo en el Panel. Al importar una dedicada, usar `--name` igual a su `BRAND.name` para conservar las aceptaciones.
- **B42 (hecho, `b42-pool-release.md`):** cuota de correos por plan, archivo cifrado y copia de fotos (`ops.sh photos-copy`). Cambiar `QR_SIGNING_PRIVATE_KEY` del pool invalida los QR de todas las academias.
