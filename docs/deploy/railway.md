# Despliegue en Railway (B14)

> Fuente de verdad de la configuración de producción. Railway ya no permite `railway.json` en
> servicios nuevos (Config as Code está obsoleto y deja de leerse el 01-dic-2026), así que cada ajuste se hace en
> el panel o con el conector de Railway **y se anota aquí**. Valores secretos: nunca en este
> archivo, ni en el repo, ni en el chat.
>
> **B26:** el orden paso a paso para instalar una academia nueva (y el script que lo comprueba,
> `scripts/deploy/check-install.mjs`) está en `docs/deploy/primera-instalacion.md`.

## 1. Proyecto

| Ajuste | Valor |
|---|---|
| Workspace / proyecto | `Acadexy` (plan **Pro**, pagos aparte de Alianza Lima) / **un proyecto por academia**: `acq-<INSTANCE_ID>` (B26) |
| Entorno | `production` (sin entornos por PR) |
| Región | US East (Virginia) en todos los servicios; buckets en `iad` |
| Repo | `gafdatec/academia-qr`, rama **`academia/<INSTANCE_ID>`** (su marca, B26; el CI corre en esas ramas), **Wait for CI** activado (se despliega solo si el CI de GitHub pasa) |
| Root directory | `/` en todos los servicios (monorepo; cada Dockerfile se construye desde la raíz) |

## 2. Servicios

| Servicio | Dockerfile | Arranque | Pre-deploy | Healthcheck | Horario (UTC) | Watch paths |
|---|---|---|---|---|---|---|
| `api` | `apps/api/Dockerfile` | (CMD de la imagen) | `node /opt/db/scripts/deploy-db.mjs` | `/api/v1/health/ready` | — | `apps/api/**`, `packages/**`, `pnpm-lock.yaml` |
| `web` | `apps/web/Dockerfile` | (CMD) | — | `/healthz` | — | `apps/web/**`, `packages/shared/**`, `packages/config/**`, `pnpm-lock.yaml` |
| `cron-billing` | `docker/ops/Dockerfile` | `ops.sh billing` | — | — | `5 5 * * *` (00:05 Lima) | `docker/ops/**` |
| `cron-maintenance` | `docker/ops/Dockerfile` | `ops.sh maintenance` | — | — | `30 8 * * *` (03:30 Lima) | `docker/ops/**` |
| `cron-reminders` | `docker/ops/Dockerfile` | `ops.sh reminders` | — | — | `0 13 * * *` (08:00 Lima) | `docker/ops/**` |
| `cron-purge` | `docker/ops/Dockerfile` | `ops.sh purge` | — | — | `10 9 * * *` (04:10 Lima) | `docker/ops/**` |
| `db-backup` | `docker/ops/Dockerfile` | `ops.sh backup` | — | — | `0 7 * * *` (02:00 Lima) | `docker/ops/**` |
| `Postgres` | plantilla `postgres` (18, volumen) | — | — | — | — | — |
| `Redis` | plantilla `redis` (8.2, volumen) | — | — | — | — | — |
| `student-photos` | bucket privado (`iad`) | — | — | — | — | — |
| `db-backups` | bucket privado (`iad`) | — | — | — | — | — |

- Réplicas: 1 por servicio. Reinicio: `ON_FAILURE` (los cron: `NEVER`; Railway reintenta en el siguiente horario).
- El cron mínimo de Railway es cada 5 minutos y la hora puede variar unos minutos: **no hay cron de correos**; la API despacha el outbox tras cada commit y cada 30 s dentro del proceso (`MAIL_AUTO_DISPATCH`). `ops.sh email` existe para uso manual.
- `cron-maintenance` también **borra del bucket `student-photos` las fotos de alumnos eliminados** que quedaron (fallo del bucket al eliminar, o datos anteriores a B16); la salida JSON trae `deletedStudentPhotosRemoved`.
- **B19 · `cron-purge`** (`POST /cron/purge`): avisa al admin del sistema 30 días antes y anonimiza a los alumnos que dejaron la academia hace 2 años (y a sus apoderados sin otros hijos); los pagos guardan al pagador 5 años. Salida JSON solo con conteos (`noticed`, `students`, `guardians`, `payments`, `photoErrors`, `remaining`). Para revisar sin cambiar nada: `POST /cron/purge?dryRun=1`. Si `EMAIL_ENABLED_TEMPLATES` está definido a mano, agregar `RETENTION_NOTICE`. Las copias de seguridad conservan datos anonimizados hasta `BACKUP_RETENTION_DAYS` (30).
- Solo `web` tiene dominio (el sitio de venta está en Cloudflare Pages, §11). La API se alcanza por `http://api.railway.internal:4000` (red privada, WireGuard).

