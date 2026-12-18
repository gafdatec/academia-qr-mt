# El pool de Acadexy en Railway (B42)

> **Todavía no:** la cuenta de Railway de Acadexy se crea al terminar el roadmap (decisión del 17-dic-2026; su prueba dura 30 días). Hasta entonces el pool se prueba en la PC (`docs/modules/f40-f41-pool-web.md`, "Probarlo en la PC"), y `POOL_SIGNUP_TOKEN` no se define en Cloudflare Pages.

Un solo despliegue para muchas academias: `https://<subdominio>.acadexy.app`. Una instalación dedicada sigue con `primera-instalacion.md`. Pasar una dedicada al pool: `mover-a-pool.md`.

El comprobador solo **lee** y nunca imprime un secreto: `node scripts/deploy/check-pool.mjs vars` y `verify`. Seguir solo con `RESULT: PASS`.

## 0. Antes de empezar (sin esto no se abre)
- [x] El abogado aprobó los documentos **1.2** (`packages/shared/src/legal/v1-2.ts`) y el aviso del registro **registro-1.1** (`apps/site/src/content/signup-privacy.ts`): 17-dic-2026.
- [ ] El código multitenant ya está en `main` de `academia-qr` con el CI verde. Railway despliega **ese** repositorio, nunca `academia-qr-mt`.
- [x] Rige la versión 1.2 desde el 17-dic-2026. La 1.1 promete "su propia instalación": con ella no se recibe a nadie en el pool (`verify --academy` lo revisa).

## 1. Proyecto
Workspace **Acadexy** (Pro), proyecto `acadexy-pool`, entorno `production`, región US East. Repo `gafdatec/academia-qr`, rama `main`, *Wait for CI*. Los mismos servicios, Dockerfiles, horarios, healthchecks y watch paths de `railway.md` §2: `api`, `web`, los cuatro `cron-*`, `db-backup`, Postgres 18, Redis 8.2 y los buckets `student-photos` y `db-backups`. La `api` **no** lleva dominio público.

## 2. Variables
Las de `railway.md` §3, con estas diferencias:

| Servicio | Variable | Valor |
|---|---|---|
| `api` | `TENANCY_MODE` | `pool` |
| `api` | `APP_URL` | `https://acadexy.app` (sin subdominio) |
| `api` | `INSTANCE_ID` | `acadexy-pool` (solo nombra el despliegue) |
| `api` | `DATABASE_POOL_MAX` | `10` |
| `api` | `MAIL_FROM` | `Acadexy <acadexy@notificaciones.acadexy.app>`: cada academia envía desde `<subdominio>@` ese dominio |
| `api` | `PROVISIONING_PUBLIC_KEY` | la imprime `pnpm --filter @acp/api pool:keygen` en el Panel |
| `api` | `TRIAL_SIGNUP_TOKEN` | secreto propio: `openssl rand -base64 48` |
| `api` | `QR_SIGNING_PRIVATE_KEY` | clave **nueva** (`railway.md` §3). Cambiarla después invalida los QR de **todas** las academias: guardar una copia sin conexión |
| `web` (build) | `NEXT_PUBLIC_POOL_BASE_HOST` | `acadexy.app` |

**No se definen:** `SEED_ADMIN_*` (el pre-deploy se detiene), `LICENSE_TOKEN`, `LICENSE_DELIVERY_TOKEN`, `DEPLOYMENT_ACADEMY_SLUG`, `MAIL_REPLY_TO`, `MAIL_FROM_NAME`, `OPS_DATABASE_URL`, `OPS_DB_PASSWORD` (esta última solo mientras se traslada una academia).

Comprobar: `railway link` (proyecto `acadexy-pool`) y `node scripts/deploy/check-pool.mjs vars`.

## 3. Primer despliegue
El log del pre-deploy de `api` debe decir `role alq_app ready` e `internal academy of the pool set`. Esa academia (`pool-interno`, cerrada) queda a propósito: con ella, una consulta que olvide su academia falla en vez de adivinar. No aparece en el Panel.

