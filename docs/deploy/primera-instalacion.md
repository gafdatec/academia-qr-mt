# Primera instalación de una academia en Railway (B26)

> Procedimiento para el día en que una academia compra (o empieza la prueba asistida de 7 días).
> La configuración de referencia (servicios, variables, DNS, backups, rotación) está en
> `docs/deploy/railway.md`; esta guía dice **en qué orden** hacerlo y **cómo comprobarlo**.
> Valores secretos: nunca en este archivo, en el repositorio ni en el chat.

**Tiempo:** unas 2 horas la primera vez (la mitad es esperar compilaciones y el certificado), menos de 1 hora desde la segunda.
**Regla:** nada se crea en Railway hasta que la academia pagó o aceptó la prueba asistida. El primer despliegue de la API **inicia la prueba de 7 días** (migración `b17_subscription`): anota esa fecha.

## Resumen

| Paso | Qué | Comprobación |
|---|---|---|
| 0 | Una sola vez: workspace Pro, clave de Resend, clave de licencias, herramientas | `preflight` |
| 1 | Datos de la academia | ficha de la instalación |
| 2 | Elegir el `INSTANCE_ID` | `preflight <id>` |
| 3 | Rama de marca `academia/<id>` | CI verde en la rama |
| 4 | Proyecto de Railway (servicios y variables) | `vars <id>` |
| 5 | Primer despliegue | log `deploy-db: OK` |
| 6 | Subdominio y certificado | `verify <id>` |
| 7 | Correo | `mail <id>` |
| 8 | Primer ingreso y entrega | `vars <id> --after-login` |
| 9 | Licencia o prueba | "Mi plan" |
| 10 | Cron y backup (al día siguiente) | logs `HTTP 200` y `backup: OK` |

El script `scripts/deploy/check-install.mjs` solo **lee** (Railway, DNS, la web y Resend): nunca cambia nada ni imprime un secreto. `PASS` = bien, `WARN` = revisar, `FAIL` = corregir antes de seguir. Termina con `RESULT: PASS` cuando no hay ningún `FAIL`.

---

## 0. Una sola vez (antes o en la primera venta)

1. **Herramientas en WSL**: Node 24 (`node -v`), el repositorio al día (`git pull` en `main`) y la CLI de Railway:
   ```bash
   bash <(curl -fsSL railway.com/install.sh)
   railway login
   ```
2. **Workspace de Railway "Acadexy" en plan Pro** (decisión: mismo usuario que Alianza Lima, workspace y pagos aparte; Alianza Lima sigue en Hobby). Se crea **con la primera venta**, no antes. Pro cuesta USD 20 al mes, que incluyen USD 20 de consumo; cada academia consume unos USD 8.
   - En el workspace: *Settings → Usage* → pon una alerta de gasto (p. ej. USD 40) para enterarte si algo se dispara.
   - Conecta la GitHub App de Railway solo al repositorio `gafdatec/academia-qr`.
3. **Clave de Resend** (el dominio `notificaciones.acadexy.app` ya está verificado en la región São Paulo). En Resend → *API Keys → Create*: nombre `acadexy-instalaciones`, permiso **Sending access**, dominio `notificaciones.acadexy.app`. Se muestra una sola vez: guárdala en tu gestor de contraseñas. Es **la misma clave para todas las academias**; nunca uses una con *Full access* (el comando `mail` lo comprueba).
4. **Clave de licencias** de GafdaTec. Si todavía no existe:
   ```bash
   mkdir -p ~/gafdatec/licencias
   node scripts/license/keygen.mjs --out ~/gafdatec/licencias/gafdatec-license.pem   # imprime LICENSE_PUBLIC_KEY
   ```
   Respáldala sin conexión (USB). Si se pierde, no se pueden emitir licencias para las instalaciones existentes. `LICENSE_PUBLIC_KEY` es la misma en todas.