## 3. Variables

**Compartidas del entorno** (Railway las genera con `${{ secret(...) }}`; nadie las ve en texto plano):

| Variable | Valor |
|---|---|
| `JWT_ACCESS_SECRET` | `${{ secret(64, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") }}` |
| `CRON_SECRET` | `${{ secret(64, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") }}` |
| `APP_DB_PASSWORD` | `${{ secret(40, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") }}` |

**`api`**

| Variable | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `4000` |
| `APP_URL` | `https://<INSTANCE_ID>.acadexy.app` (F28: subdominio de la academia en el dominio de GafdaTec, §5) |
| `CLIENT_IP_HEADER` | `x-real-ip` (IP del cliente que el borde de Railway sobrescribe en cada petición) |
| `DATABASE_URL` | `postgresql://alq_app:${{shared.APP_DB_PASSWORD}}@${{Postgres.PGHOST}}:5432/${{Postgres.PGDATABASE}}` |
| `DATABASE_POOL_MAX` | `5` |
| `DIRECT_URL` | `${{Postgres.DATABASE_URL}}` (dueño de la BD; solo lo usa el pre-deploy) |
| `APP_DB_PASSWORD` | `${{shared.APP_DB_PASSWORD}}` |
| `REDIS_URL` | `${{Redis.REDIS_URL}}` (red privada, `redis://…railway.internal`) |
| `JWT_ACCESS_SECRET`, `CRON_SECRET` | `${{shared.…}}` |
| `CRON_SECRET_PREVIOUS` | **B20**, solo durante una rotación de `CRON_SECRET` (§8): el valor anterior, como texto sellado; se borra al terminar |
| `QR_SIGNING_PRIVATE_KEY` | **la genera el usuario** (abajo) y la pega en el panel |
| `STORAGE_DRIVER` | `s3` |
| `S3_ENDPOINT` / `S3_BUCKET` / `S3_REGION` | `${{student-photos.ENDPOINT}}` / `${{student-photos.BUCKET}}` / `${{student-photos.REGION}}` |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | `${{student-photos.ACCESS_KEY_ID}}` / `${{student-photos.SECRET_ACCESS_KEY}}` |
| `S3_URL_STYLE` | `virtual` |
| `MAIL_PROVIDER` | `resend` (**B25**, decisión 55: Resend reemplazó a Mailtrap) |
| `RESEND_API_KEY` | **lo pega el usuario**: clave `re_…` de Resend con permiso *Sending access* limitada al dominio `notificaciones.acadexy.app` (la misma en todas las instalaciones) |
| `MAIL_FROM` | **B21**: nombre de la academia + dirección propia en el subdominio de envío de GafdaTec, con su `INSTANCE_ID` como parte local: `Academia X <academia-x@notificaciones.acadexy.app>`. El nombre es lo que ve la familia en su bandeja (gana sobre `MAIL_FROM_NAME`) |
| `MAIL_REPLY_TO` | **B21**, recomendada: correo **real** de la academia (puede ser Gmail), p. ej. `contacto@academiax.pe`. Las respuestas de las familias le llegan a ella y el pie de los correos invita a responder; sin esta variable el pie dice "no respondas" |
| `SEED_ADMIN_EMAIL` | correo real del administrador de la academia (p. ej. `admin@academiax.pe`) |
| `SEED_ADMIN_PASSWORD` | **temporal**, la pega el usuario; se **borra** después del primer ingreso |
| `INSTANCE_ID` | **B17**, obligatoria: id de esta instalación (`academia-x`, minúsculas, números y guiones); la licencia debe nombrarla |
| `OPS_DATABASE_URL` | **B41**: no definir en `api`. Solo en la terminal del operador para `scripts/academy.mjs` (rol `alq_ops`, activo con `OPS_DB_PASSWORD`) |
| `TENANCY_MODE` | **B40**: no definir (= `dedicated`). `pool` solo en el entorno compartido de B42. `deploy-db.mjs` pone el `INSTANCE_ID` como slug de la academia |
| `PROVISIONING_PUBLIC_KEY` | **PB14**: solo en un pool. Clave pública que imprime `pool:keygen` del Panel Acadexy (no es secreta); sin ella el Panel no puede administrar las academias |
| `LICENSE_PUBLIC_KEY` | **B17**, obligatoria: clave pública de licencias de GafdaTec (la imprime `scripts/license/keygen.mjs`; la misma en todas las instalaciones) |
| `LICENSE_TOKEN` | **B17**, opcional: licencia firmada; se activa al arrancar si es más nueva que la vigente (renovar sin entrar a "Mi plan") |
| `LICENSE_DELIVERY_TOKEN` | **B32**, recomendada: token de entrega de esta instalación (Panel Acadexy → Cobros → Licencia → "Token de entrega"; **secreto**). Con él la tarea diaria recoge y activa sola cada licencia nueva |
| `LICENSE_DELIVERY_URL` | **B32**, opcional: por defecto `https://acadexy.app/api/licencia` |
| `SALES_CONTACT_WHATSAPP` / `SALES_CONTACT_EMAIL` | **B17**, opcionales: por defecto `51916501927` / `contacto@acadexy.app` (**B25**, `PRODUCT` en `@alq/shared`; "Mejorar plan" y copia de la constancia legal) |