## 4. Dominio comodín
1. Railway → `web` → *Settings → Networking → Custom Domain*: `*.acadexy.app`, puerto del servicio. Railway muestra **dos CNAME** (`*` y `_acme-challenge`) y **un TXT** de verificación: sin el TXT un comodín no se verifica.
2. Cloudflare → DNS: crear los tres, los CNAME como **Solo DNS** (nube gris). Si hay registros CAA, deben permitir `letsencrypt.org`.
3. No tocar los registros que ya existen: `@`, `www`, `notificaciones`, `send.notificaciones`, `resend._domainkey.notificaciones` y los de una dedicada. Un registro explícito gana sobre el comodín.
4. Esperar el certificado. Luego mirar en Cloudflare → *SSL/TLS → Edge Certificates* que el certificado del sitio siga **Active** (usa el mismo nombre `_acme-challenge`).
5. `node scripts/deploy/check-pool.mjs verify` → PASS, con un WARN porque aún no hay academias.

## 5. Panel
`apps/api/.env` del Panel: `POOL_API_URL=https://app.acadexy.app` y `POOL_SIGNING_KEY_FILE`. En "Pool" → "Actualizar" debe responder sin error y con la lista vacía.

Crear desde el Panel una academia propia de prueba (p. ej. `prueba-gafda`) y recorrer: correo de acceso, contraseña, alumno con foto, QR, escaneo con el celular con y sin internet, pago, correo a un apoderado, suspender, reactivar, copia y borrado. Después: `node scripts/deploy/check-pool.mjs verify --academy prueba-gafda`.

## 6. Cron, copias y restauración
- Ejecutar a mano (*Run now*) `cron-billing`, `cron-reminders` y `cron-maintenance`: `HTTP 200` con `academiesFailed: 0`. `cron-purge` espera su horario.
- Ejecutar `db-backup` y **restaurar ese dump** en un Postgres aparte (`railway.md` §7) antes de recibir a la primera academia real.
- Volver atrás una sola academia: restaurar el dump en un Postgres temporal, `academy.mjs export` de esa academia, borrarla del pool e `import`.

## 7. Abrir el registro automático (lo último)
1. Cloudflare Pages: `POOL_API_URL`, `POOL_SIGNUP_TOKEN` y la regla de límite con `/api/registro/confirmar` (`cloudflare-pages.md`, "Prueba inmediata").
2. Registrar una academia real de prueba en `acadexy.app/registro` y seguirla hasta el Panel.

**Cerrar el registro sin tocar el pool:** borrar `POOL_SIGNUP_TOKEN` en Pages y redesplegar; el registro vuelve al camino de siempre (correo y bandeja del Panel).

## 8. Correos por plan
Por mes calendario: prueba 1 000, Básico 3 000, Estándar 10 000, Ilimitado 40 000 (`packages/shared/src/email-quota.ts`; también están en los Términos 2.5). Aviso al 80 % y al 100 %. Al agotarse, los avisos a las familias quedan solo en el portal; contraseña, bienvenida y documentos legales siguen saliendo. La cuenta de Resend es una sola: revisar su consumo total cada semana y subir de plan antes de llegar al tope.

## 9. Si algo sale mal
| Situación | Qué hacer |
|---|---|
| Un despliegue falla | Railway mantiene el anterior; el pre-deploy no deja migraciones a medias |
| La versión nueva tiene un error | *Rollback* en `api` y `web` al despliegue anterior (las migraciones solo agregan) |
| Una academia daña la reputación del correo | Panel → su ficha → apagar correos |
| Sospecha de cruce de datos entre academias | Detener `web`, guardar los logs, avisar a las academias en 24 h (DPA 3.5) |
| Se filtró la clave del Panel | `pool:keygen` nueva y cambiar `PROVISIONING_PUBLIC_KEY`; la anterior deja de valer al desplegar |