5. Comprobación general (usa un id de ejemplo):
   ```bash
   node scripts/deploy/check-install.mjs preflight ensayo --license-key ~/gafdatec/licencias/gafdatec-license.pem
   ```
   Debe dar `PASS` en los registros de Resend (DKIM, MX y SPF), el sitio y la clave de licencias.

### Ensayo sin gastar (recomendado antes de la primera venta)

- `preflight ensayo` (arriba): prueba DNS, Resend y herramientas.
- Contra tu instalación local con build de producción (`pnpm build`, luego `pnpm --filter api start` y `pnpm --filter web start`):
  ```bash
  node scripts/deploy/check-install.mjs verify ensayo --url http://localhost:3000
  ```
  En local se saltan DNS, certificado y borde de Railway; el resto (salud, cabeceras, cron, rutas privadas) debe dar `PASS`.
- Prueba la rama de marca (paso 3) con una academia ficticia en una rama local y **no la subas**.

---

## 1. Datos de la academia

Solo lo indispensable (los locales, horarios, cuotas, alumnos y apoderados los carga la academia):

- Nombre comercial completo, nombre corto, subtítulo (opcional) e iniciales (1 a 3 letras).
- Color principal (hex) y logo (SVG o PNG transparente), con permiso de uso.
- Correo del administrador del sistema (será `SEED_ADMIN_EMAIL`).
- Correo real de la academia para las respuestas de las familias (`MAIL_REPLY_TO`; puede ser Gmail).
- Plan elegido y documento de quien paga (RUC o DNI): va en la licencia y debe coincidir con "Datos de facturación y contrato".

**Ficha de la instalación** (cópiala en tu registro de clientes):

| Campo | Valor |
|---|---|
| Academia | |
| `INSTANCE_ID` / subdominio | `<id>` / `<id>.acadexy.app` |
| Proyecto Railway | `acq-<id>` (workspace Acadexy) |
| Rama | `academia/<id>` |
| Primer despliegue (= inicio de la prueba) | |
| Fin de la prueba (día 7) | |
| Apagado si no paga (día 8, §14) | |
| Borrado si no paga (día 22) | |
| Plan / pagado hasta | |

## 2. Elegir el `INSTANCE_ID`

Minúsculas, números y guiones (p. ej. `los-andes`). Es el subdominio, la parte local del remitente (`los-andes@notificaciones.acadexy.app`) y el id de la licencia: **no se cambia después**. Reservados: `www`, `demo`, `notificaciones`, `api`, `app`, `admin`, `mail`, `panel`, `registro`, `soporte`, `ayuda`, `status`, `static`, `cdn`, `smtp`, `ftp`, `blog`, `docs`.

```bash
node scripts/deploy/check-install.mjs preflight los-andes --license-key ~/gafdatec/licencias/gafdatec-license.pem
```

Todo en `PASS`, salvo `WARN rama academia/los-andes` (se crea en el paso 3). Si el subdominio "ya tiene un registro", detente: puede ser otra academia.

## 3. Rama de marca `academia/<id>`

La marca vive en `packages/shared/src/brand.ts` (`docs/BRANDING.md`). Cada academia tiene su rama; Railway despliega esa rama y el CI corre en ella (sin CI verde, *Wait for CI* no despliega).

```bash
cd ~/projects/academia-qr
git fetch origin && git switch -c academia/los-andes origin/main
# 1. Edita BRAND_CONFIG en packages/shared/src/brand.ts (nombre, corto, subtítulo, iniciales, color, logo)
# 2. Copia el logo a apps/web/public/brand/ (o deja logo: null)
pnpm --filter @alq/shared build
node scripts/brand/sync-brand-css.mjs          # regenera los colores por defecto de globals.css
pnpm --filter web test                          # paleta, contraste y textos con la marca nueva
git add -A && git commit -m "chore(brand): los-andes"
git push -u origin academia/los-andes
```