Clave QR (en WSL; cambiarla invalida todos los QR):
```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

**`web`** (son *build args*: los rewrites y la CSP se fijan al construir)

| Variable | Valor |
|---|---|
| `API_INTERNAL_URL` | `http://api.railway.internal:4000` |
| `PHOTO_STORAGE_ORIGIN` | `https://<BUCKET>.<host de ENDPOINT>` del bucket `student-photos` (origen de las URLs firmadas) |

**`cron-*`**: `API_INTERNAL_URL=http://api.railway.internal:4000`, `CRON_SECRET=${{shared.CRON_SECRET}}`.

**`db-backup`**: `DIRECT_URL=${{Postgres.DATABASE_URL}}`, `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` = referencias `${{db-backups.…}}`; `BACKUP_RETENTION_DAYS=30`.

**B17 · al desplegar una instalación (nueva o ya en uso):** sin `INSTANCE_ID` y `LICENSE_PUBLIC_KEY` la API **no arranca** en producción. La migración `b17_subscription` inicia la **prueba de 7 días** el día del despliegue: dentro de esos 7 días hay que activar una licencia (con `LICENSE_TOKEN` en `api` o pegándola en "Mi plan" → "Activar licencia" (F22), después de completar "Datos de facturación y contrato"), o el personal queda suspendido (el portal de familias sigue). La licencia debe llevar el documento (`--customer`) que luego se registre en "Datos de facturación y contrato". Si `EMAIL_ENABLED_TEMPLATES` está definido a mano, agregar `LEGAL_ACCEPTANCE` (constancia de aceptación de los documentos legales).

Clave de licencias (una sola vez, en la PC de GafdaTec, **fuera del repositorio**; respaldarla sin conexión):
```bash
node scripts/license/keygen.mjs --out ~/gafdatec/licencias/gafdatec-license.pem   # imprime LICENSE_PUBLIC_KEY
node scripts/license/issue-license.mjs --key ~/gafdatec/licencias/gafdatec-license.pem \
  --instance academia-x --academy "Academia X" --plan BASIC --paid-until 2026-12-31 --customer RUC:20XXXXXXXXX
```

## 4. Base de datos