- Espera el CI **verde** de la rama en GitHub *Actions* antes del paso 5.
- **Nunca** se fusiona una rama de academia en `main`. `main` es la base; las ramas solo cambian `brand.ts`, el logo y `globals.css`.
- **Guardia de ramas (B27, decisión 58).** Sin reglas de GitHub (el plan gratis no las aplica en repos privados), dos controles cuidan `main` y `academia/*`:
  - **Hook `pre-push`** (lefthook, se instala con `pnpm install`; si acabas de clonar o actualizar, `pnpm exec lefthook install`): bloquea en tu PC borrar o reescribir (`--force`) esas ramas, subir a `main` commits de una rama de academia y subir una rama de academia que cambie algo fuera de la marca. Si dice *corre "git fetch origin"*, hazlo y repite el push.
  - **Job `branch-guard` del CI** (no se salta con `--no-verify`): repite los controles en GitHub. En una rama de academia, si falla, el CI queda rojo y Railway **no despliega**. En `main` es una alarma: el cambio ya subió y se corrige con un commit nuevo (`git revert`), nunca con `--force`.
  - Si una rama de academia necesita otro cambio (código, dependencias), ese cambio va primero en `main`; luego se fusiona `main` en la rama (§12).

## 4. Proyecto de Railway

En el workspace **Acadexy**: *New Project → Empty project*, nombre `acq-<id>`, entorno `production`. Región **US East (Virginia)** en todos los servicios. Crea en este orden:

1. **Postgres** (plantilla, versión 18) y **Redis** (plantilla, 8.2).
2. **Buckets** privados `student-photos` y `db-backups` (región `iad`).
3. **Shared Variables** del entorno (Railway genera los valores; nadie los ve):
   ```
   JWT_ACCESS_SECRET=${{ secret(64, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") }}
   CRON_SECRET=${{ secret(64, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") }}
   APP_DB_PASSWORD=${{ secret(40, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") }}
   ```
4. **Servicios desde GitHub** (`gafdatec/academia-qr`, rama **`academia/<id>`**, root `/`, *Wait for CI* activado). La Dockerfile de cada uno se indica con la variable `RAILWAY_DOCKERFILE_PATH`.

| Servicio | `RAILWAY_DOCKERFILE_PATH` | Settings → Deploy | Healthcheck | Cron (UTC) | Reinicio |
|---|---|---|---|---|---|
| `api` | `apps/api/Dockerfile` | Pre-deploy: `node /opt/db/scripts/deploy-db.mjs` | `/api/v1/health/ready` | — | On failure |
| `web` | `apps/web/Dockerfile` | — | `/healthz` | — | On failure |
| `cron-billing` | `docker/ops/Dockerfile` | Start: `ops.sh billing` | — | `5 5 * * *` | Never |
| `cron-maintenance` | `docker/ops/Dockerfile` | Start: `ops.sh maintenance` | — | `30 8 * * *` | Never |
| `cron-reminders` | `docker/ops/Dockerfile` | Start: `ops.sh reminders` | — | `0 13 * * *` | Never |
| `cron-purge` | `docker/ops/Dockerfile` | Start: `ops.sh purge` | — | `10 9 * * *` | Never |
| `db-backup` | `docker/ops/Dockerfile` | Start: `ops.sh backup` | — | `0 7 * * *` | Never |

Watch paths como en `railway.md` §2. Ningún servicio salvo `web` tiene dominio público (la API nunca: §10 de `railway.md`).

### Variables (pestaña *Variables → Raw Editor*)

Reemplaza `<id>`, `<Nombre de la academia>` y los correos. Las líneas marcadas `PEGAR` se escriben en el panel como **variable sellada** (*Seal*), nunca aquí ni en el chat.

**`api`**
```
RAILWAY_DOCKERFILE_PATH=apps/api/Dockerfile
NODE_ENV=production
PORT=4000
APP_URL=https://<id>.acadexy.app
CLIENT_IP_HEADER=x-real-ip
DATABASE_URL=postgresql://alq_app:${{shared.APP_DB_PASSWORD}}@${{Postgres.PGHOST}}:5432/${{Postgres.PGDATABASE}}
DATABASE_POOL_MAX=5
DIRECT_URL=${{Postgres.DATABASE_URL}}
APP_DB_PASSWORD=${{shared.APP_DB_PASSWORD}}
REDIS_URL=${{Redis.REDIS_URL}}
JWT_ACCESS_SECRET=${{shared.JWT_ACCESS_SECRET}}
CRON_SECRET=${{shared.CRON_SECRET}}
STORAGE_DRIVER=s3
S3_ENDPOINT=${{student-photos.ENDPOINT}}
S3_BUCKET=${{student-photos.BUCKET}}
S3_REGION=${{student-photos.REGION}}
S3_ACCESS_KEY_ID=${{student-photos.ACCESS_KEY_ID}}
S3_SECRET_ACCESS_KEY=${{student-photos.SECRET_ACCESS_KEY}}
S3_URL_STYLE=virtual
MAIL_PROVIDER=resend
MAIL_FROM=<Nombre de la academia> <<id>@notificaciones.acadexy.app>
MAIL_REPLY_TO=<correo real de la academia>
INSTANCE_ID=<id>
LICENSE_PUBLIC_KEY=<la que imprimió keygen.mjs>
SEED_ADMIN_EMAIL=<correo del administrador>
```
Selladas (PEGAR): `QR_SIGNING_PRIVATE_KEY` (nueva para cada academia: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`; nunca reutilices la de otra), `RESEND_API_KEY` (paso 0.3) y `SEED_ADMIN_PASSWORD` (temporal, mínimo 12 caracteres; se la das al admin por WhatsApp y se borra en el paso 8).

**`web`** (son *build args*: si cambian, hay que volver a construir)
```
RAILWAY_DOCKERFILE_PATH=apps/web/Dockerfile
API_INTERNAL_URL=http://api.railway.internal:4000
PHOTO_STORAGE_ORIGIN=https://<BUCKET>.<host de ENDPOINT>
```
`PHOTO_STORAGE_ORIGIN` = origen de las URLs firmadas del bucket `student-photos` (sin barra final): mira `BUCKET` y `ENDPOINT` en las variables del bucket.

**`cron-billing`, `cron-maintenance`, `cron-reminders`, `cron-purge`**
```
RAILWAY_DOCKERFILE_PATH=docker/ops/Dockerfile
API_INTERNAL_URL=http://api.railway.internal:4000
CRON_SECRET=${{shared.CRON_SECRET}}
```

**`db-backup`**
```
RAILWAY_DOCKERFILE_PATH=docker/ops/Dockerfile
DIRECT_URL=${{Postgres.DATABASE_URL}}
BACKUP_S3_ENDPOINT=${{db-backups.ENDPOINT}}
BACKUP_S3_BUCKET=${{db-backups.BUCKET}}
BACKUP_S3_REGION=${{db-backups.REGION}}
BACKUP_S3_ACCESS_KEY_ID=${{db-backups.ACCESS_KEY_ID}}
BACKUP_S3_SECRET_ACCESS_KEY=${{db-backups.SECRET_ACCESS_KEY}}
BACKUP_RETENTION_DAYS=30
```

**No pongas:** `SEED_DEMO`, `SWAGGER_ENABLED`, `CRON_SECRET_PREVIOUS` (solo en una rotación), `EMAIL_ENABLED_TEMPLATES` (sin ella van todas las plantillas), nada de `MAILTRAP_*`.

### Comprobar las variables (antes de desplegar)

```bash
railway link            # workspace Acadexy → acq-<id> → production
node scripts/deploy/check-install.mjs vars los-andes
```
Lee las variables con la CLI y solo imprime nombres. Las selladas no se pueden leer: salen como `WARN … falta o es una variable sellada`; confírmalas en el panel. `WARN SEED_ADMIN_PASSWORD` es normal hasta el paso 8. Corrige todo `FAIL` (p. ej. un cron con otro `CRON_SECRET`, `MAIL_FROM` sin el id).

## 5. Primer despliegue

1. Aplica los cambios del proyecto (*Deploy*). Si *Wait for CI* queda esperando y el CI de la rama ya está verde, usa *Ctrl+K → Deploy Latest Commit*.
2. Log del **pre-deploy** de `api`: debe mostrar `deploy-db: OK` y la creación del admin del sistema. Si falla, el despliegue se detiene; revisa el mensaje (casi siempre una variable).
3. Log de arranque de `api`: sin `Invalid environment configuration`. Ese error lista **solo nombres** de variables y la regla que no cumplen.
4. Anota en la ficha la fecha y hora: empezó la prueba de 7 días.

## 6. Subdominio y certificado

1. `web` → *Settings → Networking → Custom Domain* → `<id>.acadexy.app`, puerto **3000**.
2. Railway muestra un **CNAME** (`xxxx.up.railway.app`) y un **TXT** de verificación. En Cloudflare (*DNS → Records*) crea los dos tal cual, con el CNAME en **"Solo DNS" (nube gris)**. Si Railway ofrece configurarlo solo en Cloudflare, revisa después que quedó en gris.
3. Espera el certificado (minutos). No borres y vuelvas a crear el dominio muchas veces: Let's Encrypt limita los certificados por semana.
4. Comprueba la instalación como la ve un visitante:
   ```bash
   node scripts/deploy/check-install.mjs verify los-andes
   ```
   Revisa: CNAME a Railway, certificado, `/healthz`, ingreso, cabeceras de seguridad, CSP con el bucket de fotos, `robots.txt`, API viva y lista (base de datos y Redis), documentos legales, cron protegidos (401), rutas privadas (401) y Swagger apagado.

## 7. Correo

```bash
node scripts/deploy/check-install.mjs mail los-andes                       # a delivered@resend.dev
node scripts/deploy/check-install.mjs mail los-andes --to gafdatec@gmail.com  # para verlo en tu bandeja
```
Pide la clave de Resend **sin mostrarla** (no la pases como argumento: quedaría en el historial). Comprueba que sea *Sending access* y que Resend acepte un correo desde `<id>@notificaciones.acadexy.app`.

## 8. Primer ingreso y entrega

1. Entra en `https://<id>.acadexy.app/ingresar` con `SEED_ADMIN_EMAIL` y la contraseña temporal; el sistema pide cambiarla.
2. **Borra `SEED_ADMIN_PASSWORD`** de `api` y despliega. Luego:
   ```bash
   node scripts/deploy/check-install.mjs vars los-andes --after-login
   ```
   Con `--after-login`, una `SEED_ADMIN_PASSWORD` que siga ahí es `FAIL`.
3. Al ingresar, el admin acepta los documentos legales (diálogo obligatorio) y completa **"Datos de facturación y contrato"** en "Mi plan".
4. Entrega al admin: la dirección, su correo de ingreso, la contraseña temporal por WhatsApp (ya debe haberla cambiado) y el enlace a las guías del sistema (botón "?").

## 9. Licencia o prueba

- **Ya pagó (con el Panel Acadexy, PB8/B32):** registra el pago en **Cobros**; en el pendiente "Emitir y enviar la licencia" pulsa **Emitir y enviar**. Si la instalación tiene `LICENSE_DELIVERY_TOKEN` (ponlo en el paso 4, servicio `api`: Panel → Cobros → Licencia → **Token de entrega**), la licencia llega sola en su tarea diaria o al reiniciar la API, y el pendiente se cierra cuando la academia la activa (**Comprobar entrega**). Si no, usa **Copiar**, **Enviar por correo** o **Abrir WhatsApp**: el admin la pega en "Mi plan → Activar licencia".
- **Ya pagó (sin el panel):** emite la licencia con el **mismo documento** que registró en "Datos de facturación y contrato":
  ```bash
  node scripts/license/issue-license.mjs --key ~/gafdatec/licencias/gafdatec-license.pem \
    --instance los-andes --academy "Academia Los Andes" --plan BASIC --paid-until 2026-12-31 --customer RUC:20XXXXXXXXX
  ```
  Envíale el texto `ALQL1…` por WhatsApp; el admin lo pega en "Mi plan → Activar licencia". (Plan Ilimitado: `--plan MULTISITE`.)
- **Prueba asistida:** no hagas nada más. Agenda: día 5 seguimiento, día 7 último día de la prueba, **día 8 apagar si no pagó (§14)**, día 22 borrado si no pagó (§13).

## 10. Cron y backup (al día siguiente)

En el log de cada servicio, la primera corrida programada debe mostrar:

| Servicio | Hora Lima | Línea esperada |
|---|---|---|
| `cron-billing` | 00:05 | `billing -> HTTP 200` |
| `db-backup` | 02:00 | `backup: OK` |
| `cron-maintenance` | 03:30 | `maintenance -> HTTP 200` |
| `cron-purge` | 04:10 | `purge -> HTTP 200` |
| `cron-reminders` | 08:00 | `reminders -> HTTP 200` |

- El mismo día puedes probar `cron-maintenance`, `cron-billing`, `cron-reminders` y `db-backup` con *Run now* (repetirlos en el día no duplica nada). **Nunca `cron-purge` con *Run now*:** espera su corrida de las 04:10.
- Un `HTTP 401` = el cron no tiene el mismo `CRON_SECRET` que `api` (usa `${{shared.CRON_SECRET}}` en los dos). `HTTP 503` = falta `CRON_SECRET` en `api`.
- Pruebas en producción de la primera semana (`railway.md` §6.5): escaneo con el celular, modo sin conexión, un pago, una foto, un correo real a un apoderado (llega con el nombre de la academia y la respuesta al `MAIL_REPLY_TO`) y, una vez, una restauración de prueba del backup (§7 de `railway.md`).

## 11. Problemas comunes

| Síntoma | Causa probable | Arreglo |
|---|---|---|
| El pre-deploy falla en `roles.sql` | `APP_DB_PASSWORD` vacía o no compartida | Usa `${{shared.APP_DB_PASSWORD}}` en `api` |
| `api` no arranca: `… is required in production` | Falta `INSTANCE_ID`, `LICENSE_PUBLIC_KEY`, `CRON_SECRET`, `RESEND_API_KEY` o `MAIL_FROM` | Agrégala; el mensaje nombra la variable |
| `verify`: API viva `FAIL` / la web da 502 en `/api` | `web` no llega a `api` | `API_INTERNAL_URL` exacta y `api` en el puerto 4000; vuelve a construir `web` |
| Las fotos no cargan / `FAIL CSP … img-src` | `PHOTO_STORAGE_ORIGIN` faltó al construir | Corrígela y redespliega `web` |
| El certificado no sale / `FAIL … proxy de Cloudflare` | CNAME en naranja | Ponlo en "Solo DNS" y espera |
| No llegan correos | Clave, dominio o plantillas | `mail <id>`; sin `EMAIL_ENABLED_TEMPLATES`; Resend → *Emails*, filtra por remitente |
| *Wait for CI* no despliega | El CI no corrió en la rama, o falló | Revisa *Actions*; luego *Ctrl+K → Deploy Latest Commit* |
| El CI de la rama falla en la paleta o el contraste | `globals.css` no se regeneró | `node scripts/brand/sync-brand-css.mjs`, commit y push |
| `FAIL academia/<id>: … cambia archivos fuera de la marca` (push o job `branch-guard`) | La rama trae un cambio que no es de marca, o fusionaste un `main` local que aún no está en GitHub | Sube primero `main`, luego la rama; si el cambio no debía estar, `git revert` en la rama |
| `FAIL main: main recibiría commits de la rama academia/<id>` | Se fusionó (o se adelantó) `main` con una rama de academia | No subas; `git reset --hard origin/main` en tu `main` local (aún no publicado). Si ya subió (CI rojo), `git revert -m 1 <merge>` y push normal |

## 12. Actualizar una academia

Cuando `main` avanza (tarea cerrada con CI verde):
```bash
git switch academia/los-andes && git pull
git merge origin/main             # los conflictos solo pueden estar en brand.ts, el logo o globals.css
node scripts/brand/sync-brand-css.mjs --check
git push                          # CI de la rama → Railway despliega solo
```
Luego `verify <id>`. Las migraciones las aplica el pre-deploy de `api`.

## 13. Borrar una prueba no pagada (día 22)

1. Confirma la fecha de borrado (ficha, o `trial-power.mjs off … --dry-run`, que la imprime) y que no llegó un pago. Con la instalación apagada (§14) "Mi plan" ya no abre. Si la academia pidió copia de sus datos (cláusula 4.5 de los Términos 1.1), entrégala antes.
2. Railway: *Project Settings → Danger → Delete project* (borra base, Redis, buckets y backups).
3. Cloudflare: borra el CNAME `<id>` y el TXT de verificación de Railway.
4. GitHub: borra la rama `academia/<id>` desde la web (*Branches* → papelera), o consérvala si puede volver. Desde la terminal el hook de B27 bloquea el borrado a propósito.
5. Anota el borrado en la ficha.

## 14. Apagar una prueba no pagada (día 8) y encenderla si paga

B29 (decisión 62): una prueba que no pagó no debe seguir gastando en Railway durante los 15 días previos al borrado. El día de la suspensión (día 8 = día siguiente al último día de la prueba) se apagan `web`, `api`, los 4 cron y `Redis` con `railway down` (quita su último despliegue; el servicio y su configuración quedan). **`Postgres` y los volúmenes no se tocan**: los datos se conservan hasta el día 22. Mientras está apagada nadie entra (ni el personal ni las familias) y el subdominio muestra la página de Railway sin despliegue. Costo mientras está apagada: solo Postgres en reposo y su volumen (centavos).

1. Enlaza la CLI al proyecto de la academia: `railway link` (workspace Acadexy, `acq-<id>`, `production`).
2. Revisa el plan sin cambiar nada (imprime las fechas y los comandos):
   ```bash
   node scripts/deploy/trial-power.mjs off <id> --trial-start AAAA-MM-DD --unpaid --dry-run
   ```
   `--trial-start` es la fecha de inicio de la prueba (ficha o "Mi plan"). El script se niega antes del día 8 y sin `--unpaid` (confirmas que no hay licencia: **un plan pagado vencido nunca se apaga**, sigue con su suspensión normal y sus 60 días).
3. Apaga: el mismo comando sin `--dry-run`; pide escribir el `<id>` (o `--yes`). Orden: cron → `web` → `api` → `Redis`. Cada servicio sale `PASS` o `FAIL` con la primera línea del error.
4. Comprueba: `node scripts/deploy/trial-power.mjs status <id>` (estado del último despliegue de cada servicio) y abre `https://<id>.acadexy.app`.
5. Avísale a la academia por WhatsApp que el sistema quedó apagado, la fecha de borrado y que puede contratar hasta ese día sin perder nada.

**Si paga dentro de los 15 días:**

1. `node scripts/deploy/trial-power.mjs on <id>` (orden: `Redis` → `api` → `web` → cron, con `railway redeploy`). Si algún servicio sale `FAIL`, en el panel: servicio → despliegue *Removed* → ⋮ → *Redeploy*.
2. `node scripts/deploy/check-install.mjs verify <id>` en `PASS`.
3. Emite la licencia (§9) y envíasela; el admin la activa en "Mi plan" y todo sigue con los mismos datos.