- El pre-deploy de `api` (`deploy-db.mjs`) corre en cada despliegue: `prisma migrate deploy` (con `DIRECT_URL`), luego `prisma/deploy/roles.sql` (rol `alq_app`: `LOGIN`, **sin `BYPASSRLS` desde B39** —políticas `alq_tenant` por academia—, sin superusuario, sin DDL ni `TRUNCATE`, sin acceso a `_prisma_migrations`; rol `alq_ops` con `BYPASSRLS` y LOGIN solo si existe `OPS_DB_PASSWORD`) y, si existen `SEED_ADMIN_*`, el admin del sistema (`mustChangePassword`; nunca datos demo; nunca pisa uno existente). Si algo falla, el despliegue se detiene y sigue la versión anterior.
- La API trabaja con `alq_app`. El usuario `postgres` solo lo usan el pre-deploy y el backup.

## 5. Dominios y DNS (F28: dominio `acadexy.app` de GafdaTec)

**Acadexy es un producto de Gafda E.I.R.L.** (decisión 55): Gafda es dueña de `acadexy.app` y da a cada academia un subdominio (decisiones 45 y 50). El dominio se compró en Namecheap y su **DNS está en Cloudflare** (plan Free): todos los registros de esta tabla se crean allí. Los registros que apuntan a Railway van **sin proxy** (nube gris) para que Railway emita el certificado. `.app` exige HTTPS (HSTS precargado): Railway emite el certificado de cada dominio.

| Host | Tipo | Valor | Proyecto Railway / servicio |
|---|---|---|---|
| `demo` | CNAME | destino que da Railway | instalación demo / `web` (`INSTANCE_ID=demo`, datos de ejemplo) |
| `<INSTANCE_ID>` | CNAME | destino que da Railway | instalación de la academia / `web` (p. ej. `academia-x.acadexy.app`) |
| `notificaciones` (y `send.notificaciones`, `resend._domainkey.notificaciones`) | los que muestra Resend | MX de rebotes, SPF y DKIM (+ DMARC propio) | correo de envío de todas las instalaciones (abajo) |
| `@` (correo) | MX + TXT de **Cloudflare Email Routing** | los que agrega Cloudflare | `contacto@acadexy.app` → buzón de Gafda (abajo) |
| `_railway-verify…` | TXT | los que muestra Railway (uno por dominio) | — |

**Sitio de venta (`acadexy.app` + `www.acadexy.app`)**: ahora en **Cloudflare Pages** (F30). Ver `docs/deploy/cloudflare-pages.md` para la configuración de dominios (Custom Domains + Redirect Rule 308 `www → apex`). El subdominio `demo.acadexy.app` queda reservado en Cloudflare DNS (sin deploy público; demos por videollamada).

Notas:
- El subdominio de cada academia es su `INSTANCE_ID`, así el remitente (`<INSTANCE_ID>@notificaciones.acadexy.app`), la licencia y la dirección del sistema coinciden. Reservados (no usarlos como `INSTANCE_ID`): `www`, `demo`, `notificaciones`, `api`, `app`, `admin`, `mail`, `panel`, `registro`, `soporte`, `ayuda`, `status`, `static`, `cdn`, `smtp`, `ftp`, `blog`, `docs`.
- Una academia que ya tiene su propia web (como la landing de F14) puede seguir con su dominio y apuntar `sistema.<su dominio>` a su `web`; en ese caso `APP_URL` usa ese dominio.
- En la raíz Railway acepta ALIAS (CNAME flattening); el panel puede dejar el CNAME de `@` en amarillo aunque funcione. No borrar y volver a crear un dominio muchas veces (Let's Encrypt limita 5 certificados por semana).

**Resend (correo de envío, sin buzón; B21 + B25, decisiones 45 y 55):** una sola cuenta de Gafda E.I.R.L. y **un solo subdominio de envío para todas las academias** (`notificaciones.acadexy.app`). Se configura **una vez**: en Resend, *Domains → Add domain* `notificaciones.acadexy.app` (región São Paulo, `sa-east-1`; hecho el 26-nov-2026), y copiar en Cloudflare los registros que muestra (MX y TXT SPF en `send.notificaciones`, TXT DKIM en `resend._domainkey.notificaciones`), sin proxy. Agregar además un DMARC `_dmarc.notificaciones` con `v=DMARC1; p=none` para empezar. El subdominio **no recibe correo de personas**: el MX de `send.` solo sirve para rebotes.
- **Academia nueva:** no se toca el DNS del correo. Basta con `MAIL_FROM` (su nombre + `<INSTANCE_ID>@notificaciones…`), `MAIL_REPLY_TO` (su correo real) y la misma `RESEND_API_KEY`. Resend acepta cualquier dirección dentro del dominio verificado: no hay buzones que crear.
- **No usar el dominio propio de la academia** como remitente: habría que verificar sus DNS en Resend y depender de que los configure bien.
- **Sin duplicados:** la API manda el id de la fila del outbox como `Idempotency-Key` (Resend lo recuerda 24 h): un reintento tras un corte de red no envía dos veces.
- **Una sola reputación:** todas las academias comparten la cuenta y el subdominio. Un envío masivo indebido o muchas direcciones inválidas en una afecta a todas: revisar en Resend (*Emails*, filtrar por remitente o por la etiqueta `template`) los rebotes y quejas por academia.
  Mitigaciones (B21-A MEDIO-03):
  - **Quién recibe:** el sistema solo escribe a los correos de apoderados y personal registrados en esa instalación (nunca listas externas ni campañas), con un correo por alumno y día como máximo (decisión 17).
  - **Revisión semanal:** en Resend, revisar rebotes (*bounced*) y quejas (*complained*) de cada remitente (`<INSTANCE_ID>@…`). Si una supera ~5 % de rebotes o tiene quejas, pedirle que corrija los correos de sus apoderados.
  - **Corte por academia:** si una instalación daña la reputación, poner en ella `EMAIL_ENABLED_TEMPLATES=NONE` (deja de encolar correos al instante; en producción la API exige `MAIL_PROVIDER=resend`) hasta corregirlo. Las demás academias no se tocan.
  - **Clave:** `RESEND_API_KEY` con *Sending access* y solo el dominio de envío, nunca *Full access*; si se filtra en una instalación, revocarla en Resend, crear otra y actualizarla en todas.
- **Plan:** el gratis (3.000/mes y 100 al día, compartidos) no alcanza con varias academias; **Pro** (US$20/mes, 50.000 correos, sin tope diario) cubre unas 50 academias de 80 alumnos (~1.000 correos/mes cada una). Cuenta aparte de la de Alianza Lima (que sigue en Mailtrap).

**Correo de contacto `contacto@acadexy.app` (B25):** es la dirección pública de Acadexy (sitio, "Mejorar plan", documentos legales, copia de la constancia legal). No tiene buzón propio: **Cloudflare Email Routing** la reenvía al Gmail de Gafda (*Email → Email Routing → Routing rules*; Cloudflare agrega solo sus MX y el SPF en la raíz). Las respuestas salen desde el Gmail de Gafda (enviar como `contacto@acadexy.app` exigiría verificar también la raíz `acadexy.app` en un proveedor de envío; opcional).

## 6. Primer despliegue (orden)

1. Crear Postgres, Redis y los buckets; luego `api` (variables + pre-deploy), `web` y los cron (detalle y comprobaciones: `primera-instalacion.md`).
2. Primer despliegue de `api`: el log del pre-deploy debe mostrar `deploy-db: OK` y `system admin created`.
3. Dominios + DNS; esperar el certificado.
4. Ingresar en `https://<INSTANCE_ID>.acadexy.app` con `SEED_ADMIN_EMAIL`, cambiar la contraseña, y **borrar `SEED_ADMIN_PASSWORD`** de `api`.
5. Pruebas en producción (B14-E): escaneo con el celular, modo offline, pago, foto, correo real (B21: llega con el nombre de la academia, el pie invita a responder y la respuesta llega al correo de `MAIL_REPLY_TO`), ejecución manual de cada cron y del backup, restauración de prueba.

## 7. Backups y restauración

- `db-backup` sube cada día `AAAA/MM/DD/alq-<fecha>.dump` (`pg_dump -Fc`, verificado con `pg_restore --list`) al bucket `db-backups` y borra los de más de 30 días. El bucket es aparte: la API no tiene sus credenciales.
- Restaurar (prueba o desastre): crear un Postgres nuevo en el proyecto, descargar el dump con `rclone` (mismas variables `RCLONE_CONFIG_*` que `ops.sh`) desde un servicio temporal basado en `docker/ops/Dockerfile` y ejecutar `pg_restore --no-owner --dbname="$URL_DEL_POSTGRES_NUEVO" alq-….dump`; luego volver a correr `deploy-db.mjs` contra esa base para recrear el rol `alq_app` (también fija su `search_path` con el esquema `extensions`, que el dump no copia). Nunca restaurar encima de la base en uso.

## 8. Rotación de secretos

- `JWT_ACCESS_SECRET`: invalida los tokens de acceso vigentes (duran 15 min); la web los renueva con el token de refresco o pide ingresar de nuevo.
- `APP_DB_PASSWORD`: regenerar la variable compartida y redesplegar `api` (el pre-deploy actualiza la contraseña de `alq_app`).
- `CRON_SECRET` (B20, sin cortes; hacerlo si se filtró o una vez al año):
  1. En `api` → *Variables*, copiar el valor **actual** de `CRON_SECRET` (ojo: está en la variable compartida) y crear `CRON_SECRET_PREVIOUS` con ese valor como **variable sellada**. Desplegar `api`; el log de arranque no debe mostrar errores de configuración (32+ caracteres y distinta de `CRON_SECRET`).
  2. En *Shared Variables*, regenerar `CRON_SECRET` con `${{ secret(64, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") }}` y aplicar los cambios a `api` y a los **cuatro** cron (`cron-billing`, `cron-maintenance`, `cron-reminders`, `cron-purge`; no existe `cron-email`, §2) en el mismo despliegue. Mientras unos tengan el valor nuevo y otros el anterior, la API acepta los dos.
     - **Si el despliegue de algún servicio falla** (build, caída de Railway): corregirlo y redesplegar **ese** servicio antes de seguir. Un cron que quedó con el valor anterior sigue funcionando mientras exista `CRON_SECRET_PREVIOUS`; por eso **nunca** se pasa al paso 5 con un despliegue fallido o pendiente.
  3. Ejecutar a mano `cron-maintenance` (*Run now*; repetirlo en el mismo día no hace nada distinto de su corrida diaria) y revisar su log: `maintenance -> HTTP 200`. No usar `cron-purge` para esta prueba: corre la anonimización de verdad.
  4. **Comprobar los cuatro cron, uno por uno**, antes de borrar nada. Marcar cada uno solo cuando su log muestre una corrida **posterior al paso 2** con `<job> -> HTTP 200`:
     - [ ] `cron-maintenance` (paso 3)
     - [ ] `cron-billing` (`billing -> HTTP 200`, corrida de las 00:05 Lima)
     - [ ] `cron-reminders` (`reminders -> HTTP 200`, 08:00 Lima)
     - [ ] `cron-purge` (`purge -> HTTP 200`, 04:10 Lima; esperar su corrida programada, no usar *Run now*)
     - Si el horario de Railway se saltó una corrida, esperar la siguiente: no hay atajo para `cron-purge`.
     - Además, en los logs de `api` desde el paso 2 **no debe aparecer** `authenticated with CRON_SECRET_PREVIOUS`. Si aparece, el cron nombrado en la línea sigue con el valor anterior: redesplegarlo, desmarcarlo y volver a comprobarlo.
  5. Con los cuatro marcados y sin esas líneas, **borrar `CRON_SECRET_PREVIOUS`** de `api` y desplegar. Desde ahí el valor anterior responde 401. Comprobación final: *Run now* en `cron-maintenance` → `maintenance -> HTTP 200`.
  - Si el secreto se filtró: hacer los pasos el mismo día; `cron-billing`, `cron-reminders` y `cron-maintenance` se pueden correr con *Run now* (repetirlos en el día no duplica cargos, recordatorios ni limpieza); `cron-purge` igual debe esperar su corrida de las 04:10. No dejar `CRON_SECRET_PREVIOUS` más de lo necesario: mientras exista, el valor filtrado sigue sirviendo.
- Bucket: "reset credentials" en Railway; las referencias `${{bucket.…}}` toman los valores nuevos al redesplegar.
- `QR_SIGNING_PRIVATE_KEY`: solo si se filtró; invalida todos los QR (las familias deben volver a abrir el portal).

## 9. Costos (aproximados)

Railway cobra USD 10 por GB de RAM al mes y USD 20 por vCPU al mes, por minuto de uso. En reposo (API ~0,2 GB, web ~0,15 GB, Postgres ~0,1 GB, Redis ~0,02 GB) son unos USD 6–10 al mes por academia. El workspace Acadexy está en **Pro** (USD 20 al mes que incluyen USD 20 de consumo). Los cron cobran solo los segundos que corren. Una prueba no pagada se apaga el día de la suspensión (B29, `scripts/deploy/trial-power.mjs off`, `primera-instalacion.md` §14): solo quedan Postgres y su volumen hasta el borrado del día 22. Buckets: USD 0,015 por GB-mes. Trial: 0,5 GB de RAM por servicio y volúmenes de 0,5 GB; al terminar el trial los servicios se detienen y los buckets quedan inaccesibles hasta pasar a Hobby.

## 10. Notas de seguridad (auditoría B14-B)

- **La API nunca debe tener dominio público.** La IP del cliente sale de `X-Real-IP`, que el borde de Railway sobrescribe en cada petición, y `CLIENT_IP_HEADER=x-real-ip` confía en ella. Si algún día se agrega un dominio público a `api`, cualquiera podría enviar su propio `X-Real-IP` y falsear los límites de peticiones y las IPs de la auditoría: antes habría que quitar `CLIENT_IP_HEADER` (y volver a `TRUST_PROXY`) o poner otro borde delante. Lo mismo si se cambia de proveedor: la variable solo es válida detrás del borde de Railway.
- **`db-backup` tiene la conexión del dueño de la base (`DIRECT_URL`).** `pg_dump` necesita leerlo todo (también `_prisma_migrations` y los objetos del dueño). El servicio no tiene dominio, no recibe tráfico, solo corre unos segundos al día y no tiene credenciales del bucket de fotos. No darle más variables que las de §3, no exponerlo, y rotar `POSTGRES_PASSWORD` si se sospecha de él.
- **`SEED_ADMIN_PASSWORD` es temporal.** Borrarla de `api` justo después del primer ingreso del admin (§6). Mientras exista, la contraseña inicial sigue en las variables del servicio; el admin igual debe cambiarla al entrar (`mustChangePassword`).

## 11. Sitio de Acadexy (GafdaTec, F27 → F30)

El sitio de venta (`apps/site`, `@alq/site`) **se mudó a Cloudflare Pages** (F30). Ver `docs/deploy/cloudflare-pages.md` para la configuración completa (build, dominios, headers, variables, preview).

- **Demo pública**: no hay deployment de `demo.acadexy.app` (F28). Las demos son videollamadas en vivo; el botón del sitio abre WhatsApp. `NEXT_PUBLIC_DEMO_URL` queda vacío. El subdominio `demo.acadexy.app` queda reservado en Cloudflare DNS.
- **DNS**: `acadexy.app` y `www.acadexy.app` son *Custom Domains* en Cloudflare Pages (no ALIAS/CNAME a Railway). La redirección `www → apex` es una **Redirect Rule 308 de zona Cloudflare**. Ver `cloudflare-pages.md`.

## Web de un pool (F40, se usa en B42)

Servicio `web`: variable de compilación `NEXT_PUBLIC_POOL_BASE_HOST=acadexy.app` (además de `API_INTERNAL_URL` y `PHOTO_STORAGE_ORIGIN`) y dominio `*.acadexy.app`. Servicio `api`: `TENANCY_MODE=pool`, `APP_URL=https://acadexy.app`, `TRIAL_SIGNUP_TOKEN`. En una instalación dedicada ninguna de estas variables existe.
